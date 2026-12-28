import { describe, expect, it } from 'vitest';
import { loadEnv } from './env.js';

describe('loadEnv', () => {
  it('fails fast in production when SESSION_SECRET or ENCRYPTION_KEY is missing or < 32 chars', () => {
    expect(() =>
      loadEnv({
        NODE_ENV: 'production',
        DATABASE_URL: 'postgresql://nos:pass@postgres:5432/nos',
        ENCRYPTION_KEY: 'a'.repeat(32),
      }),
    ).toThrow(/SESSION_SECRET/);

    expect(() =>
      loadEnv({
        NODE_ENV: 'production',
        DATABASE_URL: 'postgresql://nos:pass@postgres:5432/nos',
        SESSION_SECRET: 'too-short',
        ENCRYPTION_KEY: 'a'.repeat(32),
      }),
    ).toThrow(/SESSION_SECRET/);

    expect(() =>
      loadEnv({
        NODE_ENV: 'production',
        DATABASE_URL: 'postgresql://nos:pass@postgres:5432/nos',
        SESSION_SECRET: 'a'.repeat(32),
      }),
    ).toThrow(/ENCRYPTION_KEY/);

    expect(() =>
      loadEnv({
        NODE_ENV: 'production',
        DATABASE_URL: 'postgresql://nos:pass@postgres:5432/nos',
        SESSION_SECRET: 'a'.repeat(32),
        ENCRYPTION_KEY: 'short',
      }),
    ).toThrow(/ENCRYPTION_KEY/);
  });

  it('parses valid production config with defaults', () => {
    const env = loadEnv({
      NODE_ENV: 'production',
      DATABASE_URL: 'postgresql://nos:pass@postgres:5432/nos',
      SESSION_SECRET: 's'.repeat(32),
      ENCRYPTION_KEY: 'e'.repeat(32),
    });
    expect(env.NODE_ENV).toBe('production');
    expect(env.PORT).toBe(3000);
    expect(env.APP_URL).toBe('https://nos.tccodes.com.br');
    expect(env.UPLOAD_DIR).toBe('/app/uploads');
  });

  it('provides safe dev-only defaults outside production when secrets are omitted', () => {
    const env = loadEnv({
      NODE_ENV: 'development',
      DATABASE_URL: 'postgresql://nos:pass@localhost:5432/nos',
    });
    expect(env.NODE_ENV).toBe('development');
    expect(env.SESSION_SECRET.length).toBeGreaterThanOrEqual(32);
    expect(env.ENCRYPTION_KEY.length).toBeGreaterThanOrEqual(32);
  });

  it('parses optional OwnTracks tokens as trimmed strings', () => {
    const env = loadEnv({
      NODE_ENV: 'test',
      OWNTRACKS_TOKEN_THIAGO: '  tok-t  ',
      OWNTRACKS_TOKEN_NATHALY: '   ',
    });
    expect(env.OWNTRACKS_TOKEN_THIAGO).toBe('tok-t');
    expect(env.OWNTRACKS_TOKEN_NATHALY).toBeUndefined();
  });
});
