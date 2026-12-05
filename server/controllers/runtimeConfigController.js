function runtimeConfigController(request, response) {
  const runtimeConfig = {
    managementEmail: process.env.MANAGEMENT_EMAIL || "management@example.com",
    cryptoWalletAddress: process.env.CRYPTO_WALLET_ADDRESS || "Configure a verified wallet before use"
  };
  response
    .status(200)
    .type("application/javascript")
    .set("Cache-Control", "no-store")
    .send(`window.NorthbridgeRuntimeConfig = Object.freeze(${JSON.stringify(runtimeConfig)});`);
}

module.exports = runtimeConfigController;
