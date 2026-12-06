require("./server/config/loadEnv")();

const app = require("./server/app");
const { initializeDatabase } = require("./server/services/mongoDatabase");
const port = Number(process.env.PORT) || 3000;

initializeDatabase().catch((error) => {
  console.error("MongoDB is not ready yet; database-backed features will retry on their next request.", error.code || error.name || "DatabaseError");
});

app.listen(port, () => {
  console.log(`Northbridge is available at http://localhost:${port}`);
});
