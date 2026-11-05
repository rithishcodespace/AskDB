const express = require("express");
const router = express.Router();
const { initiateGoogleRedirect, handleGoogleCallback, getCurrentUser, logout, loginWithCredentials, registerWithCredentials } = require("../controllers/authController");
const { requireAuth } = require("../middlewares/authMiddleware");

// Standard Google OAuth 2.0 Authorization Code flow
router.get("/google", initiateGoogleRedirect);
router.get("/google/callback", handleGoogleCallback);

// Email / Password / Name Authentication (with JWT)
router.post("/login", loginWithCredentials);
router.post("/signup", registerWithCredentials);

// Subsequent backend requests using JWT cookie session
router.get("/me", requireAuth, getCurrentUser);
router.post("/logout", logout);

module.exports = router;
