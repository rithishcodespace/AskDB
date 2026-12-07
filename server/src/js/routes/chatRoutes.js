const express = require("express");
const router = express.Router();
const { queryChat, cancelChatQuery } = require("../controllers/chatController");
const { chatQueryLimiter } = require("../middlewares/rateLimitMiddleware");

// Supports POST / (when mounted at /query or /api/query) and POST /query
router.post("/", chatQueryLimiter, queryChat);
router.post("/query", chatQueryLimiter, queryChat);
router.post("/cancel", cancelChatQuery);

module.exports = router;
