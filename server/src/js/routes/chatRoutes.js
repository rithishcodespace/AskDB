const express = require("express");
const router = express.Router();
const { queryChat } = require("../controllers/chatController");

// POST /api/chat/query
router.post("/query", queryChat);

module.exports = router;

