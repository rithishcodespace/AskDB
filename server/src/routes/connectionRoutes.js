const express = require("express");
const router = express.Router();
const { createConnection, getMyConnections} = require("../controllers/connectionController");
const { optionalAuth } = require("../middlewares/authMiddleware");

// GET /api/connections/my_connections
router.get("/my_connections", optionalAuth, getMyConnections);

// POST /api/connections
router.post("/create", optionalAuth, createConnection);

module.exports = router;
