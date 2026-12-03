const express = require("express");
const router = express.Router();
const { 
  initiateGoogleRedirect, 
  handleGoogleCallback, 
  getCurrentUser, 
  logout, 
  loginWithCredentials, 
  registerWithCredentials,
  cleanupSessionsEndpoint,
} = require("../controllers/authController");
const { requireAuth } = require("../middlewares/authMiddleware");
const { authLimiter } = require("../middlewares/rateLimitMiddleware");

router.use(authLimiter);

// Standard Google OAuth 2.0 Authorization Code flow
router.get("/google", initiateGoogleRedirect);
router.get("/google/callback", handleGoogleCallback);

// Email / Password / Name Authentication (with JWT)
router.post("/login", loginWithCredentials);
router.post("/signup", registerWithCredentials);

// Subsequent backend requests using JWT cookie session
router.get("/me", requireAuth, getCurrentUser);
router.post("/logout", logout);

// Background session cleanup endpoint (can also be invoked on-demand)
router.post("/cleanup-sessions", cleanupSessionsEndpoint);

module.exports = router;
