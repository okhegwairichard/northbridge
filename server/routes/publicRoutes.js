const express = require("express");
const path = require("node:path");
const runtimeConfigController = require("../controllers/runtimeConfigController");

const router = express.Router();
const publicDirectory = path.resolve(__dirname, "../../public");

router.get("/runtime-config.js", runtimeConfigController);
router.get("/", (request, response, next) => {
  response.sendFile(path.join(publicDirectory, "index.html"), (error) => {
    if (error) next(error);
  });
});
router.use(express.static(publicDirectory, { dotfiles: "deny", index: false }));

module.exports = router;
