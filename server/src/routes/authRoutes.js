const express = require("express");
const router = express.Router();
const { 
  googleLogin, 
  initiateGoogleRedirect, 
  handleGoogleCallback 
} = require("../controllers/authController");

// Direct token verification route (for frontend GIS / access token)
router.post("/google", googleLogin);

// Standard Google OAuth 2.0 redirect flow
router.get("/google", initiateGoogleRedirect);
router.get("/google/callback", handleGoogleCallback);

module.exports = router;
