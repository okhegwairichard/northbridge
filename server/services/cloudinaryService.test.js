const assert = require("node:assert/strict");
const test = require("node:test");
const cloudinary = require("cloudinary").v2;
const service = require("./cloudinaryService");

test("Cloudinary portrait configuration, upload metadata, identifier validation, and cleanup", async (context) => {
  const originalConfig = { ...cloudinary.config() };
  const originalUpload = cloudinary.uploader.upload_stream;
  const originalDestroy = cloudinary.uploader.destroy;
  const originalEnvironment = {
    cloudName: process.env.CLOUDINARY_CLOUD_NAME,
    apiKey: process.env.CLOUDINARY_API_KEY,
    apiSecret: process.env.CLOUDINARY_API_SECRET
  };
  const validPublicId = "northbridge/artist-portraits/123e4567-e89b-12d3-a456-426614174000";

  context.after(() => {
    cloudinary.uploader.upload_stream = originalUpload;
    cloudinary.uploader.destroy = originalDestroy;
    cloudinary.config(originalConfig);
    if (originalEnvironment.cloudName === undefined) delete process.env.CLOUDINARY_CLOUD_NAME;
    else process.env.CLOUDINARY_CLOUD_NAME = originalEnvironment.cloudName;
    if (originalEnvironment.apiKey === undefined) delete process.env.CLOUDINARY_API_KEY;
    else process.env.CLOUDINARY_API_KEY = originalEnvironment.apiKey;
    if (originalEnvironment.apiSecret === undefined) delete process.env.CLOUDINARY_API_SECRET;
    else process.env.CLOUDINARY_API_SECRET = originalEnvironment.apiSecret;
  });

  delete process.env.CLOUDINARY_CLOUD_NAME;
  delete process.env.CLOUDINARY_API_KEY;
  delete process.env.CLOUDINARY_API_SECRET;
  assert.throws(() => service.deletePortrait(validPublicId), { code: "CLOUDINARY_NOT_CONFIGURED" });

  process.env.CLOUDINARY_CLOUD_NAME = "test-cloud";
  process.env.CLOUDINARY_API_KEY = "test-key";
  process.env.CLOUDINARY_API_SECRET = "test-secret";
  cloudinary.uploader.upload_stream = (options, callback) => ({
    end: (buffer) => {
      assert.deepEqual(buffer, Buffer.from("portrait"));
      assert.equal(options.resource_type, "image");
      assert.equal(options.overwrite, false);
      assert.match(options.public_id, /^northbridge\/artist-portraits\/[a-f0-9-]{36}$/);
      callback(null, { secure_url: "https://res.cloudinary.com/test/image/upload/portrait.jpg", public_id: options.public_id });
    }
  });
  const uploaded = await service.uploadPortrait(Buffer.from("portrait"));
  assert.equal(uploaded.secureUrl, "https://res.cloudinary.com/test/image/upload/portrait.jpg");
  assert.match(uploaded.publicId, /^northbridge\/artist-portraits\/[a-f0-9-]{36}$/);
  assert.equal(service.isPortraitPublicId(validPublicId), true);
  assert.equal(service.isPortraitPublicId("../other-folder/image"), false);

  cloudinary.uploader.destroy = async (publicId, options) => {
    assert.equal(publicId, validPublicId);
    assert.equal(options.resource_type, "image");
    assert.equal(options.invalidate, true);
    return { result: "ok" };
  };
  assert.deepEqual(await service.deletePortrait(validPublicId), { result: "ok" });
});
