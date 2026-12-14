const fs = require("node:fs/promises");
const path = require("node:path");
const { getCollection } = require("./mongoDatabase");
const { redactRequestData, requestExpiry } = require("./requestPrivacy");

const legacyRequestFile = path.resolve(__dirname, "../../data/requests.json");
const migrationId = "legacy-json-requests-v1";
let migrationPromise;

async function readLegacyRequests() {
  try {
    const contents = await fs.readFile(legacyRequestFile, "utf8");
    const requests = JSON.parse(contents);
    if (!Array.isArray(requests)) throw new Error("The legacy request store must contain an array.");
    if (requests.some((request) => typeof request?.reference !== "string" || !request.reference)) {
      throw new Error("The legacy request store contains records without request references.");
    }
    return requests;
  } catch (error) {
    if (error.code === "ENOENT") return [];
    throw error;
  }
}

async function ensureLegacyRequestsImported(collection) {
  if (!migrationPromise) {
    migrationPromise = (async () => {
      const metadata = await getCollection("appMetadata");
      if (!await metadata.findOne({ _id: migrationId })) {
        const legacyRequests = await readLegacyRequests();
        if (legacyRequests.length) {
          await collection.bulkWrite(legacyRequests.map((request) => ({
            updateOne: {
              filter: { reference: request.reference },
              update: { $setOnInsert: request },
              upsert: true
            }
          })));
        }
        await metadata.updateOne(
          { _id: migrationId },
          { $setOnInsert: { completedAt: new Date().toISOString(), importedCount: legacyRequests.length } },
          { upsert: true }
        );
      }
      await removeLegacyRequestFile();
    })().catch((error) => {
      migrationPromise = null;
      throw error;
    });
  }
  return migrationPromise;
}

async function removeLegacyRequestFile() {
  try {
    await fs.unlink(legacyRequestFile);
  } catch (error) {
    if (error.code !== "ENOENT") throw error;
  }
}

async function getRequestsCollection() {
  const collection = await getCollection("requests");
  await ensureLegacyRequestsImported(collection);
  await assignExpiryToExistingRequests(collection);
  return collection;
}

async function assignExpiryToExistingRequests(collection) {
  const records = await collection.find({ expiresAt: { $exists: false } }, {
    projection: { _id: 1, createdAt: 1 }
  }).toArray();
  if (!records.length) return;

  await collection.bulkWrite(records.map((record) => ({
    updateOne: {
      filter: { _id: record._id, expiresAt: { $exists: false } },
      update: { $set: { expiresAt: requestExpiry(record.createdAt) } }
    }
  })));
}

async function getRequests() {
  const collection = await getRequestsCollection();
  return collection.find({ expiresAt: { $gt: new Date() } }, { projection: { _id: 0 } })
    .sort({ createdAt: -1 })
    .toArray();
}

async function getRequest(reference) {
  const collection = await getRequestsCollection();
  return collection.findOne(
    { reference, expiresAt: { $gt: new Date() } },
    { projection: { _id: 0 } }
  );
}

async function getRequestByTxReference(txReference) {
  const collection = await getRequestsCollection();
  return collection.findOne(
    { txReference: txReference, expiresAt: { $gt: new Date() } },
    { projection: { _id: 0 } }
  );
}

async function createRequest(request) {
  const collection = await getRequestsCollection();
  const now = new Date();
  await collection.deleteOne({ reference: request.reference, expiresAt: { $lte: now } });
  const existing = await collection.findOne(
    { reference: request.reference, expiresAt: { $gt: now } },
    { projection: { _id: 0 } }
  );
  if (existing) {
    const matches = ["email", "personName", "service", "amount", "paymentMethod"]
      .every((key) => existing[key] === request[key]);
    if (!matches) {
      const error = new Error("That request reference is already in use.");
      error.code = "DUPLICATE_REFERENCE";
      throw error;
    }
    return { request: existing, created: false };
  }

  const createdAt = new Date();
  const createdRequest = {
    ...request,
    status: "Pending",
    createdAt: createdAt.toISOString(),
    expiresAt: requestExpiry(createdAt),
    emailNotifications: { Pending: "Sending" }
  };
  try {
    await collection.insertOne(createdRequest);
    return { request: createdRequest, created: true };
  } catch (error) {
    if (error.code !== 11000) throw error;
    const duplicate = await collection.findOne(
      { reference: request.reference, expiresAt: { $gt: new Date() } },
      { projection: { _id: 0 } }
    );
    if (!duplicate) throw error;
    const matches = ["email", "personName", "service", "amount", "paymentMethod"]
      .every((key) => duplicate[key] === request[key]);
    if (!matches) {
      const conflict = new Error("That request reference is already in use.");
      conflict.code = "DUPLICATE_REFERENCE";
      throw conflict;
    }
    return { request: duplicate, created: false };
  }
}

