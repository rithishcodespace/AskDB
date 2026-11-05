const { test, describe, before, after } = require("node:test");
const assert = require("node:assert/strict");
const express = require("express");
const cookieParser = require("cookie-parser");
const connectionRoutes = require("../js/routes/connectionRoutes");
const { pool } = require("../js/configs/database");
const { pythonWorker } = require("../js/services/pythonWorker.service");

describe("Database Connection API Tests", () => {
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

  test("1. GET /api/connections/my_connections returns connections list", async () => {
    const res = await fetch(`${baseUrl}/api/connections/my_connections`);
    assert.equal(res.status, 200);
    const body = await res.json();
    assert.equal(body.success, true);
    assert.ok(Array.isArray(body.connections));
    assert.ok(body.connections.length > 0);
  });

  test("2. POST /api/connections creates connection from manual entry with custom connection name", async () => {
    const connName = `Test Prod DB ${Date.now()}`;
    const res = await fetch(`${baseUrl}/api/connections`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        name: connName,
        type: "PostgreSQL",
        host: "db.mycloud.aws.neon.tech",
        port: 5432,
        database_name: "production_store",
        username: "store_admin",
        password: "SecretPassword123!",
        ssl: true,
        pooling: true,
        skipTest: true
      })
    });

    assert.equal(res.status, 201);
    const body = await res.json();
    assert.equal(body.success, true);
    assert.equal(body.connection.name, connName);
    assert.equal(body.connection.database_name, "production_store");
    assert.equal(body.connection.host, "db.mycloud.aws.neon.tech");
    assert.equal(body.connection.username, "store_admin");

    // Clean up
    if (body.connection.dbId) {
      await pool.query("DELETE FROM public.database_connections WHERE id = $1", [body.connection.dbId]);
    }
  });

  test("3. POST /api/connections creates connection from connection string & extracts individual fields", async () => {
    const connName = `Parsed Neon DB ${Date.now()}`;
    const uri = "postgresql://neon_admin:mypassword99@ep-silent-hill-123.us-east-2.aws.neon.tech:5432/ecommerce_db?sslmode=require";

    const res = await fetch(`${baseUrl}/api/connections`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        name: connName,
        uri,
        skipTest: true
      })
    });

    assert.equal(res.status, 201);
    const body = await res.json();
    assert.equal(body.success, true);
    assert.equal(body.connection.name, connName);
    assert.equal(body.connection.host, "ep-silent-hill-123.us-east-2.aws.neon.tech");
    assert.equal(body.connection.username, "neon_admin");
    assert.equal(body.connection.database_name, "ecommerce_db");
    assert.equal(body.connection.type, "PostgreSQL");

    // Clean up
    if (body.connection.dbId) {
      await pool.query("DELETE FROM public.database_connections WHERE id = $1", [body.connection.dbId]);
    }
  });

  test("4. POST /api/connections/:id/connect connects database & DELETE /api/connections/:id deletes it", async () => {
    // First create a temporary connection using SQLite
    const connName = `Temporary DB ${Date.now()}`;
    const createRes = await fetch(`${baseUrl}/api/connections`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        name: connName,
        type: "SQLite",
        database_name: ":memory:",
        host: ":memory:"
      })
    });
    assert.equal(createRes.status, 201);
    const createBody = await createRes.json();
    const id = createBody.connection.dbId;

    // Test Connect endpoint
    const connectRes = await fetch(`${baseUrl}/api/connections/${id}/connect`, {
      method: "POST"
    });
    assert.equal(connectRes.status, 200);
    const connectBody = await connectRes.json();
    assert.equal(connectBody.success, true);
    assert.equal(connectBody.connection.name, connName);

    // Test Delete endpoint
    const deleteRes = await fetch(`${baseUrl}/api/connections/${id}`, {
      method: "DELETE"
    });
    assert.equal(deleteRes.status, 200);
    const deleteBody = await deleteRes.json();
    assert.equal(deleteBody.success, true);
    assert.equal(deleteBody.deletedId, id);

    // Verify deleted
    const verifyRes = await pool.query("SELECT id FROM public.database_connections WHERE id = $1", [id]);
    assert.equal(verifyRes.rows.length, 0);
  });
});

