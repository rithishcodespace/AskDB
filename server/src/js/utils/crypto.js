const crypto = require("crypto");

const ENCRYPTED_PREFIX = "enc:v1:";
const ALGORITHM = "aes-256-gcm";
const IV_LENGTH = 12;

/**
 * Derives a 32-byte AES-256 key from TOKEN_ENCRYPTION_KEY (or JWT_SECRET fallback in non-strict dev).
 */
function getEncryptionKey() {
  const rawKey =
    process.env.TOKEN_ENCRYPTION_KEY ||
    (process.env.NODE_ENV !== "production" ? process.env.JWT_SECRET : null);

  if (!rawKey || !String(rawKey).trim()) {
    throw new Error("TOKEN_ENCRYPTION_KEY environment variable is required for credential encryption.");
  }

  const trimmed = String(rawKey).trim();
  if (/^[0-9a-fA-F]{64}$/.test(trimmed)) {
    return Buffer.from(trimmed, "hex");
  }

  return crypto.createHash("sha256").update(trimmed, "utf8").digest();
}

/**
 * Returns true if the stored credential already uses the encrypted format.
 */
function isEncryptedCredential(value) {
  return typeof value === "string" && value.startsWith(ENCRYPTED_PREFIX);
}

/**
 * Encrypts a plaintext database credential using AES-256-GCM.
 * Empty/null values are preserved without unnecessary ciphertext.
 */
function encryptCredential(plaintext) {
  if (plaintext === null || plaintext === undefined) return null;
  const str = String(plaintext);
  if (str === "") return "";
  if (isEncryptedCredential(str)) return str;

  const key = getEncryptionKey();
  const iv = crypto.randomBytes(IV_LENGTH);
  const cipher = crypto.createCipheriv(ALGORITHM, key, iv);

  const encrypted = Buffer.concat([cipher.update(str, "utf8"), cipher.final()]);
  const authTag = cipher.getAuthTag();

  return `${ENCRYPTED_PREFIX}${iv.toString("base64")}:${authTag.toString("base64")}:${encrypted.toString("base64")}`;
}

/**
 * Decrypts an AES-256-GCM encrypted credential on the trusted backend.
 * Transparently returns legacy plaintext values to support zero-downtime migration.
 */
function decryptCredential(storedValue) {
  if (storedValue === null || storedValue === undefined) return null;
  const str = String(storedValue);
  if (str === "") return "";
  if (!isEncryptedCredential(str)) {
    return str;
  }

  const payload = str.slice(ENCRYPTED_PREFIX.length);
  const parts = payload.split(":");
  if (parts.length !== 3) {
    throw new Error("Malformed encrypted credential format.");
  }

  const [ivB64, tagB64, dataB64] = parts;
  const key = getEncryptionKey();
  const iv = Buffer.from(ivB64, "base64");
  const authTag = Buffer.from(tagB64, "base64");
  const ciphertext = Buffer.from(dataB64, "base64");

  const decipher = crypto.createDecipheriv(ALGORITHM, key, iv);
  decipher.setAuthTag(authTag);

  const decrypted = Buffer.concat([decipher.update(ciphertext), decipher.final()]);
  return decrypted.toString("utf8");
}

module.exports = {
  ENCRYPTED_PREFIX,
  isEncryptedCredential,
  encryptCredential,
  decryptCredential,
};

