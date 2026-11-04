const express = require("express");
const router = express.Router();
const { fetchSchema } = require("../controllers/schemaController");
const { optionalAuth } = require("../middlewares/authMiddleware");

// Route: /api/schema/fetch_schema
router.get("/fetch_schema", optionalAuth, fetchSchema);

module.exports = router;

