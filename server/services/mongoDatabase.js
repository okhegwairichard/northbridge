const { MongoClient } = require("mongodb");
const { initialTalent } = require("../../public/data");

const defaultUri = "mongodb://127.0.0.1:27017";
const defaultDatabase = "northbridge_artist_management";
const talentSeedId = "initial-talent-seed-v1";
let clientPromise;
let databasePromise;

function getMongoClient() {
  const uri = String(process.env.MONGODB_URI || defaultUri).trim();
  if (!uri) {
    const error = new Error("Set MONGODB_URI in the server environment.");
    error.code = "MONGODB_NOT_CONFIGURED";
    throw error;
  }
  if (!clientPromise) {
    const client = new MongoClient(uri, { serverSelectionTimeoutMS: 10000, maxPoolSize: 10 });
    clientPromise = client.connect().then(() => client).catch((error) => {
      clientPromise = null;
      throw error;
    });
  }
  return clientPromise;
}

async function connectToDatabase() {
  const databaseName = String(process.env.MONGODB_DATABASE || defaultDatabase).trim();
  if (!databaseName) {
    const error = new Error("Set MONGODB_DATABASE in the server environment.");
    error.code = "MONGODB_NOT_CONFIGURED";
    throw error;
  }
  const client = await getMongoClient();
  return client.db(databaseName);
}

function initializeDatabase() {
  if (!databasePromise) {
    databasePromise = (async () => {
      const database = await connectToDatabase();
      const requests = database.collection("requests");
      const talent = database.collection("talent");
      const wallets = database.collection("wallets");
      const metadata = database.collection("appMetadata");
      const adminSessions = database.collection("adminSessions");
      await Promise.all([
        requests.createIndex({ reference: 1 }, { unique: true }),
        requests.createIndex({ createdAt: -1 }),
        requests.createIndex({ expiresAt: 1 }, { expireAfterSeconds: 0 }),
        talent.createIndex({ id: 1 }, { unique: true }),
        wallets.createIndex({ id: 1 }, { unique: true }),
        adminSessions.createIndex({ expiresAt: 1 }, { expireAfterSeconds: 0 })
      ]);
      if (initialTalent.length && !await metadata.findOne({ _id: talentSeedId })) {
        await talent.bulkWrite(initialTalent.map((person, order) => ({
          updateOne: {
            filter: { id: person.id },
            update: { $setOnInsert: { ...person, order } },
            upsert: true
          }
        })));
        await metadata.updateOne(
          { _id: talentSeedId },
          { $setOnInsert: { completedAt: new Date().toISOString() } },
          { upsert: true }
        );
      }
      return database;
    })().catch((error) => {
      console.error("Database initialization error:", error);
      databasePromise = null;
      return Promise.reject(error);
    });
  }
  return databasePromise;
}

async function getCollection(name) {
  const database = await initializeDatabase();
  return database.collection(name);
}

module.exports = { connectToDatabase, getCollection, getMongoClient, initializeDatabase };
