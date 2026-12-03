const crypto = require("crypto");
const { OAuth2Client } = require("google-auth-library");
const jwt = require("jsonwebtoken");
const { pool } = require("../configs/database");

const googleClientId = process.env.GOOGLE_CLIENT_ID;
const googleClientSecret = process.env.GOOGLE_CLIENT_SECRET;
const JWT_SECRET =
  process.env.JWT_SECRET ||
  process.env.GOOGLE_CLIENT_SECRET;

const getRedirectUri = (req) => {
  if (process.env.GOOGLE_REDIRECT_URI) {
    return process.env.GOOGLE_REDIRECT_URI;
  }
  const protocol = req.headers["x-forwarded-proto"] || req.protocol;
  const host = req.get("host");
  return `${protocol}://${host}/api/auth/google/callback`;
};

const createGoogleClient = (redirectUri) => {
  return new OAuth2Client(googleClientId, googleClientSecret, redirectUri);
};

const getCookieOptions = (req, maxAgeMs) => {
  const isHttps =
    process.env.NODE_ENV === "production" ||
    req?.secure ||
    req?.headers?.["x-forwarded-proto"] === "https";

  return {
    httpOnly: true,
    secure: Boolean(isHttps),
    sameSite: isHttps ? "none" : "lax",
    path: "/",
    ...(maxAgeMs !== undefined ? { maxAge: maxAgeMs } : {}),
  };
};

/**
 * Initiates Google OAuth 2.0 Authorization Code redirect
 */
const initiateGoogleRedirect = (req, res) => {
  try {
    const rawOrigin =
      req.query.origin ||
      (req.headers.referer ? new URL(req.headers.referer).origin : "http://localhost:5173");
    const clientOrigin =
      rawOrigin.startsWith("http://") || rawOrigin.startsWith("https://")
        ? rawOrigin
        : "http://localhost:5173";

    const redirectUri = getRedirectUri(req);
    const client = createGoogleClient(redirectUri);

    // Generate random CSRF token for state validation
    const stateToken = crypto.randomBytes(24).toString("hex");
    const statePayload = Buffer.from(
      JSON.stringify({ csrf: stateToken, origin: clientOrigin })
    ).toString("base64url");

    // Store CSRF state token in HTTP-only cookie
    res.cookie("oauth_state", stateToken, {
      httpOnly: true,
      secure: process.env.NODE_ENV === "production",
      sameSite: "lax",
      maxAge: 10 * 60 * 1000 // 10 minutes
    });

    const url = client.generateAuthUrl({
      access_type: "online",
      scope: ["openid", "email", "profile"],
      prompt: "select_account",
      state: statePayload
    });

    res.redirect(url);
  } catch (error) {
    console.error("Error initiating Google redirect:", error);
    res.status(500).json({
      success: false,
      message: "Failed to initiate Google authentication"
    });
  }
};

/**
 * Handles Google OAuth 2.0 callback:
 * - Validates OAuth state
 * - Exchanges authorization code for Google tokens
 * - Verifies Google ID token
 * - Finds or creates user in PostgreSQL
 * - Signs application JWT and stores it in an HTTP-only cookie
 * - Redirects / posts message back to the frontend
 */
