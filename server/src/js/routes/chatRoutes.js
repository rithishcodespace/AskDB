const express = require("express");
const router = express.Router();
const { queryChat } = require("../controllers/chatController");
const { chatQueryLimiter } = require("../middlewares/rateLimitMiddleware");

// Supports POST / (when mounted at /query or /api/query) and POST /query
router.post("/", chatQueryLimiter, queryChat);
router.post("/query", chatQueryLimiter, queryChat);

module.exports = router;
