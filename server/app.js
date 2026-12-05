const express = require("express");
const adminRoutes = require("./routes/adminRoutes");
const publicRoutes = require("./routes/publicRoutes");

const app = express();

app.disable("x-powered-by");
app.use((request, response, next) => {
  response.set("X-Content-Type-Options", "nosniff");
  next();
});
app.use("/admin", adminRoutes);
app.use("/", publicRoutes);
app.use((request, response) => {
  response.status(404).type("text/plain").send("Not found");
});
app.use((error, request, response, next) => {
  console.error("Request failed:", error);
  if (response.headersSent) {
    next(error);
    return;
  }
  response.status(500).type("text/plain").send("Internal server error");
});

module.exports = app;
