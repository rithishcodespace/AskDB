const express = require("express");
const router = express.Router();
const { fetchSchema } = require("../controllers/schemaController");
const { runDailySchemaExtraction } = require("../services/schemaCron.service");
const { optionalAuth } = require("../middlewares/authMiddleware");

// Route: /api/schema/fetch_schema (supports both POST and GET)
router.post("/fetch_schema", optionalAuth, fetchSchema);
router.get("/fetch_schema", optionalAuth, fetchSchema);

// On-demand trigger for daily 12:00 cron schema extraction
router.post("/cron_trigger", async (req, res) => {
  try {
    const result = await runDailySchemaExtraction();
    res.status(200).json(result);
  } catch (err) {
    res.status(500).json({ success: false, error: err.message });
  }
});

// Additional friendly routes: GET /api/schema and GET /api/schema/:connectionId
router.get("/", optionalAuth, fetchSchema);
router.get("/:connectionId", optionalAuth, fetchSchema);

module.exports = router;

