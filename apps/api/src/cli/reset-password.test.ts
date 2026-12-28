import { describe, expect, it } from 'vitest';
import { createAuthService } from '../services/auth.service.js';
import { createInMemoryAuthRepository } from '../services/auth.test-helpers.js';
import { parseResetPasswordArgs, runResetPasswordCli } from './reset-password.js';

describe('reset-password CLI', () => {
  it('parses --user and --password flags cleanly', () => {
    expect(
      parseResetPasswordArgs([
        '--user',
        'nathaly',
        '--password',
        'new-secret-99',
      ]),
    ).toEqual({
      user: 'nathaly',
      password: 'new-secret-99',
    });
  });

  it('supports --flag=value syntax', () => {
    expect(
      parseResetPasswordArgs([
        '--user=thiago',
        '--password=another-valid-secret',
      ]),
    ).toEqual({
      user: 'thiago',
      password: 'another-valid-secret',
    });
  });

  it('rejects unknown usernames, missing flags, unexpected args, and passwords shorter than 8 characters', () => {
    expect(() =>
      parseResetPasswordArgs(['--user', 'stranger', '--password', 'validpass1']),
    ).toThrow();
    expect(() =>
      parseResetPasswordArgs(['--user', 'thiago', '--password', '1234567']),
    ).toThrow();
    expect(() => parseResetPasswordArgs(['--user', 'thiago'])).toThrow();
    expect(() =>
      parseResetPasswordArgs(['--password', 'validpass1']),
    ).toThrow();
    expect(() =>
      parseResetPasswordArgs(['--user', 'thiago', '--password']),
    ).toThrow();
    expect(() =>
      parseResetPasswordArgs([
        '--user',
        'thiago',
        '--password',
        'validpass1',
        '--unknown',
        'foo',
      ]),
    ).toThrow();
  });

  it('never leaks raw positional arguments such as unquoted multi-word passwords in error messages', () => {
    let caught: unknown;
    try {
      parseResetPasswordArgs([
        '--user',
        'thiago',
        '--password',
        'my',
        'super-secret-word',
      ]);
    } catch (error) {
      caught = error;
    }

    expect(caught).toBeInstanceOf(Error);
    expect((caught as Error).message).not.toContain('super-secret-word');
  });

  it('updates target password and revokes only target user sessions', async () => {
    const repo = createInMemoryAuthRepository();
    const auth = createAuthService(repo);
    await auth.seedCoupleUsers({
      thiago: 'old-thiago-1',
      nathaly: 'old-nathaly-1',
    });

    const thiagoSess = await auth.authenticate('thiago', 'old-thiago-1');
    const nathalySess = await auth.authenticate('nathaly', 'old-nathaly-1');
    expect(thiagoSess && nathalySess).toBeTruthy();

    const result = await runResetPasswordCli(
      ['--user', 'thiago', '--password', 'brand-new-pass'],
      auth,
    );
    expect(result).toEqual({ user: 'thiago' });

    expect(await auth.validateSession(thiagoSess!.rawToken)).toBeNull();
    expect(await auth.validateSession(nathalySess!.rawToken)).not.toBeNull();
    expect(await auth.authenticate('thiago', 'old-thiago-1')).toBeNull();
    expect(
      await auth.authenticate('thiago', 'brand-new-pass'),
    ).not.toBeNull();
  });
});
