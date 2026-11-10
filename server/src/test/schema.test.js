const { test, describe, before, after } = require("node:test");
const assert = require("node:assert/strict");
const express = require("express");
const cookieParser = require("cookie-parser");
const schemaRoutes = require("../js/routes/schemaRoutes");
const { pool } = require("../js/configs/database");
const { pythonWorker } = require("../js/services/pythonWorker.service");

describe("Schema API Tests (Live FastMCP Tools)", () => {
  let app;
  let server;
  let baseUrl;

  before(async () => {
    pythonWorker.start();
    await pythonWorker.ping();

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
    pythonWorker.stop();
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

  test("3. Live schema extraction via FastMCP tools returns real tables and relationships without mock data", async () => {
    const testUserId = 999;
    const testConnId = "mcp_test_db";

    // Initialize an active SQLite engine in the python worker with live tables
    await pythonWorker.createEngine(testUserId, testConnId, {
      type: "sqlite",
      filePath: ":memory:",
    });

    // Extract live schema through pythonWorker
    const liveSchema = await pythonWorker.extractSchema(testUserId, testConnId);
    assert.equal(liveSchema.success, true);
    assert.ok(Array.isArray(liveSchema.tables_data));
    assert.ok(Array.isArray(liveSchema.relationships));

    // Call GET /api/schema/fetch_schema for this active connection
    const res = await fetch(`${baseUrl}/api/schema/fetch_schema?connectionId=${testConnId}`, {
      headers: {
        "x-user-id": String(testUserId),
      },
    });

    assert.equal(res.status, 200);
    const body = await res.json();
    assert.equal(body.success, true);
    assert.equal(body.data.is_live, true);
    assert.equal(body.data.source, "mcp_tools");
    assert.ok(Array.isArray(body.data.tables));
    assert.ok(Array.isArray(body.data.relationships));
  });

  test("4. Daily 12:00 schema extraction cron worker runs successfully", async () => {
    const { runDailySchemaExtraction, getMsUntilNext12 } = require("../js/services/schemaCron.service");

    // 1. Verify next 12:00 calculation is positive and <= 24 hours
    const msUntil12 = getMsUntilNext12();
    assert.ok(msUntil12 > 0);
    assert.ok(msUntil12 <= 24 * 60 * 60 * 1000);

    // 2. Call POST /api/schema/cron_trigger to verify endpoint
    const res = await fetch(`${baseUrl}/api/schema/cron_trigger`, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
      },
    });

    assert.equal(res.status, 200);
    const body = await res.json();
    assert.equal(body.success, true);
    assert.ok(typeof body.processedCount === "number");
    assert.ok(Array.isArray(body.results));
  });
});

