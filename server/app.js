const express = require("express");
const adminRoutes = require("./routes/adminRoutes");
const apiRoutes = require("./routes/apiRoutes");
const catalogRoutes = require("./routes/catalogRoutes");
const imageRoutes = require("./routes/imageRoutes");
const { adminApiLimit } = require("./middleware/rateLimit");
const publicRoutes = require("./routes/publicRoutes");
const { healthCheck } = require("./controllers/healthController");

const app = express();
const trustProxyHops = Number(process.env.TRUST_PROXY || 0);

if (!Number.isInteger(trustProxyHops) || trustProxyHops < 0) {
  throw new Error("TRUST_PROXY must be a non-negative integer hop count.");
}

app.disable("x-powered-by");
app.set("trust proxy", trustProxyHops);
app.use((request, response, next) => {
  response.set("X-Content-Type-Options", "nosniff");
  next();
});
app.get("/healthz", healthCheck);
app.use(express.json({ limit: "20kb" }));
app.use("/api/admin", (request, response, next) => {
  response.set("Cache-Control", "no-store");
  next();
});
app.use("/api/admin", adminApiLimit);
app.use("/api", apiRoutes);
app.use("/api", catalogRoutes);
app.use("/api", imageRoutes);
app.use("/admin", adminRoutes);
app.use("/", publicRoutes);
app.use((request, response) => {
  response.status(404).type("text/plain").send("Not found");
});
app.use((error, request, response, next) => {
  console.error("Request failed:", error.code || error.name || "ApplicationError");
  console.log("Request failed:", error);
  if (response.headersSent) {
    next(error);
    return;
  }
  if (error.code === "MONGODB_NOT_CONFIGURED"
    || ["MongoServerSelectionError", "MongoNetworkError", "MongoParseError"].includes(error.name)) {
    response.status(503).json({ error: "MongoDB is unavailable. Check MONGODB_URI and make sure the database server is running." });
    return;
  }
  response.status(500).type("text/plain").send("Internal server error");
});

module.exports = app;
