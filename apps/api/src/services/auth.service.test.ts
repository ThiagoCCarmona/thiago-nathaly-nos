import { describe, expect, it, vi } from 'vitest';
import * as cryptoLib from '../lib/crypto.js';
import {
  SESSION_TTL_MS,
  createAuthService,
} from './auth.service.js';
import { createInMemoryAuthRepository } from './auth.test-helpers.js';

const DAY_MS = 24 * 60 * 60 * 1000;

describe('AuthService', () => {
  it('seeds thiago and nathaly idempotently without overwriting existing users', async () => {
    const repo = createInMemoryAuthRepository();
    const authService = createAuthService(repo);

    const first = await authService.seedCoupleUsers({
      thiago: 'initial-thiago-pass',
      nathaly: 'initial-nathaly-pass',
    });
    expect(first.created).toEqual(['thiago', 'nathaly']);

    const initialThiago = await repo.findUserByUsername('thiago');
    const initialNathaly = await repo.findUserByUsername('nathaly');
    expect(initialThiago?.displayName).toBe('Thiago');
    expect(initialNathaly?.displayName).toBe('Nathaly');

    const second = await authService.seedCoupleUsers({
      thiago: 'different-thiago-pass',
      nathaly: 'different-nathaly-pass',
    });
    expect(second.created).toEqual([]);

    const afterThiago = await repo.findUserByUsername('thiago');
    const afterNathaly = await repo.findUserByUsername('nathaly');
    expect(afterThiago?.passwordHash).toBe(initialThiago?.passwordHash);
    expect(afterNathaly?.passwordHash).toBe(initialNathaly?.passwordHash);

    expect(
      await authService.authenticate('thiago', 'initial-thiago-pass'),
    ).not.toBeNull();
    expect(
      await authService.authenticate('thiago', 'different-thiago-pass'),
    ).toBeNull();
  });

  it('authenticates valid credentials and rejects unknown user or wrong password using constant-time dummy verification', async () => {
    const verifySpy = vi.spyOn(cryptoLib, 'verifyPassword');
    const repo = createInMemoryAuthRepository();
    const authService = createAuthService(repo);

    await authService.seedCoupleUsers({
      thiago: 'thiago-secret-123',
      nathaly: 'nathaly-secret-456',
    });

    verifySpy.mockClear();
    const valid = await authService.authenticate('  THIAGO ', 'thiago-secret-123');
    expect(valid).not.toBeNull();
    expect(valid?.user.username).toBe('thiago');
    expect(valid?.user.displayName).toBe('Thiago');
    expect(valid?.rawToken.length).toBeGreaterThan(20);
    expect(verifySpy).toHaveBeenCalledTimes(1);

    verifySpy.mockClear();
    const wrongPass = await authService.authenticate('thiago', 'wrong-password');
    expect(wrongPass).toBeNull();
    expect(verifySpy).toHaveBeenCalledTimes(1);

    verifySpy.mockClear();
    const unknownUser = await authService.authenticate('intruder', 'any-password');
    expect(unknownUser).toBeNull();
    expect(verifySpy).toHaveBeenCalledTimes(1);
    const dummyHashArg = verifySpy.mock.calls[0]?.[1];
    expect(dummyHashArg).toMatch(/^scrypt\$[0-9a-f]{32}\$[0-9a-f]{128}$/);

    verifySpy.mockRestore();
  });

  it('validates session, rejects expired session, and slides 30-day expiration when < 15 days remain', async () => {
    let nowMs = Date.parse('2026-01-01T12:00:00.000Z');
    const repo = createInMemoryAuthRepository();
    const authService = createAuthService(repo, { now: () => new Date(nowMs) });

    await authService.seedCoupleUsers({
      thiago: 'thiago-secret-123',
      nathaly: 'nathaly-secret-456',
    });

    const login = await authService.authenticate('thiago', 'thiago-secret-123');
    expect(login).not.toBeNull();
    const token = login!.rawToken;
    const initialExpiry = login!.expiresAt.getTime();
    expect(initialExpiry).toBe(nowMs + SESSION_TTL_MS);

    // Advance 10 days -> 20 days remaining (>= 15 days) -> no renewal
    nowMs += 10 * DAY_MS;
    const stillFresh = await authService.validateSession(token);
    expect(stillFresh).not.toBeNull();
    expect(stillFresh?.renewed).toBe(false);
    expect(stillFresh?.expiresAt.getTime()).toBe(initialExpiry);

    // Advance 6 more days (16 days elapsed) -> 14 days remaining (< 15 days) -> slides to now + 30d
    nowMs += 6 * DAY_MS;
    const renewed = await authService.validateSession(token);
    expect(renewed).not.toBeNull();
    expect(renewed?.renewed).toBe(true);
    expect(renewed?.expiresAt.getTime()).toBe(nowMs + SESSION_TTL_MS);

    // Advance past the new expiry -> rejected and cleaned up
    nowMs += 31 * DAY_MS;
    const expired = await authService.validateSession(token);
    expect(expired).toBeNull();
    expect(repo.getSessions()).toHaveLength(0);
  });

  it('resetPassword updates hash and revokes ONLY target user sessions while preserving partner sessions', async () => {
    const repo = createInMemoryAuthRepository();
    const authService = createAuthService(repo);

    await authService.seedCoupleUsers({
      thiago: 'thiago-old-pass',
      nathaly: 'nathaly-keep-pass',
    });

    const thiagoSession1 = await authService.authenticate('thiago', 'thiago-old-pass');
    const thiagoSession2 = await authService.authenticate('thiago', 'thiago-old-pass');
    const nathalySession = await authService.authenticate('nathaly', 'nathaly-keep-pass');
    expect(thiagoSession1).not.toBeNull();
    expect(thiagoSession2).not.toBeNull();
    expect(nathalySession).not.toBeNull();

    await authService.resetPassword('thiago', 'thiago-new-pass-999');

    expect(await authService.validateSession(thiagoSession1!.rawToken)).toBeNull();
    expect(await authService.validateSession(thiagoSession2!.rawToken)).toBeNull();
    expect(await authService.validateSession(nathalySession!.rawToken)).not.toBeNull();

    expect(await authService.authenticate('thiago', 'thiago-old-pass')).toBeNull();
    expect(
      await authService.authenticate('thiago', 'thiago-new-pass-999'),
    ).not.toBeNull();
  });

  it('logout revokes only the specified session token', async () => {
    const repo = createInMemoryAuthRepository();
    const authService = createAuthService(repo);

    await authService.seedCoupleUsers({
      thiago: 'thiago-secret-123',
      nathaly: 'nathaly-secret-456',
    });

    const s1 = await authService.authenticate('thiago', 'thiago-secret-123');
    const s2 = await authService.authenticate('thiago', 'thiago-secret-123');

    await authService.logout(s1!.rawToken);

    expect(await authService.validateSession(s1!.rawToken)).toBeNull();
    expect(await authService.validateSession(s2!.rawToken)).not.toBeNull();
  });

  it('resetPassword throws when target user does not exist', async () => {
    const repo = createInMemoryAuthRepository();
    const authService = createAuthService(repo);

    await expect(
      authService.resetPassword('thiago', 'new-password-123'),
    ).rejects.toThrow(/thiago/i);
  });

  it('cleanupExpiredSessions deletes sessions at or before cutoff while keeping active sessions valid', async () => {
    let nowMs = Date.parse('2026-01-01T12:00:00.000Z');
    const repo = createInMemoryAuthRepository();
    const authService = createAuthService(repo, { now: () => new Date(nowMs) });

    await authService.seedCoupleUsers({
      thiago: 'thiago-secret-123',
      nathaly: 'nathaly-secret-456',
    });

    // Session 1 created at T=0 -> expires at T+30d
    const expiredSession = await authService.authenticate(
      'thiago',
      'thiago-secret-123',
    );
    expect(expiredSession).not.toBeNull();

    // Session 2 created at T=5d -> expires at T+35d (exact cutoff boundary)
    nowMs += 5 * DAY_MS;
    const boundarySession = await authService.authenticate(
      'nathaly',
      'nathaly-secret-456',
    );
    expect(boundarySession).not.toBeNull();

    // Session 3 created at T=10d -> expires at T+40d (remains active)
    nowMs += 5 * DAY_MS;
    const activeSession = await authService.authenticate(
      'thiago',
      'thiago-secret-123',
    );
    expect(activeSession).not.toBeNull();

    const cutoff = new Date(boundarySession!.expiresAt.getTime());
    const deletedCount = await authService.cleanupExpiredSessions(cutoff);
    expect(deletedCount).toBe(2);
    expect(repo.getSessions()).toHaveLength(1);

    // Repeating cleanup at the same cutoff is a no-op.
    expect(await authService.cleanupExpiredSessions(cutoff)).toBe(0);

    // Active session remains valid; expired and boundary sessions are gone.
    expect(await authService.validateSession(expiredSession!.rawToken)).toBeNull();
    expect(await authService.validateSession(boundarySession!.rawToken)).toBeNull();
    expect(await authService.validateSession(activeSession!.rawToken)).not.toBeNull();

    // Default cutoff uses the service clock.
    nowMs = activeSession!.expiresAt.getTime() + 1;
    expect(await authService.cleanupExpiredSessions()).toBe(1);
    expect(repo.getSessions()).toHaveLength(0);
  });
});
