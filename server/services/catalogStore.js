const { getCollection } = require("./mongoDatabase");
const cloudinaryService = require("./cloudinaryService");
const { initialTalent } = require("../../public/data");

const categories = new Set(["Music", "Film", "Culture"]);
const experienceIds = new Set(["show", "meet", "fan", "foundation"]);
const importMarker = "legacy-browser-catalog-v1";

function normalizeTalent(value) {
  const input = value && typeof value === "object" ? value : {};
  const text = (field, maxLength) => typeof input[field] === "string" ? input[field].trim().slice(0, maxLength) : "";
  const id = text("id", 100);
  const name = text("name", 120);
  const category = text("category", 40);
  const role = text("role", 160);
  const location = text("location", 120);
  const image = text("image", 2000);
  const bio = text("bio", 3000);
  const foundation = text("foundation", 300);
  const services = Array.isArray(input.services) ? [...new Set(input.services.filter((item) => experienceIds.has(item)))] : [];
  const validId = /^[a-zA-Z0-9][a-zA-Z0-9_-]{0,99}$/.test(id);
  const validImage = image.startsWith("https://");
  if (!validId || !name || !categories.has(category) || !role || !location || !validImage || !services.length) return null;

  const prices = {};
  if (input.prices && typeof input.prices === "object" && !Array.isArray(input.prices)) {
    ["show", "meet", "fan"].forEach((serviceId) => {
      const price = Number(input.prices[serviceId]);
      if (Number.isFinite(price) && price > 0 && price <= 100000000) prices[serviceId] = price;
    });
  }
  const imagePublicId = typeof input.imagePublicId === "string" && cloudinaryService.isPortraitPublicId(input.imagePublicId)
    ? input.imagePublicId
    : "";
  return {
    id,
    name,
    category,
    role,
    location,
    image,
    bio,
    services,
    foundation,
    prices,
    ...(imagePublicId ? { imagePublicId } : {})
  };
}

function normalizeWallet(value) {
  const input = value && typeof value === "object" ? value : {};
  const wallet = {
    id: typeof input.id === "string" ? input.id.trim() : "",
    currency: typeof input.currency === "string" ? input.currency.trim() : "",
    network: typeof input.network === "string" ? input.network.trim() : "",
    address: typeof input.address === "string" ? input.address.trim() : ""
  };
  if (!/^[a-zA-Z0-9_-]{1,120}$/.test(wallet.id)
    || !wallet.currency || wallet.currency.length > 32
    || !wallet.network || wallet.network.length > 80
    || !wallet.address || wallet.address.length > 240) return null;
  return wallet;
}

async function getCatalog() {
  const talentCollection = await getCollection("talent");
  const walletCollection = await getCollection("wallets");
  const [talent, wallets] = await Promise.all([
    talentCollection.find({}, { projection: { _id: 0 } }).sort({ createdAt: -1, order: 1, id: 1 }).toArray(),
    walletCollection.find({}, { projection: { _id: 0 } }).sort({ createdAt: -1, id: 1 }).toArray()
  ]);
  return { talent, wallets };
}

async function getTalent(id) {
  const collection = await getCollection("talent");
  return collection.findOne({ id }, { projection: { _id: 0 } });
}

async function createTalent(value) {
  const talent = normalizeTalent(value);
  if (!talent) return null;
  const collection = await getCollection("talent");
  const record = { ...talent, createdAt: new Date().toISOString() };
  await collection.insertOne(record);
  return record;
}

async function deleteTalent(id) {
  const collection = await getCollection("talent");
  const result = await collection.deleteOne({ id });
  return result.deletedCount > 0;
}

async function createWallet(value) {
  const wallet = normalizeWallet(value);
  if (!wallet) return null;
  const collection = await getCollection("wallets");
  const record = { ...wallet, createdAt: new Date().toISOString() };
  await collection.insertOne(record);
  return record;
}

async function deleteWallet(id) {
  const collection = await getCollection("wallets");
  const result = await collection.deleteOne({ id });
  return result.deletedCount > 0;
}

async function isLegacyCatalogImported() {
  const metadata = await getCollection("appMetadata");
  return Boolean(await metadata.findOne({ _id: importMarker }));
}

async function importLegacyCatalog(legacyTalent, legacyWallets) {
  const metadata = await getCollection("appMetadata");
  if (await metadata.findOne({ _id: importMarker })) return false;
  const talentCollection = await getCollection("talent");
  const walletCollection = await getCollection("wallets");
  const profiles = legacyTalent.map(normalizeTalent);
  const wallets = legacyWallets.map(normalizeWallet);
  if (profiles.some((profile) => !profile) || wallets.some((wallet) => !wallet)) {
    const error = new Error("Some browser-stored talent or wallet records could not be imported.");
    error.code = "INVALID_LEGACY_CATALOG";
    throw error;
  }
  if (profiles.length) {
    await talentCollection.bulkWrite(profiles.map((profile) => ({
      updateOne: {
        filter: { id: profile.id },
        update: { $setOnInsert: { ...profile, createdAt: new Date().toISOString() } },
        upsert: true
      }
    })));
  }
  const importedProfileIds = profiles.map((profile) => profile.id);
  const seedProfileIds = initialTalent.map((person) => person.id);
  await talentCollection.deleteMany({
    id: { $in: seedProfileIds, $nin: importedProfileIds }
  });
  if (wallets.length) {
    await walletCollection.bulkWrite(wallets.map((wallet) => ({
      updateOne: {
        filter: { id: wallet.id },
        update: { $setOnInsert: { ...wallet, createdAt: new Date().toISOString() } },
        upsert: true
      }
    })));
  }
  await metadata.updateOne(
    { _id: importMarker },
    { $setOnInsert: { completedAt: new Date().toISOString() } },
    { upsert: true }
  );
  return true;
}

module.exports = {
  createTalent,
  createWallet,
  deleteTalent,
  deleteWallet,
  getCatalog,
  getTalent,
  importLegacyCatalog,
  isLegacyCatalogImported,
  normalizeTalent,
  normalizeWallet
};
