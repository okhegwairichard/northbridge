const http = require("node:http");
const fs = require("node:fs");
const path = require("node:path");

const root = __dirname;
const publicRoot = path.join(root, "public");
const adminRoot = path.join(root, "admin");
const envPath = path.join(root, ".env");
if (fs.existsSync(envPath)) {
  const envLines = fs.readFileSync(envPath, "utf8").split(/\r?\n/);
  for (const line of envLines) {
    const match = line.match(/^\s*([A-Za-z_][A-Za-z0-9_]*)\s*=\s*(.*?)\s*$/);
    if (!match || match[1].startsWith("#") || process.env[match[1]] !== undefined) continue;
    const value = match[2].replace(/^(['"])(.*)\1$/, "$2");
    process.env[match[1]] = value;
  }
}
const port = Number(process.env.PORT) || 3000;
const mimeTypes = {
  ".html": "text/html; charset=utf-8",
  ".css": "text/css; charset=utf-8",
  ".js": "text/javascript; charset=utf-8",
  ".json": "application/json; charset=utf-8",
  ".svg": "image/svg+xml"
};

const server = http.createServer((request, response) => {
  const pathname = new URL(request.url, `http://${request.headers.host || "localhost"}`).pathname;
  const decodedPath = decodeURIComponent(pathname);
  if (decodedPath.split("/").some((segment) => segment.startsWith("."))) {
    response.writeHead(404, { "Content-Type": "text/plain; charset=utf-8" });
    response.end("Not found");
    return;
  }
  if (decodedPath === "/runtime-config.js") {
    const runtimeConfig = {
      managementEmail: process.env.MANAGEMENT_EMAIL || "management@example.com",
      cryptoWalletAddress: process.env.CRYPTO_WALLET_ADDRESS || "Configure a verified wallet before use"
    };
    response.writeHead(200, {
      "Content-Type": mimeTypes[".js"],
      "Cache-Control": "no-store",
      "X-Content-Type-Options": "nosniff"
    });
    response.end(`window.NorthbridgeRuntimeConfig = Object.freeze(${JSON.stringify(runtimeConfig)});`);
    return;
  }
  const isAdminRoute = decodedPath === "/admin" || decodedPath === "/admin/" || decodedPath.startsWith("/admin/");
  const baseDirectory = isAdminRoute ? adminRoot : publicRoot;
  const requestedPath = decodedPath === "/" || decodedPath === "/admin" || decodedPath === "/admin/"
    ? "/index.html"
    : isAdminRoute
      ? decodedPath.slice("/admin".length)
      : decodedPath;
  const filePath = path.resolve(baseDirectory, `.${requestedPath}`);

  if (!filePath.startsWith(baseDirectory + path.sep) && filePath !== path.join(baseDirectory, "index.html")) {
    response.writeHead(403);
    response.end("Forbidden");
    return;
  }

  fs.readFile(filePath, (error, contents) => {
    if (error) {
      if (error.code === "ENOENT") {
        response.writeHead(404, { "Content-Type": "text/plain; charset=utf-8" });
        response.end("Not found");
        return;
      }
      response.writeHead(500, { "Content-Type": "text/plain; charset=utf-8" });
      response.end("Unable to read the requested file.");
      console.error(`Unable to serve ${filePath}:`, error);
      return;
    }
    response.writeHead(200, {
      "Content-Type": mimeTypes[path.extname(filePath)] || "application/octet-stream",
      "X-Content-Type-Options": "nosniff"
    });
    response.end(contents);
  });
});

server.listen(port, () => {
  console.log(`Northbridge is available at http://localhost:${port}`);
});
