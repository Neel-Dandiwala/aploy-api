import crypto from 'crypto';

const ALGO = 'aes-256-gcm';
const IV_LEN = 16;
const TAG_LEN = 16;
const KEY_LEN = 32;

function getKey(): Buffer {
  const secret =
    process.env.CREDENTIALS_SECRET ||
    process.env.ENCRYPTION_KEY ||
    (process.env.NODE_ENV === 'production' ? undefined : 'aploy-dev-credentials-secret-min-32-chars');
  if (!secret || secret.length < 32) {
    throw new Error('CREDENTIALS_SECRET or ENCRYPTION_KEY must be set and at least 32 characters in production');
  }
  return crypto.scryptSync(secret, 'aploy-credentials', KEY_LEN);
}

/**
 * Encrypt a plain object for storage (e.g. org credentials).
 * Returns a single base64 string: iv (16) + authTag (16) + ciphertext.
 */
export function encryptCredentials(payload: object): string {
  const key = getKey();
  const iv = crypto.randomBytes(IV_LEN);
  const cipher = crypto.createCipheriv(ALGO, key, iv);
  const json = JSON.stringify(payload);
  const encrypted = Buffer.concat([cipher.update(json, 'utf8'), cipher.final()]);
  const tag = cipher.getAuthTag();
  return Buffer.concat([iv, tag, encrypted]).toString('base64');
}

/**
 * Decrypt a stored credential payload.
 */
export function decryptCredentials(encryptedBase64: string): object {
  const key = getKey();
  const buf = Buffer.from(encryptedBase64, 'base64');
  if (buf.length < IV_LEN + TAG_LEN) {
    throw new Error('Invalid encrypted payload');
  }
  const iv = buf.subarray(0, IV_LEN);
  const tag = buf.subarray(IV_LEN, IV_LEN + TAG_LEN);
  const ciphertext = buf.subarray(IV_LEN + TAG_LEN);
  const decipher = crypto.createDecipheriv(ALGO, key, iv);
  decipher.setAuthTag(tag);
  return JSON.parse(decipher.update(ciphertext) + decipher.final('utf8')) as object;
}
