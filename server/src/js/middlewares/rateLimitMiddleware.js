const { rateLimit } = require("express-rate-limit");

function envInt(name, fallback) {
  const parsed = parseInt(process.env[name], 10);
  return Number.isFinite(parsed) && parsed > 0 ? parsed : fallback;
}

function buildRateLimitHandler(message) {
  return (req, res, _next, options) => {
    const retryAfterSec = Math.ceil((options.windowMs || 60000) / 1000);
    res.setHeader("Retry-After", String(retryAfterSec));
    return res.status(429).json({
      success: false,
      code: "RATE_LIMIT_EXCEEDED",
      message,
      retryAfterSeconds: retryAfterSec,
    });
  };
}

/**
 * Protects /api/auth/* endpoints (login, signup, Google OAuth) against brute force / abuse.
 * Skips /me and /logout so normal session validation and sign-out remain unaffected.
 */
function createAuthLimiter(overrides = {}) {
  return rateLimit({
    windowMs: overrides.windowMs ?? envInt("RATE_LIMIT_AUTH_WINDOW_MS", 15 * 60 * 1000),
    max: overrides.max ?? envInt("RATE_LIMIT_AUTH_MAX", 30),
    standardHeaders: true,
    legacyHeaders: false,
    skip: (req) => req.path === "/me" || req.path === "/logout",
    handler: buildRateLimitHandler(
      "Too many authentication requests. Please wait a few minutes and try again."
    ),
    ...overrides,
  });
}

/**
 * Protects /api/chat/query (Groq LLM + Cohere RAG/Rerank quotas).
 */
function createChatQueryLimiter(overrides = {}) {
  return rateLimit({
    windowMs: overrides.windowMs ?? envInt("RATE_LIMIT_CHAT_WINDOW_MS", 60 * 1000),
    max: overrides.max ?? envInt("RATE_LIMIT_CHAT_MAX", 25),
    standardHeaders: true,
    legacyHeaders: false,
    handler: buildRateLimitHandler(
      "Too many AI query requests. Please slow down and try again in a moment."
    ),
    ...overrides,
  });
}

/**
 * Protects /api/voice/* HTTP endpoints (Deepgram Nova-3 quota).
 */
function createVoiceLimiter(overrides = {}) {
  return rateLimit({
    windowMs: overrides.windowMs ?? envInt("RATE_LIMIT_VOICE_WINDOW_MS", 60 * 1000),
    max: overrides.max ?? envInt("RATE_LIMIT_VOICE_MAX", 20),
    standardHeaders: true,
    legacyHeaders: false,
    handler: buildRateLimitHandler(
      "Too many voice transcription requests. Please wait a moment and try again."
    ),
    ...overrides,
  });
}

/**
 * Lightweight sliding-window limiter for /api/voice/stream WebSocket upgrades
 * so Deepgram WebSocket connections are also quota-protected.
 */
function createWsUpgradeLimiter({
  windowMs = envInt("RATE_LIMIT_VOICE_WINDOW_MS", 60 * 1000),
  max = envInt("RATE_LIMIT_VOICE_MAX", 20),
} = {}) {
  const hits = new Map();

  return function allowUpgrade(req) {
    const now = Date.now();
    const key =
      req.headers["x-forwarded-for"]?.split(",")[0]?.trim() ||
      req.socket?.remoteAddress ||
      "unknown";

    const entry = hits.get(key);
    if (!entry || now > entry.resetAt) {
      hits.set(key, { count: 1, resetAt: now + windowMs });
      return true;
    }

    if (entry.count >= max) {
      return false;
    }

    entry.count += 1;
    return true;
  };
}

const authLimiter = createAuthLimiter();
const chatQueryLimiter = createChatQueryLimiter();
const voiceLimiter = createVoiceLimiter();

module.exports = {
  authLimiter,
  chatQueryLimiter,
  voiceLimiter,
  createAuthLimiter,
  createChatQueryLimiter,
  createVoiceLimiter,
  createWsUpgradeLimiter,
};

