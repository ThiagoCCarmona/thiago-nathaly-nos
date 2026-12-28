import { describe, expect, it, vi } from 'vitest';
import { createAuthService } from '../services/auth.service.js';
import { createInMemoryAuthRepository } from '../services/auth.test-helpers.js';
import { seedCoupleDatabase } from './seed.js';

describe('seed CLI', () => {
  it('fails clearly if seed password env vars are missing when users do not exist yet', async () => {
    const repo = createInMemoryAuthRepository();
    const authService = createAuthService(repo);
    const ensureCoupleSettings = vi.fn(async () => {});

    await expect(
      seedCoupleDatabase({
        env: {},
        repo,
        authService,
        ensureCoupleSettings,
      }),
    ).rejects.toThrow(/SEED_THIAGO_PASSWORD, SEED_NATHALY_PASSWORD/);
    expect(ensureCoupleSettings).not.toHaveBeenCalled();
  });

  it('seeds couple users and ensures couple_settings, then succeeds idempotently even without passwords set', async () => {
    const repo = createInMemoryAuthRepository();
    const authService = createAuthService(repo);
    const ensureCoupleSettings = vi.fn(async () => {});

    const first = await seedCoupleDatabase({
      env: {
        SEED_THIAGO_PASSWORD: 'initial-thiago-pass',
        SEED_NATHALY_PASSWORD: 'initial-nathaly-pass',
      },
      repo,
      authService,
      ensureCoupleSettings,
    });
    expect(first.created).toEqual(['thiago', 'nathaly']);
    expect(ensureCoupleSettings).toHaveBeenCalledTimes(1);

    const second = await seedCoupleDatabase({
      env: {},
      repo,
      authService,
      ensureCoupleSettings,
    });
    expect(second.created).toEqual([]);
    expect(ensureCoupleSettings).toHaveBeenCalledTimes(2);
    expect(
      await authService.authenticate('thiago', 'initial-thiago-pass'),
    ).not.toBeNull();
    expect(
      await authService.authenticate('nathaly', 'initial-nathaly-pass'),
    ).not.toBeNull();
  });
});
