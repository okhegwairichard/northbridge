const { spawn } = require("node:child_process");
const crypto = require("node:crypto");
const fs = require("node:fs");
const fsp = require("node:fs/promises");
const os = require("node:os");
const path = require("node:path");
const { MongoClient } = require("mongodb");
const loadEnv = require("../server/config/loadEnv");
const { decryptStream, encryptStream, parseEncryptionKey } = require("./backupCrypto");

const RETENTION_DAYS = 28;
const BACKUP_PREFIX = "northbridge-backup-";
const BACKUP_EXTENSION = ".nbak";

function configuredDatabaseName() {
  const database = String(process.env.MONGODB_DATABASE || "northbridge_artist_management").trim();
  if (!database || /[\0/\\]/.test(database)) {
    throw new Error("MONGODB_DATABASE is not a valid database name.");
  }
  return database;
}

function configuredBackupDirectory() {
  return path.resolve(process.env.MONGODB_BACKUP_DIR
    || path.join(os.homedir(), "NorthbridgeBackups"));
}

function configuredEncryptionKey() {
  return parseEncryptionKey(process.env.BACKUP_ENCRYPTION_KEY);
}

function waitForTool(child, command) {
  return new Promise((resolve, reject) => {
    child.once("error", (error) => {
      if (error.code === "ENOENT") {
        reject(new Error(`${path.basename(command)} is missing. Install MongoDB Database Tools and ensure it is on PATH.`));
        return;
      }
      reject(new Error(`${path.basename(command)} could not start (${error.code || error.name}).`));
    });
    child.once("exit", (code, signal) => {
      if (code === 0) {
        resolve();
        return;
      }
      reject(new Error(`${path.basename(command)} failed (${signal || `exit code ${code}`}). Check the MongoDB URI, network access, and tool logs.`));
    });
  });
}

async function runDumpAndEncrypt(command, args, backupPath, key) {
  const child = spawn(command, args, { windowsHide: true, stdio: ["ignore", "pipe", "ignore"] });
  const completed = waitForTool(child, command);
  try {
    await encryptStream(child.stdout, backupPath, key);
    await completed;
  } catch (error) {
    if (child.exitCode === null && child.signalCode === null) child.kill();
    await completed.catch(() => {});
    await fsp.rm(backupPath, { force: true });
    throw error;
  }
}

async function runRestoreFromEncrypted(command, args, backupPath, key) {
  const child = spawn(command, args, { windowsHide: true, stdio: ["pipe", "ignore", "ignore"] });
  const completed = waitForTool(child, command);
  try {
    await decryptStream(backupPath, child.stdin, key);
    await completed;
  } catch (error) {
    if (child.exitCode === null && child.signalCode === null) child.kill();
    await completed.catch(() => {});
    throw error;
  }
}

async function createToolConnection(uri, temporaryDirectory) {
  let parsed;
  try {
    parsed = new URL(uri);
  } catch {
    throw new Error("MongoDB connection URI is invalid.");
  }

  const encodedPassword = parsed.password;
  if (!encodedPassword) return { uri, configArgs: [] };

  let password;
  try {
    password = decodeURIComponent(encodedPassword);
  } catch {
    throw new Error("MongoDB connection URI contains an invalid encoded password.");
  }
  parsed.password = "";
  const configPath = path.join(temporaryDirectory, "mongodb-tools.yml");
  await fsp.writeFile(configPath, `password: ${JSON.stringify(password)}\n`, { flag: "wx" });
  return { uri: parsed.toString(), configArgs: [`--config=${configPath}`] };
}

function makeBackupName(date = new Date()) {
  const timestamp = date.toISOString().replace(/[-:]/g, "").replace(/\.\d{3}Z$/, "Z");
  return `${BACKUP_PREFIX}${timestamp}${BACKUP_EXTENSION}`;
}

async function listBackups(directory) {
  const entries = await fsp.readdir(directory, { withFileTypes: true });
  const backups = [];
  for (const entry of entries) {
    if (!entry.isFile() || !entry.name.startsWith(BACKUP_PREFIX) || !entry.name.endsWith(BACKUP_EXTENSION)) continue;
    const filePath = path.join(directory, entry.name);
    const stats = await fsp.stat(filePath);
    backups.push({ filePath, modifiedAt: stats.mtime });
  }
  return backups.sort((first, second) => second.modifiedAt - first.modifiedAt);
}

async function removeExpiredBackups(directory, now = new Date()) {
  const expiry = now.getTime() - RETENTION_DAYS * 24 * 60 * 60 * 1000;
  const backups = await listBackups(directory);
  const expired = backups.filter((backup) => backup.modifiedAt.getTime() < expiry);
  await Promise.all(expired.map((backup) => fsp.unlink(backup.filePath)));
  return expired.length;
}

async function appendLog(directory, message) {
  await fsp.appendFile(path.join(directory, "backup.log"), `${new Date().toISOString()} ${message}\n`, "utf8");
}

