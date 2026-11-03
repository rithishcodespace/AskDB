const { OAuth2Client } = require("google-auth-library");
const { pool } = require("../configs/database");

const googleClientId = process.env.GOOGLE_CLIENT_ID;
const googleClientSecret = process.env.GOOGLE_CLIENT_SECRET;
const defaultRedirectUri = "http://localhost:3000/api/auth/google/callback";

const createGoogleClient = (redirectUri = defaultRedirectUri) => {
  return new OAuth2Client(googleClientId, googleClientSecret, redirectUri);
};

/**
 * Handle direct token verification from frontend (credential ID token or accessToken)
 */
const googleLogin = async (req, res, next) => {
  try {
    const { credential, accessToken } = req.body;

    if (!credential && !accessToken) {
      return res.status(400).json({
        success: false,
        message: "Google credential or access token is required."
      });
    }

    let googleId = null;
    let email = null;
    let name = null;
    let picture = null;

    // 1. Verify Google ID token
    if (credential) {
      try {
        const client = createGoogleClient();
        const ticket = await client.verifyIdToken({
          idToken: credential,
          audience: googleClientId
        });
        const payload = ticket.getPayload();
        if (payload && payload.email) {
          googleId = payload.sub;
          email = payload.email;
          name = payload.name || payload.email.split("@")[0];
          picture = payload.picture || null;
        }
      } catch (verifyErr) {
        console.warn("verifyIdToken failed:", verifyErr.message);
      }
    }

    // 2. Fallback: Fetch user info via accessToken if provided or if idToken verification needed fallback
    if (!email && accessToken) {
      const response = await fetch("https://www.googleapis.com/oauth2/v3/userinfo", {
        headers: { Authorization: `Bearer ${accessToken}` }
      });
      if (response.ok) {
        const data = await response.json();
        googleId = data.sub;
        email = data.email;
        name = data.name || data.email.split("@")[0];
        picture = data.picture || null;
      }
    }

    if (!email) {
      return res.status(401).json({
        success: false,
        message: "Failed to authenticate Google user. Token is invalid or expired."
      });
    }

    // Save/update user in PostgreSQL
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

    return res.status(200).json({
      success: true,
      message: "Google login successful",
      user: {
        id: user.id,
        googleId: user.google_id,
        email: user.email,
        name: user.name,
        picture: user.picture
      }
    });
  } catch (error) {
    console.error("Google auth error:", error);
    return res.status(500).json({
      success: false,
      message: "Authentication error: " + (error.message || "Unknown error")
    });
  }
};

/**
 * Initiates Google OAuth redirect
 */
const initiateGoogleRedirect = (req, res) => {
  const clientOrigin = req.headers.referer ? new URL(req.headers.referer).origin : "http://localhost:5173";
  const redirectUri = `${req.protocol}://${req.get("host")}/api/auth/google/callback`;
  const client = createGoogleClient(redirectUri);

  const url = client.generateAuthUrl({
    access_type: "online",
    scope: ["openid", "email", "profile"],
    prompt: "select_account",
    state: clientOrigin
  });

  res.redirect(url);
};

/**
 * Handles OAuth callback from Google
 */
const handleGoogleCallback = async (req, res) => {
  const { code, state, error } = req.query;
  const clientOrigin = state || "http://localhost:5173";
  const redirectUri = `${req.protocol}://${req.get("host")}/api/auth/google/callback`;

  if (error || !code) {
    console.error("Google OAuth callback error:", error);
    return res.redirect(`${clientOrigin}/#login?error=${encodeURIComponent(error || "Google authentication was cancelled")}`);
  }

  try {
    const client = createGoogleClient(redirectUri);
    const { tokens } = await client.getToken(code);

    const ticket = await client.verifyIdToken({
      idToken: tokens.id_token,
      audience: googleClientId
    });

    const payload = ticket.getPayload();
    const googleId = payload.sub;
    const email = payload.email;
    const name = payload.name || payload.email.split("@")[0];
    const picture = payload.picture || null;

    // Save/update in PostgreSQL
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

    // Return HTML that communicates with popup parent or redirects
    res.send(`
      <!DOCTYPE html>
      <html>
        <head><title>Google Authentication</title></head>
        <body style="font-family:sans-serif;text-align:center;padding:40px;">
          <p>Authenticating with AskDB...</p>
          <script>
            const user = ${JSON.stringify(user)};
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
    res.redirect(`${clientOrigin}/#login?error=${encodeURIComponent(err.message || "Google authentication failed")}`);
  }
};

module.exports = {
  googleLogin,
  initiateGoogleRedirect,
  handleGoogleCallback
};
