import { describe, expect, it } from 'vitest';
import {
  decryptSecret,
  encryptSecret,
  generateSessionToken,
  hashPassword,
  hashToken,
  verifyPassword,
} from './crypto.js';

describe('crypto utilities', () => {
  it('hashes and verifies passwords with per-password random salts', async () => {
    const h1 = await hashPassword('super-secret-pass');
    const h2 = await hashPassword('super-secret-pass');
    expect(h1).not.toBe(h2);
    expect(h1.startsWith('scrypt$')).toBe(true);
    expect(await verifyPassword('super-secret-pass', h1)).toBe(true);
    expect(await verifyPassword('wrong-pass', h1)).toBe(false);
    expect(await verifyPassword('any', 'malformed-hash')).toBe(false);
    expect(await verifyPassword('any', 'scrypt$zz$zz')).toBe(false);
  });

  it('generates high-entropy session tokens and deterministic SHA-256 hashes', () => {
    const t1 = generateSessionToken();
    const t2 = generateSessionToken();
    expect(t1).not.toBe(t2);
    expect(t1.length).toBeGreaterThanOrEqual(43);
    expect(hashToken(t1)).toBe(hashToken(t1));
    expect(hashToken(t1)).not.toBe(t1);
  });

  it('encrypts and decrypts secrets with AES-256-GCM and rejects tampering', () => {
    const key = 'k'.repeat(32);
    const enc = encryptSecret('google-refresh-token-123', key);
    expect(enc.startsWith('gcm$')).toBe(true);
    expect(enc).not.toContain('google-refresh-token-123');
    expect(decryptSecret(enc, key)).toBe('google-refresh-token-123');

    const tampered = enc.slice(0, -2) + (enc.endsWith('aa') ? 'bb' : 'aa');
    expect(() => decryptSecret(tampered, key)).toThrow();

    const parts = enc.split('$');
    const tamperedTag = `gcm$${parts[1]}${'0'.repeat(32)}$${parts[3]}`;
    expect(() => decryptSecret(tamperedTag, key)).toThrow();

    expect(() => decryptSecret(enc, 'other-key-' + 'x'.repeat(32))).toThrow();
    expect(() => decryptSecret('malformed', key)).toThrow();
  });
});