async function createBackup() {
  const uri = String(process.env.MONGODB_URI || "").trim();
  if (!uri) throw new Error("MONGODB_URI must be configured before running a backup.");
  const database = configuredDatabaseName();
  const backupDirectory = configuredBackupDirectory();
  const key = configuredEncryptionKey();
  await fsp.mkdir(backupDirectory, { recursive: true });

  const temporaryDirectory = await fsp.mkdtemp(path.join(os.tmpdir(), "northbridge-mongodb-backup-"));
  const backupPath = path.join(backupDirectory, makeBackupName());

  try {
    const connection = await createToolConnection(uri, temporaryDirectory);
    await runDumpAndEncrypt(process.env.MONGODUMP_PATH || "mongodump", [
      ...connection.configArgs,
      `--uri=${connection.uri}`,
      `--db=${database}`,
      "--archive",
      "--gzip",
      "--quiet"
    ], backupPath, key);
  } catch (error) {
    await appendLog(backupDirectory, `Backup failed: ${error.message}`);
    throw error;
  } finally {
    await fsp.rm(temporaryDirectory, { recursive: true, force: true });
  }

  const backupStats = await fsp.stat(backupPath);
  if (backupStats.size <= 33) {
    await fsp.rm(backupPath, { force: true });
    const error = new Error("mongodump produced an empty archive.");
    await appendLog(backupDirectory, `Backup failed: ${error.message}`);
    throw error;
  }
  const removed = await removeExpiredBackups(backupDirectory);
  const message = `Encrypted MongoDB backup completed (${backupStats.size} bytes); removed ${removed} expired backup(s).`;
  console.log(message);
  await appendLog(backupDirectory, message);
}

function localRestoreUri() {
  const value = String(process.env.BACKUP_RESTORE_MONGODB_URI || "mongodb://127.0.0.1:27017").trim();
  let parsed;
  try {
    parsed = new URL(value);
  } catch {
    throw new Error("BACKUP_RESTORE_MONGODB_URI must be a local MongoDB connection URI.");
  }
  const hostname = parsed.hostname.replace(/^\[|\]$/g, "").toLowerCase();
  if (!["localhost", "127.0.0.1", "::1"].includes(hostname)) {
    throw new Error("Restore verification is restricted to a local MongoDB server.");
  }
  return value;
}

async function getRestoredDocumentCount(database) {
  const collections = await database.listCollections({}, { nameOnly: true }).toArray();
  if (!collections.length) throw new Error("Restore verification produced no collections.");
  let restoredDocuments = 0;
  for (const collection of collections) {
    restoredDocuments += await database.collection(collection.name).countDocuments();
  }
  return { collections: collections.length, documents: restoredDocuments };
}

async function verifyLatestBackup() {
  const backupDirectory = configuredBackupDirectory();
  const key = configuredEncryptionKey();
  const restoreUri = localRestoreUri();
  await fsp.mkdir(backupDirectory, { recursive: true });
  const backups = await listBackups(backupDirectory);
  if (!backups.length) throw new Error("No encrypted MongoDB backup is available to verify.");

  const sourceDatabase = configuredDatabaseName();
  const verificationDatabase = `northbridge_restore_check_${crypto.randomBytes(6).toString("hex")}`;
  const temporaryDirectory = await fsp.mkdtemp(path.join(os.tmpdir(), "northbridge-mongodb-restore-"));
  const client = new MongoClient(restoreUri, { serverSelectionTimeoutMS: 5000 });
  let connected = false;
  let verificationError;

  try {
    await client.connect();
    connected = true;
    await client.db("admin").command({ ping: 1 });
    const connection = await createToolConnection(restoreUri, temporaryDirectory);
    await runRestoreFromEncrypted(process.env.MONGORESTORE_PATH || "mongorestore", [
      ...connection.configArgs,
      `--uri=${connection.uri}`,
      "--archive",
      "--gzip",
      "--drop",
      `--nsInclude=${sourceDatabase}.*`,
      `--nsFrom=${sourceDatabase}.*`,
      `--nsTo=${verificationDatabase}.*`,
      "--quiet"
    ], backups[0].filePath, key);
    const result = await getRestoredDocumentCount(client.db(verificationDatabase));
    const message = `Restore verification succeeded for ${backups[0].filePath} (${result.collections} collection(s), ${result.documents} document(s)); isolated database will be removed.`;
    console.log(message);
    await appendLog(backupDirectory, message);
  } catch (error) {
    verificationError = error;
  } finally {
    try {
      if (connected) await client.db(verificationDatabase).dropDatabase();
    } catch (error) {
      verificationError = verificationError
        ? new AggregateError([verificationError, error], "Restore verification and isolated-database cleanup both failed.")
        : error;
    } finally {
      try {
        if (connected) await client.close();
      } finally {
        await fsp.rm(temporaryDirectory, { recursive: true, force: true });
      }
    }
  }

  if (verificationError) {
    await appendLog(backupDirectory, `Restore verification failed: ${verificationError.message}`);
    throw verificationError;
  }
}

async function main() {
  loadEnv();
  const action = process.argv[2];
  if (action === "backup") {
    await createBackup();
    return;
  }
  if (action === "verify") {
    await verifyLatestBackup();
    return;
  }
  throw new Error("Choose either 'backup' or 'verify'.");
}

if (require.main === module) {
  main().catch((error) => {
    console.error(error.message);
    process.exitCode = 1;
  });
}

module.exports = {
  BACKUP_EXTENSION,
  BACKUP_PREFIX,
  RETENTION_DAYS,
  createBackup,
  createToolConnection,
  getRestoredDocumentCount,
  listBackups,
  localRestoreUri,
  makeBackupName,
  removeExpiredBackups,
  verifyLatestBackup
};
