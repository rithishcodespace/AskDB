const { test, describe, before, after } = require("node:test");
const assert = require("node:assert/strict");
const express = require("express");
const chatRoutes = require("../src/routes/chatRoutes");

describe("Chat API Tests", () => {
  let app;
  let server;
  let baseUrl;

  before(async () => {
    app = express();
    app.use(express.json());
    app.use("/api/chat", chatRoutes);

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
  });

  test("POST /api/chat/query returns 200 with columns and rows", async () => {
    const res = await fetch(`${baseUrl}/api/chat/query`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ prompt: "Which department has highest average salary?" })
    });
    assert.equal(res.status, 200);
    const body = await res.json();
    assert.equal(body.success, true);
    assert.ok(body.data.sql);
    assert.ok(Array.isArray(body.data.columns));
    assert.ok(Array.isArray(body.data.rows));
    assert.equal(body.data.prompt, "Which department has highest average salary?");
  });

  test("POST /api/chat/query works without login/auth headers", async () => {
    const res = await fetch(`${baseUrl}/api/chat/query`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ prompt: "Count employees by department" })
    });
    assert.equal(res.status, 200);
    const body = await res.json();
    assert.equal(body.success, true);
    assert.ok(body.data.sql.includes("employees"));
  });
});
