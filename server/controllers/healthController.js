const { connectToDatabase } = require("../services/mongoDatabase");

async function pingDatabase() {
  const database = await connectToDatabase();
  await database.command({ ping: 1 });
}

function createHealthController(ping = pingDatabase) {
  return async (_request, response) => {
    try {
      await ping();
      response.status(200).json({ status: "ok" });
    } catch (error) {
      console.error("Readiness check failed:", error.code || error.name || "DatabaseError");
      response.status(503).json({ status: "unavailable" });
    }
  };
}

const healthCheck = createHealthController();

module.exports = { createHealthController, healthCheck };
