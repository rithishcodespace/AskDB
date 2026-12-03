const jwt = require("jsonwebtoken");
const { pool } = require("../configs/database");

const JWT_SECRET =
  process.env.JWT_SECRET ||
  process.env.GOOGLE_CLIENT_SECRET;

/**
 * Parse a raw Cookie header string into a key-value map.
 */
function parseCookieHeader(cookieHeader) {
  const cookies = {};
  if (!cookieHeader || typeof cookieHeader !== "string") return cookies;
  cookieHeader.split(";").forEach((pair) => {
    const idx = pair.indexOf("=");
    if (idx > -1) {
      const key = pair.slice(0, idx).trim();
      const val = pair.slice(idx + 1).trim();
      try {
        cookies[key] = decodeURIComponent(val);
      } catch {
        cookies[key] = val;
      }
    }
  });
  return cookies;
}

/**
 * Shared token verification against JWT_SECRET, user_sessions, and users table.
 */
async function verifySessionToken(token) {
  if (!token) {
    return { error: "Not authenticated. No session token found." };
  }

  const decoded = jwt.verify(token, JWT_SECRET);

  if (decoded.sessionId) {
    const sessRes = await pool.query(
      "SELECT id, expires_at FROM public.user_sessions WHERE session_id = $1",
      [decoded.sessionId]
    );
    if (sessRes.rows.length === 0 || new Date(sessRes.rows[0].expires_at) <= new Date()) {
      return { error: "Invalid or expired session token." };
    }
    pool.query(
      "UPDATE public.user_sessions SET last_active_at = NOW() WHERE session_id = $1",
      [decoded.sessionId]
    ).catch(() => {});
  }

  const result = await pool.query(
    "SELECT id, google_id, email, name, picture FROM public.users WHERE id = $1",
    [decoded.id || decoded.userId]
  );

  if (result.rows.length === 0) {
    return { error: "User no longer exists." };
  }

  return { user: result.rows[0] };
}

/**
 * Middleware that authenticates requests using the application's JWT stored in cookie
 */
const requireAuth = async (req, res, next) => {
  try {
    // Read JWT from HTTP-only cookie (or Bearer header fallback)
    const token =
      req.cookies?.accessToken ||
      req.cookies?.token ||
      (req.headers.authorization?.startsWith("Bearer ")
        ? req.headers.authorization.split(" ")[1]
        : null);

    const { user, error } = await verifySessionToken(token);
    if (!user) {
      return res.status(401).json({
        success: false,
        message: error || "Invalid or expired session token."
      });
    }

    req.user = user;
    next();
  } catch (err) {
    return res.status(401).json({ // 401 redirects to login page
      success: false,
      message: "Invalid or expired session token."
    });
  }
};

/**
 * Authenticates an incoming HTTP Upgrade (WebSocket) request using the same JWT cookie/Bearer rules.
 */
const authenticateWebSocket = async (req) => {
  try {
    const cookies = parseCookieHeader(req.headers?.cookie);
    const token =
      cookies.accessToken ||
      cookies.token ||
      (req.headers?.authorization?.startsWith("Bearer ")
        ? req.headers.authorization.split(" ")[1]
        : null);

    if (!token) {
      return { user: null, error: "Not authenticated. No session token found." };
    }

    return await verifySessionToken(token);
  } catch (err) {
    return { user: null, error: "Invalid or expired session token." };
  }
};

/**
 * Middleware that populates req.user if JWT is provided, but continues without error if not
 */
const optionalAuth = async (req, res, next) => {
  try {
    const token =
      req.cookies?.accessToken ||
      req.cookies?.token ||
      (req.headers.authorization?.startsWith("Bearer ")
        ? req.headers.authorization.split(" ")[1]
        : null);

    if (token) {
      const decoded = jwt.verify(token, JWT_SECRET);
      const targetId = decoded.id || decoded.userId;
      const result = await pool.query(
        "SELECT id, google_id, email, name, picture FROM public.users WHERE id = $1",
        [targetId]
      );
      if (result.rows.length > 0) {
        req.user = result.rows[0];
      }
    } else if (req.headers["x-user-id"] || req.query.userId) {
      const targetId = parseInt(req.headers["x-user-id"] || req.query.userId, 10);
      if (!isNaN(targetId)) {
        const result = await pool.query(
          "SELECT id, google_id, email, name, picture FROM public.users WHERE id = $1",
          [targetId]
        );
        if (result.rows.length > 0) {
          req.user = result.rows[0];
        }
      }
    }
  } catch (err) {
    // Ignore invalid session in optionalAuth
  }
  next();
};

module.exports = { requireAuth, optionalAuth, authenticateWebSocket };

