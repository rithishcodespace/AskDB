const express = require("express");
const router = express.Router();
const { queryChat } = require("../controllers/chatController");

// Supports POST / (when mounted at /query or /api/query) and POST /query
router.post("/", queryChat);
router.post("/query", queryChat);

module.exports = router;
