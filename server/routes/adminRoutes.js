const express = require("express");
const path = require("node:path");

const router = express.Router();
const adminDirectory = path.resolve(__dirname, "../../public/admin");

router.get("/", (request, response, next) => {
  response.sendFile(path.join(adminDirectory, "index.html"), (error) => {
    if (error) next(error);
  });
});
router.use(express.static(adminDirectory, { dotfiles: "deny", index: false }));

module.exports = router;