async function setRequestStatus(reference, status) {
  const collection = await getRequestsCollection();
  const request = await collection.findOne(
    { reference, expiresAt: { $gt: new Date() } },
    { projection: { _id: 0 } }
  );
  if (!request) return { request: null, conflict: false };
  if (request.status !== "Pending" && request.status !== status) return { request, conflict: true };
  if (request.status === status) return { request, conflict: false };

  const updates = { status, updatedAt: new Date().toISOString() };
  if (!request.redactedAt) updates[`emailNotifications.${status}`] = "Sending";
  await collection.updateOne(
    { reference, status: "Pending", expiresAt: { $gt: new Date() } },
    { $set: updates }
  );
  const updated = await collection.findOne(
    { reference, expiresAt: { $gt: new Date() } },
    { projection: { _id: 0 } }
  );
  if (!updated) return { request: null, conflict: false };
  return { request: updated, conflict: updated.status !== status };
}

async function setEmailStatus(reference, status, emailStatus) {
  const collection = await getRequestsCollection();
  await collection.updateOne(
    { reference, expiresAt: { $gt: new Date() } },
    { $set: { [`emailNotifications.${status}`]: emailStatus } }
  );
  return getRequest(reference);
}

async function updateLegacyRequest(reference, update) {
  let contents;
  try {
    contents = await fs.readFile(legacyRequestFile, "utf8");
  } catch (error) {
    if (error.code === "ENOENT") return;
    throw error;
  }

  const requests = JSON.parse(contents);
  if (!Array.isArray(requests)) throw new Error("The legacy request store must contain an array.");
  let changed = false;
  const updatedRequests = requests.map((request) => {
    if (request?.reference !== reference) return request;
    changed = true;
    return update(request);
  });
  if (changed) {
    await fs.writeFile(legacyRequestFile, JSON.stringify(updatedRequests, null, 2), "utf8");
  }
}

async function removeLegacyRequest(reference) {
  let contents;
  try {
    contents = await fs.readFile(legacyRequestFile, "utf8");
  } catch (error) {
    if (error.code === "ENOENT") return;
    throw error;
  }

  const requests = JSON.parse(contents);
  if (!Array.isArray(requests)) throw new Error("The legacy request store must contain an array.");
  const updatedRequests = requests.filter((request) => request?.reference !== reference);
  if (updatedRequests.length !== requests.length) {
    await fs.writeFile(legacyRequestFile, JSON.stringify(updatedRequests, null, 2), "utf8");
  }
}

async function redactRequest(reference) {
  const collection = await getRequestsCollection();
  const request = await getRequest(reference);
  if (!request) return null;
  if (request.redactedAt) return request;

  const redactedAt = new Date().toISOString();
  await updateLegacyRequest(reference, (legacyRequest) => redactRequestData(legacyRequest, redactedAt));
  await collection.updateOne(
    { reference, expiresAt: { $gt: new Date() }, redactedAt: { $exists: false } },
    {
      $set: { redactedAt },
      $unset: {
        customerName: "",
        email: "",
        phone: "",
        txReference: "",
        wallet: "",
        details: ""
      }
    }
  );
  return getRequest(reference);
}

async function deleteRequest(reference) {
  const collection = await getRequestsCollection();
  await removeLegacyRequest(reference);
  const result = await collection.deleteOne({ reference });
  return result.deletedCount > 0;
}

module.exports = {
  createRequest,
  deleteRequest,
  getRequest,
  getRequestByTxReference,
  getRequests,
  redactRequest,
  setEmailStatus,
  setRequestStatus
};