const handleGoogleCallback = async (req, res) => {
  const { code, state, error } = req.query;
  const cookieState = req.cookies?.oauth_state;
  res.clearCookie("oauth_state");

  let clientOrigin = process.env.CLIENT_URL || "http://localhost:5173";

  // Validate state
  let parsedState = null;
  if (state) {
    try {
      parsedState = JSON.parse(Buffer.from(state, "base64url").toString("utf8"));
      if (parsedState.origin) {
        clientOrigin = parsedState.origin;
      }
    } catch (e) {
      console.warn("Failed to parse state payload:", e.message);
    }
  }

  // Reject if state is missing, unparseable, or if CSRF cookie mismatch occurs
  if (!parsedState || (cookieState && parsedState.csrf !== cookieState)) {
    console.error("OAuth state CSRF validation failed");
    return res.redirect(
      `${clientOrigin}/#login?error=${encodeURIComponent("OAuth state validation failed.")}`
    );
  }

  if (error || !code) {
    console.error("Google OAuth callback error:", error);
    return res.redirect(
      `${clientOrigin}/#login?error=${encodeURIComponent(
        error || "Google authentication was cancelled."
      )}`
    );
  }

  try {
    const redirectUri = getRedirectUri(req);
    const client = createGoogleClient(redirectUri);

    // 1. Exchange authorization code for tokens
    const { tokens } = await client.getToken(code);

    if (!tokens.id_token) {
      throw new Error("No ID token returned by Google.");
    }

    // 2. Verify Google ID token
    const ticket = await client.verifyIdToken({
      idToken: tokens.id_token,
      audience: googleClientId
    });

    const payload = ticket.getPayload();
    if (!payload || !payload.email) {
      throw new Error("Failed to verify user from Google ID token.");
    }

    const googleId = payload.sub;
    const email = payload.email;
    const name = payload.name || payload.email.split("@")[0];
    const picture = payload.picture || null;

    // 3. Upsert user in PostgreSQL
    const upsertQuery = `
      INSERT INTO public.users (google_id, email, name, picture, updated_at)
      VALUES ($1, $2, $3, $4, NOW())
      ON CONFLICT (email)
      DO UPDATE SET
        google_id = COALESCE(EXCLUDED.google_id, public.users.google_id),
        name = COALESCE(EXCLUDED.name, public.users.name),
        picture = COALESCE(EXCLUDED.picture, public.users.picture),
        updated_at = NOW()
      RETURNING id, google_id, email, name, picture;
    `;

    const result = await pool.query(upsertQuery, [googleId, email, name, picture]);
    const user = result.rows[0];

    // 4. Generate application JWT access token and register session
    const sessionId = crypto.randomUUID();
    const expiresInSeconds = 7 * 24 * 60 * 60; // 7 days
    const expiresAt = new Date(Date.now() + expiresInSeconds * 1000);

    const accessToken = jwt.sign(
      {
        id: user.id,
        sessionId,
        email: user.email,
        googleId: user.google_id
      },
      JWT_SECRET,
      { expiresIn: expiresInSeconds }
    );

    try {
      await pool.query(
        `INSERT INTO public.user_sessions (session_id, user_id, expires_at, created_at, last_active_at)
         VALUES ($1, $2, $3, NOW(), NOW())
         ON CONFLICT (session_id) DO UPDATE SET expires_at = EXCLUDED.expires_at, last_active_at = NOW()`,
        [sessionId, user.id, expiresAt]
      );
    } catch (sessErr) {
      console.warn("[authController] Failed to record OAuth session:", sessErr.message);
    }

    // 5. Store JWT access token in HTTP-only cookie
    res.cookie("accessToken", accessToken, getCookieOptions(req, expiresInSeconds * 1000));

    // Sanitized user profile for client
    const safeUser = {
      id: user.id,
      googleId: user.google_id,
      email: user.email,
      name: user.name,
      picture: user.picture
    };

    // Return HTML communicating with popup opener or redirecting
    res.send(`
      <!DOCTYPE html>
      <html>
        <head><title>Google Authentication</title></head>
        <body style="font-family:sans-serif;text-align:center;padding:40px;">
          <p>Authenticating with AskDB...</p>
          <script>
            const user = ${JSON.stringify(safeUser)};
            const token = ${JSON.stringify(accessToken)};
            try {
              if (window.opener) {
                window.opener.postMessage({ type: 'GOOGLE_AUTH_SUCCESS', user, token }, '*');
                window.close();
              } else {
                window.location.href = '${clientOrigin}/#workspace?google_user=' + encodeURIComponent(JSON.stringify(user)) + '&google_token=' + encodeURIComponent(token);
              }
            } catch (e) {
              window.location.href = '${clientOrigin}/#workspace?google_user=' + encodeURIComponent(JSON.stringify(user)) + '&google_token=' + encodeURIComponent(token);
            }
          </script>
        </body>
      </html>
    `);
  } catch (err) {
    console.error("Failed to complete Google OAuth exchange:", err);
    res.redirect(
      `${clientOrigin}/#login?error=${encodeURIComponent(
        err.message || "Google authentication failed"
      )}`
    );
  }
};

/**
 * Controller to fetch currently authenticated user profile from JWT cookie
 */
const getCurrentUser = async (req, res) => {
  return res.status(200).json({
    success: true,
    user: req.user
  });
};

/**
 * Controller to log out by clearing the access token cookie and removing session
 */
const logout = async (req, res) => {
  try {
    const token =
      req.cookies?.accessToken ||
      req.cookies?.token ||
      (req.headers.authorization?.startsWith("Bearer ")
        ? req.headers.authorization.split(" ")[1]
        : null);

    if (token) {
      try {
        const decoded = jwt.decode(token);
        if (decoded?.sessionId) {
          await pool.query("DELETE FROM public.user_sessions WHERE session_id = $1", [
            decoded.sessionId,
          ]);
        }
      } catch (e) {}
    }
  } catch (err) {
    console.warn("[authController] Logout session cleanup error:", err.message);
  }

  const clearOpts = getCookieOptions(req);
  res.clearCookie("accessToken", clearOpts);
  res.clearCookie("token", clearOpts);
  return res.status(200).json({
    success: true,
    message: "Logged out successfully"
  });
};

/**
 * Hashes password using Node.js built-in crypto.scrypt
 */
const hashPassword = (password) => {
  const salt = crypto.randomBytes(16).toString("hex");
  const hash = crypto.scryptSync(password, salt, 64).toString("hex");
  return `${salt}:${hash}`;
};

/**
 * Verifies password against stored scrypt hash
 */
const verifyPassword = (password, storedHash) => {
  if (!storedHash) return false;
  if (!storedHash.includes(":")) {
    return password === storedHash;
  }
  const [salt, key] = storedHash.split(":");
  const keyBuffer = Buffer.from(key, "hex");
  const derivedKey = crypto.scryptSync(password, salt, 64);
  return crypto.timingSafeEqual(keyBuffer, derivedKey);
};

/**
 * Signs JWT token, records user session, and sets HTTP-only cookie
 */
