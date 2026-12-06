const assert = require("node:assert/strict");
const fs = require("node:fs/promises");
const os = require("node:os");
const path = require("node:path");
const test = require("node:test");
const {
  BACKUP_EXTENSION,
  BACKUP_PREFIX,
  RETENTION_DAYS,
  createToolConnection,
  localRestoreUri,
  listBackups,
  makeBackupName,
  removeExpiredBackups,
  getRestoredDocumentCount
} = require("./backupMongo");

test("backup names are stable, sortable UTC timestamps", () => {
  assert.equal(
    makeBackupName(new Date("2026-12-06T01:02:03.000Z")),
    `${BACKUP_PREFIX}20261206T010203Z${BACKUP_EXTENSION}`
  );
  assert.equal(RETENTION_DAYS, 28);
});

test("retention removes only expired backup files and keeps recent or unrelated files", async (context) => {
  const directory = await fs.mkdtemp(path.join(os.tmpdir(), "northbridge-backup-retention-"));
  context.after(() => fs.rm(directory, { recursive: true, force: true }));
  const oldBackup = path.join(directory, `${BACKUP_PREFIX}old${BACKUP_EXTENSION}`);
  const currentBackup = path.join(directory, `${BACKUP_PREFIX}current${BACKUP_EXTENSION}`);
  const unrelated = path.join(directory, "notes.txt");
  const now = new Date("2026-12-06T00:00:00.000Z");
  await Promise.all([
    fs.writeFile(oldBackup, "old"),
    fs.writeFile(currentBackup, "current"),
    fs.writeFile(unrelated, "unrelated")
  ]);
  const expiredAt = new Date(now.getTime() - (RETENTION_DAYS + 1) * 24 * 60 * 60 * 1000);
  const recentAt = new Date(now.getTime() - 24 * 60 * 60 * 1000);
  await fs.utimes(oldBackup, expiredAt, expiredAt);
  await fs.utimes(currentBackup, recentAt, recentAt);

  assert.equal(await removeExpiredBackups(directory, now), 1);
  assert.deepEqual((await listBackups(directory)).map((backup) => path.basename(backup.filePath)), [
    path.basename(currentBackup)
  ]);
  assert.equal(await fs.readFile(unrelated, "utf8"), "unrelated");
});

test("database tool connection keeps URI passwords out of process arguments", async (context) => {
  const directory = await fs.mkdtemp(path.join(os.tmpdir(), "northbridge-backup-config-"));
  context.after(() => fs.rm(directory, { recursive: true, force: true }));
  const connection = await createToolConnection(
    "mongodb+srv://backup-user:private%40password@example.mongodb.net/?retryWrites=true",
    directory
  );
  const config = await fs.readFile(connection.configArgs[0].slice("--config=".length), "utf8");

  assert.equal(connection.uri.includes("private"), false);
  assert.equal(connection.uri.includes("backup-user"), true);
  assert.match(config, /private@password/);
});

test("restore verification only targets local MongoDB servers", () => {
  const originalUri = process.env.BACKUP_RESTORE_MONGODB_URI;
  try {
    delete process.env.BACKUP_RESTORE_MONGODB_URI;
    assert.equal(localRestoreUri(), "mongodb://127.0.0.1:27017");
    process.env.BACKUP_RESTORE_MONGODB_URI = "mongodb://localhost:27017";
    assert.equal(localRestoreUri(), "mongodb://localhost:27017");
    process.env.BACKUP_RESTORE_MONGODB_URI = "mongodb+srv://cluster.example.net";
    assert.throws(localRestoreUri, /restricted to a local MongoDB server/);
  } finally {
    if (originalUri === undefined) delete process.env.BACKUP_RESTORE_MONGODB_URI;
    else process.env.BACKUP_RESTORE_MONGODB_URI = originalUri;
  }
});

test("restored database verification rejects an empty restore", async () => {
  const database = {
    listCollections: () => ({ toArray: async () => [] })
  };
  await assert.rejects(getRestoredDocumentCount(database), /produced no collections/);
});
