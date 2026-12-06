function runtimeConfigController(request, response) {
  const runtimeConfig = {
    managementEmail: process.env.MANAGEMENT_EMAIL || process.env.SMTP_USER || "managenorthbridge@gmail.com"
  };
  response
    .status(200)
    .type("application/javascript")
    .set("Cache-Control", "no-store")
    .send(`window.NorthbridgeRuntimeConfig = Object.freeze(${JSON.stringify(runtimeConfig)});`);
}

module.exports = runtimeConfigController;
