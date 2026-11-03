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

    // 4. Generate application JWT access token (prevents user from having to log in again and again)
    const accessToken = jwt.sign(
      {
        id: user.id,
        email: user.email,
        googleId: user.google_id
      },
      JWT_SECRET,
      { expiresIn: "7d" }
    );

    // 5. Store JWT access token in HTTP-only cookie
    res.cookie("accessToken", accessToken, {
      httpOnly: true,
      secure: process.env.NODE_ENV === "production",
      sameSite: "lax",
      maxAge: 7 * 24 * 60 * 60 * 1000 // 7 days
    });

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
            try {
              if (window.opener) {
                window.opener.postMessage({ type: 'GOOGLE_AUTH_SUCCESS', user }, '*');
                window.close();
              } else {
                window.location.href = '${clientOrigin}/#workspace?google_user=' + encodeURIComponent(JSON.stringify(user));
              }
            } catch (e) {
              window.location.href = '${clientOrigin}/#workspace?google_user=' + encodeURIComponent(JSON.stringify(user));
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
 * Controller to log out by clearing the access token cookie
 */
const logout = (req, res) => {
  res.clearCookie("accessToken");
  res.clearCookie("token");
  return res.status(200).json({
    success: true,
    message: "Logged out successfully"
  });
};

module.exports = {
  initiateGoogleRedirect,
  handleGoogleCallback,
  getCurrentUser,
  logout
};
