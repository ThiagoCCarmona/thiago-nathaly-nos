import {
  createCipheriv,
  createDecipheriv,
  createHash,
  randomBytes,
  scrypt,
  timingSafeEqual,
} from 'node:crypto';

const SCRYPT_PARAMS = { N: 16384, r: 8, p: 1 } as const;
const SCRYPT_KEY_LENGTH = 64;
const SCRYPT_SALT_LENGTH = 16;

const GCM_IV_LENGTH = 12;
const GCM_TAG_LENGTH = 16;

function scryptAsync(
  password: string,
  salt: Buffer,
  keylen: number,
): Promise<Buffer> {
  return new Promise((resolve, reject) => {
    scrypt(password, salt, keylen, SCRYPT_PARAMS, (err, derivedKey) => {
      if (err) {
        reject(err);
        return;
      }
      resolve(derivedKey);
    });
  });
}

function isHexOfByteLength(hex: string, byteLength?: number): boolean {
  if (hex.length % 2 !== 0 || !/^[0-9a-f]*$/i.test(hex)) {
    return false;
  }
  if (byteLength !== undefined) {
    return hex.length === byteLength * 2;
  }
  return true;
}

/** Hashes a password with Node crypto.scrypt and a per-password 16-byte random salt. */
export async function hashPassword(password: string): Promise<string> {
  const salt = randomBytes(SCRYPT_SALT_LENGTH);
  const derivedKey = await scryptAsync(password, salt, SCRYPT_KEY_LENGTH);
  return `scrypt$${salt.toString('hex')}$${derivedKey.toString('hex')}`;
}

/** Verifies a password against a stored `scrypt$salt$key` hash using timingSafeEqual. */
export async function verifyPassword(
  password: string,
  storedHash: string,
): Promise<boolean> {
  const parts = storedHash.split('$');
  if (parts.length !== 3) {
    return false;
  }
  const [scheme, saltHex, keyHex] = parts;
  if (
    scheme !== 'scrypt' ||
    !saltHex ||
    !keyHex ||
    !isHexOfByteLength(saltHex, SCRYPT_SALT_LENGTH) ||
    !isHexOfByteLength(keyHex, SCRYPT_KEY_LENGTH)
  ) {
    return false;
  }

  const salt = Buffer.from(saltHex, 'hex');
  const expectedKey = Buffer.from(keyHex, 'hex');
  const derivedKey = await scryptAsync(password, salt, expectedKey.length);

  if (derivedKey.length !== expectedKey.length) {
    return false;
  }
  return timingSafeEqual(derivedKey, expectedKey);
}

/** Generates a 256-bit base64url session token. */
export function generateSessionToken(): string {
  return randomBytes(32).toString('base64url');
}

/** Returns the deterministic SHA-256 hex digest of a raw token. */
export function hashToken(rawToken: string): string {
  return createHash('sha256').update(rawToken, 'utf8').digest('hex');
}

function deriveAesKey(keyHexOrUtf8: string): Buffer {
  if (!keyHexOrUtf8) {
    throw new Error('Encryption key must not be empty');
  }
  return createHash('sha256').update(keyHexOrUtf8, 'utf8').digest();
}

/** Encrypts a plaintext secret using AES-256-GCM (`gcm$ivHex$tagHex$cipherHex`). */
export function encryptSecret(plaintext: string, keyHexOrUtf8: string): string {
  const key = deriveAesKey(keyHexOrUtf8);
  const iv = randomBytes(GCM_IV_LENGTH);
  const cipher = createCipheriv('aes-256-gcm', key, iv);
  const encrypted = Buffer.concat([
    cipher.update(plaintext, 'utf8'),
    cipher.final(),
  ]);
  const tag = cipher.getAuthTag();
  return `gcm$${iv.toString('hex')}$${tag.toString('hex')}$${encrypted.toString('hex')}`;
}

/** Decrypts and authenticates an AES-256-GCM ciphertext (`gcm$ivHex$tagHex$cipherHex`). */
export function decryptSecret(ciphertext: string, keyHexOrUtf8: string): string {
  const parts = ciphertext.split('$');
  if (parts.length !== 4) {
    throw new Error('Invalid encrypted secret format');
  }
  const [scheme, ivHex, tagHex, encryptedHex] = parts;
  if (
    scheme !== 'gcm' ||
    !ivHex ||
    !tagHex ||
    encryptedHex === undefined ||
    !isHexOfByteLength(ivHex, GCM_IV_LENGTH) ||
    !isHexOfByteLength(tagHex, GCM_TAG_LENGTH) ||
    !isHexOfByteLength(encryptedHex)
  ) {
    throw new Error('Malformed encrypted secret payload');
  }

  const key = deriveAesKey(keyHexOrUtf8);
  const iv = Buffer.from(ivHex, 'hex');
  const tag = Buffer.from(tagHex, 'hex');
  const encrypted = Buffer.from(encryptedHex, 'hex');

  const decipher = createDecipheriv('aes-256-gcm', key, iv);
  decipher.setAuthTag(tag);
  const decrypted = Buffer.concat([
    decipher.update(encrypted),
    decipher.final(),
  ]);
  return decrypted.toString('utf8');
}
