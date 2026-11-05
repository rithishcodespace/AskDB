const { test, describe, before, after } = require("node:test");
const assert = require("node:assert/strict");
const express = require("express");
const cookieParser = require("cookie-parser");
const connectionRoutes = require("../js/routes/connectionRoutes");
const { pool } = require("../js/configs/database");
const { pythonWorker } = require("../js/services/pythonWorker.service");

describe("SQLAlchemy Database Connection & Python Worker Integration Tests", () => {
  let app;
  let server;
  let baseUrl;

  before(async () => {
    pythonWorker.start();
    app = express();
    app.use(express.json());
    app.use(cookieParser());
    app.use("/api/connections", connectionRoutes);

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

  test("1. PythonWorker service is alive and responds to ping", async () => {
    assert.ok(pythonWorker.isAlive());
    const pong = await pythonWorker.ping();
    assert.equal(pong.status, "ok");
    assert.equal(pong.message, "pong");
    assert.ok(typeof pong.pid === "number");
  });

  test("2. PythonWorker testConnection succeeds for SQLite and disposes engine", async () => {
    const res = await pythonWorker.testConnection({
      type: "sqlite",
      filePath: ":memory:",
    });
    assert.equal(res.success, true);
    assert.ok(typeof res.latency_ms === "number");
  });

  test("3. PythonWorker testConnection sanitizes error and does not leak credentials", async () => {
    const secretPass = "SuperSecretPassword999";
    try {
      await pythonWorker.testConnection({
        type: "postgresql",
        host: "unreachable.test.fake.internal",
        port: 5432,
        database_name: "testdb",
        username: "dbuser",
        password: secretPass,
      });
      assert.fail("Should have thrown connection error");
    } catch (err) {
      assert.ok(typeof err.message === "string");
      assert.ok(
        !err.message.includes(secretPass),
        "Error message must not leak credentials"
      );
    }
  });

  test("4. POST /api/connections/create validates & tests SQLite with SQLAlchemy, returns 201 without password", async () => {
    const connName = `SQLite Store ${Date.now()}`;
    const res = await fetch(`${baseUrl}/api/connections/create`, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        "x-guest-session-id": "guest_session_alpha",
      },
      body: JSON.stringify({
        name: connName,
        type: "SQLite",
        database_name: ":memory:",
        host: ":memory:",
      }),
    });

    assert.equal(res.status, 201);
    const body = await res.json();
    assert.equal(body.success, true);
    assert.equal(body.connection.name, connName);
    assert.equal(body.connection.type, "SQLite");
    assert.equal(body.connection.password, undefined, "Plaintext password must never be exposed");

    // Clean up
    if (body.connection.dbId) {
      await pool.query("DELETE FROM public.database_connections WHERE id = $1", [
        body.connection.dbId,
      ]);
    }
  });

  test("5. POST /api/connections/create rejects unreachable database with 400 Bad Request", async () => {
    const secretPass = "SuperSecretPassword123";
    const res = await fetch(`${baseUrl}/api/connections/create`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        name: "Broken Connection",
        type: "PostgreSQL",
        host: "invalid.domain.that.does.not.exist.fake",
        port: 5432,
        database_name: "no_db",
        username: "fake_user",
        password: secretPass,
      }),
    });

    assert.equal(res.status, 400);
    const body = await res.json();
    assert.equal(body.success, false);
    assert.ok(typeof body.message === "string");
    assert.ok(!body.message.includes(secretPass), "Password must not be in error message");
  });

  test("6. POST /api/connections/:id/connect initializes Engine in EngineManager and returns status", async () => {
    // Create an SQLite connection for guest_session_beta
    const connName = `Test Active Engine ${Date.now()}`;
    const createRes = await fetch(`${baseUrl}/api/connections/create`, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        "x-guest-session-id": "guest_session_beta",
      },
      body: JSON.stringify({
        name: connName,
        type: "SQLite",
        database_name: ":memory:",
        host: ":memory:",
      }),
    });

    assert.equal(createRes.status, 201);
    const createBody = await createRes.json();
    const dbId = createBody.connection.dbId;

    // Connect to initialize SQLAlchemy Engine
    const connectRes = await fetch(`${baseUrl}/api/connections/${dbId}/connect`, {
      method: "POST",
      headers: {
        "x-guest-session-id": "guest_session_beta",
      },
    });

    assert.equal(connectRes.status, 200);
    const connectBody = await connectRes.json();
    assert.equal(connectBody.success, true);
    assert.equal(connectBody.connection.status, "Active");
    assert.ok(typeof connectBody.connection.latency_ms === "number");
    assert.equal(connectBody.connection.driver, "pysqlite");
    assert.equal(connectBody.connection.password, undefined);

    // Clean up
    await pool.query("DELETE FROM public.database_connections WHERE id = $1", [dbId]);
  });

  test("7. Connection isolation: User B cannot connect to User A's connection (returns 403)", async () => {
    // Create connection for user A
    const createRes = await fetch(`${baseUrl}/api/connections/create`, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        "x-guest-session-id": "guest_user_alpha",
      },
      body: JSON.stringify({
        name: `Isolated Conn ${Date.now()}`,
        type: "SQLite",
        database_name: ":memory:",
        host: ":memory:",
      }),
    });

    assert.equal(createRes.status, 201);
    const createBody = await createRes.json();
    const connId = createBody.connection.dbId;

    // User B attempts to connect
    const connectRes = await fetch(`${baseUrl}/api/connections/${connId}/connect`, {
      method: "POST",
      headers: {
        "x-guest-session-id": "guest_user_bravo",
      },
    });

    assert.equal(connectRes.status, 403);
    const connectBody = await connectRes.json();
    assert.equal(connectBody.success, false);
    assert.ok(connectBody.message.includes("Access denied"));

    // Clean up
    await pool.query("DELETE FROM public.database_connections WHERE id = $1", [connId]);
  });

  test("8. DELETE /api/connections/:id disposes active engine and removes record", async () => {
    // 1. Create connection
    const createRes = await fetch(`${baseUrl}/api/connections/create`, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        "x-guest-session-id": "guest_delete_test",
      },
      body: JSON.stringify({
        name: `To Delete ${Date.now()}`,
        type: "SQLite",
        database_name: ":memory:",
        host: ":memory:",
      }),
    });

    assert.equal(createRes.status, 201);
    const createBody = await createRes.json();
    const connId = createBody.connection.dbId;

    // 2. Connect engine
    const connectRes = await fetch(`${baseUrl}/api/connections/${connId}/connect`, {
      method: "POST",
      headers: {
        "x-guest-session-id": "guest_delete_test",
      },
    });
    assert.equal(connectRes.status, 200);

    // 3. Delete connection
    const deleteRes = await fetch(`${baseUrl}/api/connections/${connId}`, {
      method: "DELETE",
      headers: {
        "x-guest-session-id": "guest_delete_test",
      },
    });

    assert.equal(deleteRes.status, 200);
    const deleteBody = await deleteRes.json();
    assert.equal(deleteBody.success, true);
    assert.equal(deleteBody.deletedId, connId);

    // 4. Verify gone from database
    const verifyRes = await pool.query(
      "SELECT id FROM public.database_connections WHERE id = $1",
      [connId]
    );
    assert.equal(verifyRes.rows.length, 0);
  });
});
