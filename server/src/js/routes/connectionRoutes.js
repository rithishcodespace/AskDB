const express = require("express");
const router = express.Router();
const { 
  createConnection, 
  getMyConnections, 
  connectConnection, 
  reindexConnection,
  deleteConnection 
} = require("../controllers/connectionController");
const { optionalAuth } = require("../middlewares/authMiddleware");

// GET /api/connections/my_connections
router.get("/my_connections", optionalAuth, getMyConnections);

// POST /api/connections (and /api/connections/create)
router.post("/", optionalAuth, createConnection);
router.post("/create", optionalAuth, createConnection);

// POST /api/connections/:id/connect (and /api/connections/connect)
router.post("/:id/connect", optionalAuth, connectConnection);
router.post("/connect", optionalAuth, connectConnection);

// POST /api/connections/:id/reindex (and /api/connections/reindex)
router.post("/:id/reindex", optionalAuth, reindexConnection);
router.post("/reindex", optionalAuth, reindexConnection);

// DELETE /api/connections/:id
router.delete("/:id", optionalAuth, deleteConnection);

module.exports = router;