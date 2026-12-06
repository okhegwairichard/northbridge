const assert = require("node:assert/strict");
const crypto = require("node:crypto");
const fs = require("node:fs/promises");
const os = require("node:os");
const path = require("node:path");
const test = require("node:test");
const { Readable, Writable } = require("node:stream");
const { decryptFile, decryptStream, encryptFile, encryptStream, parseEncryptionKey } = require("./backupCrypto");

test("encrypted backup round-trips and authenticates content", async (context) => {
  const directory = await fs.mkdtemp(path.join(os.tmpdir(), "northbridge-backup-test-"));
  context.after(() => fs.rm(directory, { recursive: true, force: true }));
  const source = path.join(directory, "dump.archive");
  const encrypted = path.join(directory, "dump.nbak");
  const restored = path.join(directory, "restored.archive");
  const content = crypto.randomBytes(4096);
  const key = crypto.randomBytes(32);
  await fs.writeFile(source, content);

  await encryptFile(source, encrypted, key);
  await decryptFile(encrypted, restored, key);

  assert.deepEqual(await fs.readFile(restored), content);
  await assert.rejects(decryptFile(encrypted, path.join(directory, "wrong-key.archive"), crypto.randomBytes(32)), {
    message: "Encrypted backup authentication failed; check the key or backup integrity."
  });
});

test("backup encryption keys require exactly 32 hexadecimal bytes", () => {
  const key = crypto.randomBytes(32);
  assert.deepEqual(parseEncryptionKey(key.toString("hex")), key);
  assert.throws(() => parseEncryptionKey("not-a-key"), /32-byte hexadecimal key/);
});

test("encrypted backup rejects invalid and truncated files", async (context) => {
  const directory = await fs.mkdtemp(path.join(os.tmpdir(), "northbridge-backup-test-"));
  context.after(() => fs.rm(directory, { recursive: true, force: true }));
  const malformed = path.join(directory, "malformed.nbak");
  await fs.writeFile(malformed, Buffer.from("invalid"));

  await assert.rejects(
    decryptFile(malformed, path.join(directory, "malformed.archive"), crypto.randomBytes(32)),
    /Encrypted backup is incomplete/
  );
});

test("archive streams encrypt and decrypt without an intermediate plaintext file", async (context) => {
  const directory = await fs.mkdtemp(path.join(os.tmpdir(), "northbridge-backup-stream-"));
  context.after(() => fs.rm(directory, { recursive: true, force: true }));
  const encrypted = path.join(directory, "stream.nbak");
  const content = Buffer.from("mongodb archive contents");
  const chunks = [];
  const key = crypto.randomBytes(32);
  const sink = new Writable({
    write(chunk, encoding, callback) {
      chunks.push(Buffer.from(chunk));
      callback();
    }
  });

  await encryptStream(Readable.from([content]), encrypted, key);
  await decryptStream(encrypted, sink, key);

  assert.deepEqual(Buffer.concat(chunks), content);
  assert.equal((await fs.readdir(directory)).length, 1);
});
