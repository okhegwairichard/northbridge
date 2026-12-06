const crypto = require("node:crypto");
const fs = require("node:fs");
const fsp = require("node:fs/promises");
const { pipeline } = require("node:stream/promises");

const MAGIC = Buffer.from("NBBK1");
const IV_LENGTH = 12;
const TAG_LENGTH = 16;
const HEADER_LENGTH = MAGIC.length + IV_LENGTH;

function parseEncryptionKey(value) {
  const key = String(value || "");
  if (!/^[a-f0-9]{64}$/i.test(key)) {
    throw new Error("BACKUP_ENCRYPTION_KEY must be a 32-byte hexadecimal key.");
  }
  return Buffer.from(key, "hex");
}

function authenticatedBackupError(error) {
  if (error.code === "ERR_CRYPTO_INVALID_AUTH_TAG"
    || /unable to authenticate/i.test(error.message || "")) {
    return new Error("Encrypted backup authentication failed; check the key or backup integrity.");
  }
  return error;
}

async function encryptStream(source, destinationPath, key) {
  const iv = crypto.randomBytes(IV_LENGTH);
  const cipher = crypto.createCipheriv("aes-256-gcm", key, iv);

  try {
    await fsp.writeFile(destinationPath, Buffer.concat([MAGIC, iv]), { flag: "wx" });
    await pipeline(
      source,
      cipher,
      fs.createWriteStream(destinationPath, { flags: "a" })
    );
    await fsp.appendFile(destinationPath, cipher.getAuthTag());
  } catch (error) {
    await fsp.rm(destinationPath, { force: true });
    throw error;
  }
}

async function encryptFile(sourcePath, destinationPath, key) {
  await encryptStream(fs.createReadStream(sourcePath), destinationPath, key);
}

async function decryptStream(sourcePath, destination, key) {
  const source = await fsp.open(sourcePath, "r");

  try {
    const stats = await source.stat();
    if (stats.size < HEADER_LENGTH + TAG_LENGTH) {
      throw new Error("Encrypted backup is incomplete.");
    }

    const header = Buffer.alloc(HEADER_LENGTH);
    const headerRead = await source.read(header, 0, header.length, 0);
    const tag = Buffer.alloc(TAG_LENGTH);
    const tagRead = await source.read(tag, 0, tag.length, stats.size - TAG_LENGTH);
    if (headerRead.bytesRead !== header.length || tagRead.bytesRead !== tag.length
      || !header.subarray(0, MAGIC.length).equals(MAGIC)) {
      throw new Error("Encrypted backup format is invalid.");
    }

    const decipher = crypto.createDecipheriv(
      "aes-256-gcm",
      key,
      header.subarray(MAGIC.length)
    );
    decipher.setAuthTag(tag);
    await pipeline(
      fs.createReadStream(sourcePath, {
        start: HEADER_LENGTH,
        end: stats.size - TAG_LENGTH - 1
      }),
      decipher,
      destination
    );
  } catch (error) {
    throw authenticatedBackupError(error);
  } finally {
    await source.close();
  }
}

async function decryptFile(sourcePath, destinationPath, key) {
  try {
    await decryptStream(sourcePath, fs.createWriteStream(destinationPath, { flags: "wx" }), key);
  } catch (error) {
    await fsp.rm(destinationPath, { force: true });
    throw error;
  }
}

module.exports = { decryptFile, decryptStream, encryptFile, encryptStream, parseEncryptionKey };
