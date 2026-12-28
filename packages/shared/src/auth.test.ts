import { describe, expect, it } from 'vitest';
import {
  APP_DOMAIN,
  COUPLE_USERNAMES,
  MAX_SAVED_PLACES,
  NEON_SUAVE_TOKENS,
  authUserSchema,
  healthResponseSchema,
  loginRequestSchema,
  resetPasswordInputSchema,
} from './index.js';

describe('@nos/shared contracts', () => {
  it('exposes spec constants', () => {
    expect(APP_DOMAIN).toBe('nos.tccodes.com.br');
    expect(COUPLE_USERNAMES).toEqual(['thiago', 'nathaly']);
    expect(MAX_SAVED_PLACES).toBe(20);
    expect(NEON_SUAVE_TOKENS.canvas).toBe('#050507');
    expect(NEON_SUAVE_TOKENS.surface).toBe('#101015');
    expect(NEON_SUAVE_TOKENS.elevated).toBe('#181822');
    expect(NEON_SUAVE_TOKENS.pink).toBe('#FF4D94');
    expect(NEON_SUAVE_TOKENS.pinkText).toBe('#FF85B8');
    expect(NEON_SUAVE_TOKENS.blue).toBe('#38BDF8');
    expect(NEON_SUAVE_TOKENS.blueText).toBe('#7DD3FC');
    expect(NEON_SUAVE_TOKENS.green).toBe('#34D399');
    expect(NEON_SUAVE_TOKENS.greenText).toBe('#6EE7B7');
    expect(NEON_SUAVE_TOKENS.inkPrimary).toBe('#FAFAFC');
    expect(NEON_SUAVE_TOKENS.inkSecondary).toBe('#C4C6D0');
  });

  it('normalizes and validates loginRequestSchema', () => {
    const parsed = loginRequestSchema.parse({ username: ' Thiago ', password: 'secret123' });
    expect(parsed).toEqual({ username: 'thiago', password: 'secret123' });
    expect(() => loginRequestSchema.parse({ username: '', password: '' })).toThrow();
  });

  it('restricts resetPasswordInputSchema to couple usernames and >= 8 char password', () => {
    expect(resetPasswordInputSchema.parse({ user: 'nathaly', password: 'new-password-1' })).toEqual({
      user: 'nathaly',
      password: 'new-password-1',
    });
    expect(() => resetPasswordInputSchema.parse({ user: 'hacker', password: 'new-password-1' })).toThrow();
    expect(() => resetPasswordInputSchema.parse({ user: 'thiago', password: 'short' })).toThrow();
  });

  it('validates authUserSchema and healthResponseSchema', () => {
    expect(
      authUserSchema.parse({ id: 'u1', username: 'thiago', displayName: 'Thiago' }),
    ).toEqual({ id: 'u1', username: 'thiago', displayName: 'Thiago' });
    expect(
      healthResponseSchema.parse({ status: 'ok', db: 'up', timestamp: '2026-12-28T12:00:00.000Z' }).db,
    ).toBe('up');
    expect(
      healthResponseSchema.parse({ status: 'error', db: 'down', timestamp: '2026-12-28T12:00:00.000Z' }).status,
    ).toBe('error');
  });
});
