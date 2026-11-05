const express = require("express");
const router = express.Router();
const { getQueryHistory } = require("../controllers/historyController");
const { optionalAuth } = require("../middlewares/authMiddleware");

// GET /api/history/query_history
router.get("/query_history", optionalAuth, getQueryHistory);

module.exports = router;

