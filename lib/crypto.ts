import crypto from 'crypto';

/**
 * Envelope encryption for sensitive guest documents (Aadhar etc.).
 *
 * Per-file: a random DEK (data encryption key) encrypts the file with
 * AES-256-GCM. The DEK is then "wrapped" (encrypted) by an org-level master
 * key so the plaintext DEK is never persisted. Only the wrapped DEK, the IV
 * and a SHA-256 integrity hash are stored — never plaintext.
 *
 * Master key is supplied via AADHAR_MASTER_KEY (base64, 32 bytes). Rotate it
 * by re-wrapping stored DEKs; file ciphertext stays valid.
 */

const ALGO = 'aes-256-gcm';
const IV_LEN = 12; // 96-bit IV for GCM
const KEY_LEN = 32; // 256-bit

function b64(buf: Buffer): string {
  return buf.toString('base64');
}
function unb64(str: string): Buffer {
  return Buffer.from(str, 'base64');
}

/** Read and validate the master key from the environment. */
export function getMasterKey(): Buffer {
  const raw = process.env.AADHAR_MASTER_KEY;
  if (!raw) {
    throw new Error(
      'AADHAR_MASTER_KEY is not set. Generate one with: openssl rand -base64 32'
    );
  }
  let key: Buffer;
  try {
    key = unb64(raw.trim());
  } catch {
    throw new Error('AADHAR_MASTER_KEY must be valid base64');
  }
  if (key.length !== KEY_LEN) {
    throw new Error(
      `AADHAR_MASTER_KEY must decode to ${KEY_LEN} bytes (got ${key.length}). Regenerate with: openssl rand -base64 32`
    );
  }
  return key;
}

/** Whether encryption is configured (master key present + valid). */
export function isEncryptionConfigured(): boolean {
  try {
    getMasterKey();
    return true;
  } catch {
    return false;
  }
}

export type EncryptedPayload = {
  ciphertext: Buffer;
  iv: string; // base64
  encFileKey: string; // base64 wrapped DEK
  fileHash: string; // sha256 hex of plaintext
};

/** Encrypt a file buffer with a fresh per-file DEK wrapped by the master key. */
export function encryptFile(plaintext: Buffer): EncryptedPayload {
  const master = getMasterKey();

  // Per-file DEK
  const dek = crypto.randomBytes(KEY_LEN);
  const iv = crypto.randomBytes(IV_LEN);

  const cipher = crypto.createCipheriv(ALGO, dek, iv);
  const ciphertext = Buffer.concat([cipher.update(plaintext), cipher.final()]);
  const authTag = cipher.getAuthTag();

  // Ciphertext layout: [authTag(16)][encrypted bytes]
  const body = Buffer.concat([authTag, ciphertext]);

  // Wrap the DEK with the master key (separate IV)
  const wrapIv = crypto.randomBytes(IV_LEN);
  const wrapper = crypto.createCipheriv(ALGO, master, wrapIv);
  const wrappedDek = Buffer.concat([wrapper.update(dek), wrapper.final()]);
  const wrapTag = wrapper.getAuthTag();
  const encFileKey = Buffer.concat([wrapIv, wrapTag, wrappedDek]);

  const fileHash = crypto.createHash('sha256').update(plaintext).digest('hex');

  return {
    ciphertext: body,
    iv: b64(iv),
    encFileKey: b64(encFileKey),
    fileHash,
  };
}

/** Decrypt a previously encrypted file back to plaintext. Verifies integrity. */
export function decryptFile(input: {
  ciphertext: Buffer;
  iv: string;
  encFileKey: string;
  expectedHash?: string;
}): Buffer {
  const master = getMasterKey();

  const encFileKey = unb64(input.encFileKey);
  const wrapIv = encFileKey.subarray(0, IV_LEN);
  const wrapTag = encFileKey.subarray(IV_LEN, IV_LEN + 16);
  const wrappedDek = encFileKey.subarray(IV_LEN + 16);

  const unwrapper = crypto.createDecipheriv(ALGO, master, wrapIv);
  unwrapper.setAuthTag(wrapTag);
  const dek = Buffer.concat([unwrapper.update(wrappedDek), unwrapper.final()]);

  const iv = unb64(input.iv);
  const authTag = input.ciphertext.subarray(0, 16);
  const body = input.ciphertext.subarray(16);

  const decipher = crypto.createDecipheriv(ALGO, dek, iv);
  decipher.setAuthTag(authTag);
  const plaintext = Buffer.concat([decipher.update(body), decipher.final()]);

  if (input.expectedHash) {
    const hash = crypto.createHash('sha256').update(plaintext).digest('hex');
    if (hash !== input.expectedHash) {
      throw new Error('Document integrity check failed (hash mismatch)');
    }
  }
  return plaintext;
}

/** URL-safe single-use token for public upload links. */
export function generateUploadToken(): string {
  return crypto.randomBytes(32).toString('base64url');
}

/** Hash a token for storage if we ever want to avoid storing raw tokens. */
export function hashToken(token: string): string {
  return crypto.createHash('sha256').update(token).digest('hex');
}

/** Constant-time string comparison (for webhook/signature verification). */
export function timingSafeEqualStr(a: string, b: string): boolean {
  const ab = Buffer.from(a);
  const bb = Buffer.from(b);
  if (ab.length !== bb.length) return false;
  return crypto.timingSafeEqual(ab, bb);
}
