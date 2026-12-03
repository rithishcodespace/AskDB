const { test, describe, before, after } = require("node:test");
const assert = require("node:assert/strict");
const express = require("express");
const {
  createAuthLimiter,
  createChatQueryLimiter,
  createVoiceLimiter,
  createWsUpgradeLimiter,
} = require("../js/middlewares/rateLimitMiddleware");

describe("Rate Limiting Middleware Tests", () => {
  let app;
  let server;
  let baseUrl;

  before(async () => {
    app = express();
    app.use(express.json());

    const authLim = createAuthLimiter({ windowMs: 60000, max: 2 });
    app.use("/api/auth", authLim);
    app.post("/api/auth/login", (req, res) => res.json({ success: true }));
    app.get("/api/auth/me", (req, res) => res.json({ success: true }));

    const chatLim = createChatQueryLimiter({ windowMs: 60000, max: 2 });
    app.post("/api/chat/query", chatLim, (req, res) => res.json({ success: true }));

    const voiceLim = createVoiceLimiter({ windowMs: 60000, max: 2 });
    app.use("/api/voice", voiceLim);
    app.get("/api/voice/status", (req, res) => res.json({ success: true }));

    await new Promise((resolve) => {
      server = app.listen(0, "127.0.0.1", () => {
        baseUrl = `http://127.0.0.1:${server.address().port}`;
        resolve();
      });
    });
  });

  after(async () => {
    if (server) {
      await new Promise((resolve) => server.close(resolve));
    }
  });

  test("1. Enforces auth rate limit on /api/auth/login while skipping /api/auth/me", async () => {
    const r1 = await fetch(`${baseUrl}/api/auth/login`, { method: "POST" });
    const r2 = await fetch(`${baseUrl}/api/auth/login`, { method: "POST" });
    const r3 = await fetch(`${baseUrl}/api/auth/login`, { method: "POST" });

    assert.equal(r1.status, 200);
    assert.equal(r2.status, 200);
    assert.equal(r3.status, 429);
    assert.ok(r3.headers.get("ratelimit-limit"));
    const body = await r3.json();
    assert.equal(body.success, false);
    assert.equal(body.code, "RATE_LIMIT_EXCEEDED");

    // /me should still succeed
    const meRes = await fetch(`${baseUrl}/api/auth/me`);
    assert.equal(meRes.status, 200);
  });

  test("2. Enforces rate limit on /api/chat/query with 429 and Retry-After", async () => {
    const c1 = await fetch(`${baseUrl}/api/chat/query`, { method: "POST" });
    const c2 = await fetch(`${baseUrl}/api/chat/query`, { method: "POST" });
    const c3 = await fetch(`${baseUrl}/api/chat/query`, { method: "POST" });

    assert.equal(c1.status, 200);
    assert.equal(c2.status, 200);
    assert.equal(c3.status, 429);
    assert.ok(c3.headers.get("retry-after"));
    const body = await c3.json();
    assert.equal(body.code, "RATE_LIMIT_EXCEEDED");
  });

  test("3. Enforces rate limit on /api/voice/* HTTP and WebSocket upgrades", async () => {
    const v1 = await fetch(`${baseUrl}/api/voice/status`);
    const v2 = await fetch(`${baseUrl}/api/voice/status`);
    const v3 = await fetch(`${baseUrl}/api/voice/status`);

    assert.equal(v1.status, 200);
    assert.equal(v2.status, 200);
    assert.equal(v3.status, 429);

    const allowWs = createWsUpgradeLimiter({ windowMs: 60000, max: 2 });
    const fakeReq = { headers: {}, socket: { remoteAddress: "127.0.0.1" } };
    assert.equal(allowWs(fakeReq), true);
    assert.equal(allowWs(fakeReq), true);
    assert.equal(allowWs(fakeReq), false);
  });
});