const sendAuthTokenResponse = async (req, res, user, statusCode = 200) => {
  const sessionId = crypto.randomUUID();
  const expiresInSeconds = 7 * 24 * 60 * 60; // 7 days
  const expiresAt = new Date(Date.now() + expiresInSeconds * 1000);

  const accessToken = jwt.sign(
    {
      id: user.id,
      sessionId,
      email: user.email,
      googleId: user.google_id
    },
    JWT_SECRET,
    { expiresIn: expiresInSeconds }
  );

  try {
    await pool.query(
      `INSERT INTO public.user_sessions (session_id, user_id, expires_at, created_at, last_active_at)
       VALUES ($1, $2, $3, NOW(), NOW())
       ON CONFLICT (session_id) DO UPDATE SET expires_at = EXCLUDED.expires_at, last_active_at = NOW()`,
      [sessionId, user.id, expiresAt]
    );
  } catch (sessErr) {
    console.warn("[authController] Failed to record session in user_sessions:", sessErr.message);
  }

  res.cookie("accessToken", accessToken, getCookieOptions(req, expiresInSeconds * 1000));

  return res.status(statusCode).json({
    success: true,
    token: accessToken,
    sessionId,
    user: {
      id: user.id,
      googleId: user.google_id,
      email: user.email,
      name: user.name,
      picture: user.picture
    }
  });
};

/**
 * Controller to handle email + password + name login or registration
 */
const loginWithCredentials = async (req, res, next) => {
  try {
    const { email, password, name } = req.body || {};

    if (!email || !password) {
      return res.status(400).json({
        success: false,
        message: "Email and password are required."
      });
    }

    const normalizedEmail = String(email).toLowerCase().trim();
    const result = await pool.query(
      "SELECT id, google_id, email, password, name, picture FROM public.users WHERE LOWER(email) = $1",
      [normalizedEmail]
    );

    let user;

    if (result.rows.length > 0) {
      user = result.rows[0];

      if (user.password) {
        const isValid = verifyPassword(password, user.password);
        if (!isValid) {
          return res.status(401).json({
            success: false,
            message: "Invalid email or password."
          });
        }
      } else {
        // Set password if user registered with OAuth originally
        const hashedPassword = hashPassword(password);
        await pool.query(
          "UPDATE public.users SET password = $1, updated_at = NOW() WHERE id = $2",
          [hashedPassword, user.id]
        );
      }

      if (name && (!user.name || user.name.trim() === "")) {
        const updatedName = String(name).trim();
        await pool.query(
          "UPDATE public.users SET name = $1, updated_at = NOW() WHERE id = $2",
          [updatedName, user.id]
        );
        user.name = updatedName;
      }
    } else {
      // User not found - create new account with provided email, password, name
      const displayName = (name && String(name).trim()) || normalizedEmail.split("@")[0];
      const hashedPassword = hashPassword(password);

      const insertResult = await pool.query(
        `INSERT INTO public.users (email, name, password, updated_at)
         VALUES ($1, $2, $3, NOW())
         RETURNING id, google_id, email, name, picture`,
        [normalizedEmail, displayName, hashedPassword]
      );
      user = insertResult.rows[0];
    }

    return await sendAuthTokenResponse(req, res, user, 200);
  } catch (error) {
    next(error);
  }
};

/**
 * Controller to handle registration with email, password, name
 */
const registerWithCredentials = async (req, res, next) => {
  try {
    const { email, password, name } = req.body || {};

    if (!email || !password) {
      return res.status(400).json({
        success: false,
        message: "Email and password are required."
      });
    }

    const normalizedEmail = String(email).toLowerCase().trim();
    const existing = await pool.query(
      "SELECT id, password FROM public.users WHERE LOWER(email) = $1",
      [normalizedEmail]
    );

    if (existing.rows.length > 0) {
      // Delegate to login to keep UX smooth
      return loginWithCredentials(req, res, next);
    }

    const displayName = (name && String(name).trim()) || normalizedEmail.split("@")[0];
    const hashedPassword = hashPassword(password);

    const result = await pool.query(
      `INSERT INTO public.users (email, name, password, updated_at)
       VALUES ($1, $2, $3, NOW())
       RETURNING id, google_id, email, name, picture`,
      [normalizedEmail, displayName, hashedPassword]
    );

    return await sendAuthTokenResponse(req, res, result.rows[0], 201);
  } catch (error) {
    next(error);
  }
};

/**
 * Controller to trigger scheduled/on-demand session expiration cleanup
 */
const cleanupSessionsEndpoint = async (req, res, next) => {
  try {
    const { cleanupExpiredSessions } = require("../services/sessionCleanup.service");
    const result = await cleanupExpiredSessions();
    return res.status(200).json({
      success: true,
      message: "Expired session cleanup completed successfully",
      result,
    });
  } catch (error) {
    next(error);
  }
};

module.exports = {
  initiateGoogleRedirect,
  handleGoogleCallback,
  getCurrentUser,
  logout,
  loginWithCredentials,
  registerWithCredentials,
  cleanupSessionsEndpoint,
  sendAuthTokenResponse,
};
