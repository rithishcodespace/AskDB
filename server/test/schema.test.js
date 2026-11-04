const { test, describe, before, after } = require("node:test");
const assert = require("node:assert/strict");
const express = require("express");
const cookieParser = require("cookie-parser");
const schemaRoutes = require("../src/routes/schemaRoutes");
const { pool } = require("../src/configs/database");

describe("Schema API Tests", () => {
  let app;
  let server;
  let baseUrl;

  before(async () => {
    app = express();
    app.use(express.json());
    app.use(cookieParser());
    app.use("/api/schema", schemaRoutes);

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

  test("1. POST /api/schema/fetch_schema receives payload and returns response", async () => {
    const payload = {
      connectionId: 1,
      database: "analytics_db",
      type: "PostgreSQL"
    };

    const res = await fetch(`${baseUrl}/api/schema/fetch_schema`, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        "x-user-id": "1"
      },
      body: JSON.stringify(payload)
    });

    assert.equal(res.status, 200);
    const body = await res.json();
    assert.equal(body.success, true);
    assert.equal(body.data.userId, 1);
    assert.equal(body.data.connectionId, 1);
    assert.equal(body.data.database, "analytics_db");
    assert.equal(body.data.type, "PostgreSQL");
    assert.ok(Array.isArray(body.data.tables));
  });

  test("2. GET /api/schema/fetch_schema receives query params and returns response", async () => {
    const res = await fetch(`${baseUrl}/api/schema/fetch_schema?connectionId=2&database=users_db&type=MySQL`, {
      headers: {
        "x-user-id": "2"
      }
    });

    assert.equal(res.status, 200);
    const body = await res.json();
    assert.equal(body.success, true);
    assert.equal(body.data.userId, 2);
    assert.equal(body.data.connectionId, "2");
    assert.equal(body.data.database, "users_db");
    assert.equal(body.data.type, "MySQL");
  });
});

