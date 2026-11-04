const { test, describe, before, after } = require("node:test");
const assert = require("node:assert/strict");
const express = require("express");
const cookieParser = require("cookie-parser");
const jwt = require("jsonwebtoken");
require("dotenv").config({ path: require("path").resolve(__dirname, "../.env") });

const { pool } = require("../src/configs/database");
const authRoutes = require("../src/routes/authRoutes");

describe("Google OAuth 2.0 Authorization Code Flow & JWT Cookie Authentication", () => {
  let app;
  let server;
  let baseUrl;

  before(async () => {
    app = express();
    app.use(express.json());
    app.use(cookieParser());
    app.use("/api/auth", authRoutes);

    await new Promise((resolve) => {
      server = app.listen(0, () => {
        const port = server.address().port;
        baseUrl = `http://127.0.0.1:${port}`;
        resolve();
      });
    });
  });

  after(async () => {
    if (server) {
      await new Promise((resolve) => server.close(resolve));
    }
    await pool.end();
  });

  test("1. Direct verification route POST /api/auth/google is removed (returns 404)", async () => {
    const res = await fetch(`${baseUrl}/api/auth/google`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ credential: "direct_token_verification" })
    });

    assert.equal(res.status, 404, "POST /api/auth/google must return 404 Not Found");
  });

  test("2. GET /api/auth/google redirects to Google Authorization server with required scopes & sets oauth_state cookie", async () => {
    const res = await fetch(`${baseUrl}/api/auth/google`, {
      redirect: "manual"
    });

    assert.equal(res.status, 302, "Should return 302 redirect");
    const location = res.headers.get("location");
    assert.ok(location, "Location header must be present");
    assert.ok(
      location.startsWith("https://accounts.google.com/o/oauth2/v2/auth"),
      "Must redirect to Google OAuth authorization server"
    );

    const redirectUrl = new URL(location);
    const scope = redirectUrl.searchParams.get("scope");
    assert.ok(scope.includes("openid"), "Scope must include openid");
    assert.ok(scope.includes("email"), "Scope must include email");
    assert.ok(scope.includes("profile"), "Scope must include profile");

    const state = redirectUrl.searchParams.get("state");
    assert.ok(state, "OAuth state parameter must be present");

    const setCookie = res.headers.get("set-cookie");
    assert.ok(setCookie, "Set-cookie header must be present");
    assert.ok(setCookie.includes("oauth_state="), "Should set oauth_state cookie for CSRF validation");
    assert.ok(setCookie.includes("HttpOnly"), "Cookie must be HttpOnly");
  });

  test("3. GET /api/auth/google/callback redirects with error when state is invalid", async () => {
    const res = await fetch(`${baseUrl}/api/auth/google/callback?code=mock_code&state=invalid_tampered_state`, {
      redirect: "manual",
      headers: {
        Cookie: "oauth_state=correct_csrf_token"
      }
    });

    assert.equal(res.status, 302, "Should redirect on state error");
    const location = res.headers.get("location");
    assert.ok(location.includes("error="), "Redirect URL should contain error parameter");
  });

  test("4. GET /api/auth/me rejects unauthenticated requests (401)", async () => {
    const res = await fetch(`${baseUrl}/api/auth/me`);
    assert.equal(res.status, 401, "Unauthenticated request without cookie must return 401");
    const data = await res.json();
    assert.equal(data.success, false);
  });

  test("5. GET /api/auth/me succeeds when JWT accessToken cookie is provided", async () => {
    const jwtSecret =
      process.env.JWT_SECRET ||
      process.env.GOOGLE_CLIENT_SECRET ||
      "askdb_jwt_secret_key";

    // Insert/retrieve a test user in database
    const testEmail = "jwt_cookie_test_user@example.com";
    const userRes = await pool.query(
      `INSERT INTO public.users (google_id, email, name, picture)
       VALUES ($1, $2, $3, $4)
       ON CONFLICT (email) DO UPDATE SET name = EXCLUDED.name
       RETURNING id, google_id, email, name, picture`,
      ["google_jwt_test_sub", testEmail, "JWT Test User", "https://example.com/avatar.png"]
    );
    const user = userRes.rows[0];

    // Sign JWT access token
    const token = jwt.sign(
      { id: user.id, email: user.email, googleId: user.google_id },
      jwtSecret,
      { expiresIn: "7d" }
    );

    // Call /api/auth/me with HTTP-only cookie
    const res = await fetch(`${baseUrl}/api/auth/me`, {
      headers: {
        Cookie: `accessToken=${token}`
      }
    });

    assert.equal(res.status, 200, "Should return 200 OK");
    const data = await res.json();
    assert.equal(data.success, true);
    assert.equal(data.user.email, testEmail);
    assert.equal(data.user.id, user.id);
  });

  test("6. POST /api/auth/logout clears the accessToken cookie", async () => {
    const res = await fetch(`${baseUrl}/api/auth/logout`, {
      method: "POST"
    });

    assert.equal(res.status, 200);
    const setCookie = res.headers.get("set-cookie");
    assert.ok(setCookie, "Set-cookie header should be returned");
    assert.ok(setCookie.includes("accessToken=;"), "accessToken cookie must be cleared");
  });

  test("7. POST /api/auth/signup creates user with email, password, name & returns JWT cookie", async () => {
    const testEmail = `cred_reg_${Date.now()}@example.com`;
    const res = await fetch(`${baseUrl}/api/auth/signup`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        email: testEmail,
        password: "SuperSecretPassword123!",
        name: "Test Developer"
      })
    });

    assert.equal(res.status, 201);
    const body = await res.json();
    assert.equal(body.success, true);
    assert.equal(body.user.email, testEmail);
    assert.equal(body.user.name, "Test Developer");
    assert.ok(body.token, "Must return JWT token in response body");

    const setCookie = res.headers.get("set-cookie");
    assert.ok(setCookie, "Must set cookie header");
    assert.ok(setCookie.includes("accessToken="), "Must set accessToken HTTP-only cookie");

    // Clean up test user
    await pool.query("DELETE FROM public.users WHERE email = $1", [testEmail]);
  });

  test("8. POST /api/auth/login logs in with email, password, name & rejects invalid password", async () => {
    const testEmail = `cred_login_${Date.now()}@example.com`;

    // 1. Initial register/login
    const regRes = await fetch(`${baseUrl}/api/auth/login`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        email: testEmail,
        password: "MySecurePassword999!",
        name: "Login User"
      })
    });
    assert.equal(regRes.status, 200);
    const regBody = await regRes.json();
    assert.equal(regBody.success, true);
    assert.equal(regBody.user.email, testEmail);

    // 2. Reject wrong password
    const failRes = await fetch(`${baseUrl}/api/auth/login`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        email: testEmail,
        password: "WrongPassword123"
      })
    });
    assert.equal(failRes.status, 401);
    const failBody = await failRes.json();
    assert.equal(failBody.success, false);

    // 3. Login with correct password and verify session with /api/auth/me
    const okRes = await fetch(`${baseUrl}/api/auth/login`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        email: testEmail,
        password: "MySecurePassword999!"
      })
    });
    assert.equal(okRes.status, 200);
    const okBody = await okRes.json();
    assert.equal(okBody.success, true);

    const token = okBody.token;
    const meRes = await fetch(`${baseUrl}/api/auth/me`, {
      headers: { Cookie: `accessToken=${token}` }
    });
    assert.equal(meRes.status, 200);
    const meBody = await meRes.json();
    assert.equal(meBody.user.email, testEmail);

    // Clean up
    await pool.query("DELETE FROM public.users WHERE email = $1", [testEmail]);
  });
});

