require("./server/config/loadEnv")();

const app = require("./server/app");
const port = Number(process.env.PORT) || 3000;

app.listen(port, () => {
  console.log(`Northbridge is available at http://localhost:${port}`);
});
