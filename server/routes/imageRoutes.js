const express = require("express");
const multer = require("multer");
const cloudinaryService = require("../services/cloudinaryService");
const { requireAdmin, requireSameOrigin } = require("../middleware/adminAuth");

const router = express.Router();
const maxImageSize = 10 * 1024 * 1024;
const allowedMimeTypes = new Set(["image/jpeg", "image/png", "image/webp"]);
const imageUpload = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: maxImageSize, files: 1, fields: 0 }
}).single("image");

function hasExpectedImageSignature(file) {
  const buffer = file.buffer;
  if (file.mimetype === "image/jpeg") {
    return buffer.length >= 3 && buffer[0] === 0xff && buffer[1] === 0xd8 && buffer[2] === 0xff;
  }
  if (file.mimetype === "image/png") {
    return buffer.length >= 8
      && buffer.subarray(0, 8).equals(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]));
  }
  return file.mimetype === "image/webp"
    && buffer.length >= 12
    && buffer.toString("ascii", 0, 4) === "RIFF"
    && buffer.toString("ascii", 8, 12) === "WEBP";
}

function receivePortrait(request, response, next) {
  imageUpload(request, response, (error) => {
    if (!error) {
      next();
      return;
    }
    if (error instanceof multer.MulterError) {
      const tooLarge = error.code === "LIMIT_FILE_SIZE";
      response.status(tooLarge ? 413 : 400).json({
        error: tooLarge ? "Choose an image smaller than 10 MB." : "Upload one portrait image at a time."
      });
      return;
    }
    next(error);
  });
}

function logCloudinaryFailure(action, error) {
  console.error(`Cloudinary portrait ${action} failed.`, {
    errorCode: error.http_code || error.code || error.name || "CloudinaryError"
  });
}

router.post("/admin/images", requireSameOrigin, requireAdmin, receivePortrait, async (request, response) => {
  if (!request.file || !allowedMimeTypes.has(request.file.mimetype) || !hasExpectedImageSignature(request.file)) {
    response.status(400).json({ error: "Choose a valid JPEG, PNG, or WebP image." });
    return;
  }

  try {
    response.status(201).json(await cloudinaryService.uploadPortrait(request.file.buffer));
  } catch (error) {
    logCloudinaryFailure("upload", error);
    if (error.code === "CLOUDINARY_NOT_CONFIGURED") {
      response.status(503).json({ error: error.message });
      return;
    }
    response.status(502).json({ error: "Cloudinary could not store this portrait. Please try again." });
  }
});

router.delete("/admin/images", requireSameOrigin, requireAdmin, async (request, response) => {
  const publicId = request.body?.publicId;
  if (!cloudinaryService.isPortraitPublicId(publicId)) {
    response.status(400).json({ error: "That portrait cannot be removed." });
    return;
  }

  try {
    const result = await cloudinaryService.deletePortrait(publicId);
    if (!["ok", "not found"].includes(result.result)) {
      throw new Error("Cloudinary did not confirm portrait removal.");
    }
    response.json({ deleted: true });
  } catch (error) {
    logCloudinaryFailure("deletion", error);
    if (error.code === "CLOUDINARY_NOT_CONFIGURED") {
      response.status(503).json({ error: error.message });
      return;
    }
    response.status(502).json({ error: "Cloudinary could not remove this portrait. The talent profile was not removed." });
  }
});

module.exports = router;
