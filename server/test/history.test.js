const { test, describe, before, after } = require("node:test");
const assert = require("node:assert/strict");
const express = require("express");
const cookieParser = require("cookie-parser");
const historyRoutes = require("../src/routes/historyRoutes");
const { pool } = require("../src/configs/database");

describe("Query History API Tests", () => {
  let app;
  let server;
  let baseUrl;

  before(async () => {
    app = express();
    app.use(express.json());
    app.use(cookieParser());
    app.use("/api/history", historyRoutes);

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

  test("1. GET /api/history/query_history returns query history array", async () => {
    const res = await fetch(`${baseUrl}/api/history/query_history`);
    assert.equal(res.status, 200);
    const body = await res.json();
    assert.equal(body.success, true);
    assert.ok(Array.isArray(body.history));
    assert.ok(body.history.length > 0);
  });

  test("2. GET /api/history/query_history supports x-user-id header", async () => {
    const res = await fetch(`${baseUrl}/api/history/query_history`, {
      headers: { "x-user-id": "1" }
    });
    assert.equal(res.status, 200);
    const body = await res.json();
    assert.equal(body.success, true);
    assert.ok(Array.isArray(body.history));
    assert.ok(body.history.length > 0);
    const item = body.history[0];
    assert.ok(item.prompt);
    assert.ok(item.generated_sql || item.sql);
    assert.ok(item.columns);
    assert.ok(item.rows);
  });

  test("3. GET /api/history/query_history returns empty list for user with no queries", async () => {
    const res = await fetch(`${baseUrl}/api/history/query_history`, {
      headers: { "x-user-id": "999999" }
    });
    assert.equal(res.status, 200);
    const body = await res.json();
    assert.equal(body.success, true);
    assert.equal(body.history.length, 0);
  });
});

