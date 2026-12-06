const { randomUUID } = require("node:crypto");
const { v2: cloudinary } = require("cloudinary");

const portraitFolder = "northbridge/artist-portraits";
const publicIdPattern = /^northbridge\/artist-portraits\/[a-f0-9-]{36}$/;

function configureCloudinary() {
  const cloudName = String(process.env.CLOUDINARY_CLOUD_NAME || "").trim();
  const apiKey = String(process.env.CLOUDINARY_API_KEY || "").trim();
  const apiSecret = String(process.env.CLOUDINARY_API_SECRET || "").trim();
  if (!cloudName || !apiKey || !apiSecret) {
    const error = new Error("Cloudinary is not configured. Add CLOUDINARY_CLOUD_NAME, CLOUDINARY_API_KEY, and CLOUDINARY_API_SECRET to .env.");
    error.code = "CLOUDINARY_NOT_CONFIGURED";
    throw error;
  }
  cloudinary.config({ cloud_name: cloudName, api_key: apiKey, api_secret: apiSecret, secure: true });
}

function uploadPortrait(buffer) {
  configureCloudinary();
  const publicId = `${portraitFolder}/${randomUUID()}`;
  return new Promise((resolve, reject) => {
    const stream = cloudinary.uploader.upload_stream({
      resource_type: "image",
      public_id: publicId,
      overwrite: false,
      transformation: [{ width: 1200, height: 1200, crop: "limit", quality: "auto", fetch_format: "auto" }]
    }, (error, result) => {
      if (error) {
        reject(error);
        return;
      }
      if (!result?.secure_url || !result.public_id) {
        reject(new Error("Cloudinary returned an incomplete portrait upload result."));
        return;
      }
      resolve({ secureUrl: result.secure_url, publicId: result.public_id });
    });
    stream.end(buffer);
  });
}

function deletePortrait(publicId) {
  if (typeof publicId !== "string" || !publicIdPattern.test(publicId)) {
    const error = new Error("That portrait cannot be removed.");
    error.code = "INVALID_PUBLIC_ID";
    throw error;
  }
  configureCloudinary();
  return cloudinary.uploader.destroy(publicId, { resource_type: "image", invalidate: true });
}

function isPortraitPublicId(publicId) {
  return typeof publicId === "string" && publicIdPattern.test(publicId);
}

module.exports = { deletePortrait, isPortraitPublicId, uploadPortrait };
