const express = require("express");
const catalogStore = require("../services/catalogStore");
const cloudinaryService = require("../services/cloudinaryService");
const { requireAdmin, requireSameOrigin } = require("../middleware/adminAuth");

const router = express.Router();
const maxCatalogItems = 100;

function logCatalogFailure(action, error) {
  console.error(`Management catalog ${action} failed.`, {
    errorCode: error.code || error.name || "CatalogError"
  });
}

router.get("/catalog", async (request, response) => {
  const [catalog, legacyImportComplete] = await Promise.all([
    catalogStore.getCatalog(),
    catalogStore.isLegacyCatalogImported()
  ]);
  response.json({ ...catalog, legacyImportComplete });
});

router.get("/admin/catalog", requireAdmin, async (request, response) => {
  const [catalog, legacyImportComplete] = await Promise.all([
    catalogStore.getCatalog(),
    catalogStore.isLegacyCatalogImported()
  ]);
  response.json({ ...catalog, legacyImportComplete });
});

router.post("/admin/catalog/import", requireSameOrigin, requireAdmin, async (request, response) => {
  const talent = request.body?.talent;
  const wallets = request.body?.wallets;
  if (!Array.isArray(talent) || !Array.isArray(wallets)
    || talent.length > maxCatalogItems || wallets.length > maxCatalogItems) {
    response.status(400).json({ error: "The browser catalog is invalid or too large to import." });
    return;
  }
  try {
    const imported = await catalogStore.importLegacyCatalog(talent, wallets);
    response.json({ imported });
  } catch (error) {
    if (error.code === "INVALID_LEGACY_CATALOG") {
      response.status(400).json({ error: error.message });
      return;
    }
    throw error;
  }
});

router.post("/admin/talent", requireSameOrigin, requireAdmin, async (request, response) => {
  try {
    const talent = await catalogStore.createTalent(request.body?.talent);
    if (!talent) {
      response.status(400).json({ error: "The talent profile is incomplete or invalid." });
      return;
    }
    response.status(201).json({ talent });
  } catch (error) {
    if (error.code === 11000) {
      response.status(409).json({ error: "A talent profile with that ID already exists." });
      return;
    }
    throw error;
  }
});

router.delete("/admin/talent/:id", requireSameOrigin, requireAdmin, async (request, response) => {
  const talent = await catalogStore.getTalent(request.params.id);
  if (!talent) {
    response.status(404).json({ error: "That talent profile could not be found." });
    return;
  }
  // if (talent.imagePublicId) {
  //   try {
  //     const result = await cloudinaryService.deletePortrait(talent.imagePublicId);
  //     if (!["ok", "not found"].includes(result.result)) throw new Error("Cloudinary did not confirm portrait removal.");
  //   } catch (error) {
  //     logCatalogFailure("portrait deletion", error);
  //     response.status(502).json({ error: "The portrait could not be removed from Cloudinary, so the profile was kept." });
  //     return;
  //   }
  // }
  if (talent.imagePublicId) {
  try {
    const result = await cloudinaryService.deletePortrait(talent.imagePublicId);
    if (!["ok", "not found"].includes(result?.result)) {
      throw new Error(`Unexpected Cloudinary result: ${JSON.stringify(result)}`);
    }
  } catch (error) {
    console.error("Portrait deletion failed:", {
      publicId: talent.imagePublicId,
      message: error?.message,
      raw: error,
    });
    logCatalogFailure("portrait deletion", error);
    response.status(502).json({
      error: "The portrait could not be removed from Cloudinary, so the profile was kept.",
    });
    return;
  }
}
  if (!await catalogStore.deleteTalent(talent.id)) {
    response.status(409).json({ error: "The talent profile changed before it could be removed. Refresh and try again." });
    return;
  }
  response.json({ deleted: true });
});

router.post("/admin/wallets", requireSameOrigin, requireAdmin, async (request, response) => {
  try {
    const wallet = await catalogStore.createWallet(request.body?.wallet);
    if (!wallet) {
      response.status(400).json({ error: "The wallet details are incomplete or invalid." });
      return;
    }
    response.status(201).json({ wallet });
  } catch (error) {
    if (error.code === 11000) {
      response.status(409).json({ error: "A wallet with that ID already exists." });
      return;
    }
    throw error;
  }
});

router.delete("/admin/wallets/:id", requireSameOrigin, requireAdmin, async (request, response) => {
  const deleted = await catalogStore.deleteWallet(request.params.id);
  if (!deleted) {
    response.status(404).json({ error: "That wallet could not be found." });
    return;
  }
  response.json({ deleted: true });
});

module.exports = router;
