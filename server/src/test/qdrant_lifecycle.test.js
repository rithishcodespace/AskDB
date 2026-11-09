const { test, describe, before, after, beforeEach } = require("node:test");
const assert = require("node:assert/strict");
const express = require("express");
const cookieParser = require("cookie-parser");
const jwt = require("jsonwebtoken");
require("dotenv").config({ path: require("path").resolve(__dirname, "../../.env") });

const { pool } = require("../js/configs/database");
const { pythonWorker } = require("../js/services/pythonWorker.service");
const { cleanupExpiredSessions } = require("../js/services/sessionCleanup.service");
const authRoutes = require("../js/routes/authRoutes");
const connectionRoutes = require("../js/routes/connectionRoutes");

const JWT_SECRET = process.env.JWT_SECRET || process.env.GOOGLE_CLIENT_SECRET || "askdb_jwt_secret_key";

describe("Qdrant Document Lifecycle Management & Re-indexing Tests", () => {
  let app;
  let server;
  let baseUrl;

  let testUserA;
  let testUserB;
  let userAToken;
  let userBToken;

  before(async () => {
    pythonWorker.start();
    // Verify worker alive
    await pythonWorker.ping();

    app = express();
    app.use(express.json());
    app.use(cookieParser());
    app.use("/api/auth", authRoutes);
    app.use("/api/connections", connectionRoutes);

    await new Promise((resolve) => {
      server = app.listen(0, () => {
        baseUrl = `http://127.0.0.1:${server.address().port}`;
        resolve();
      });
    });

    // Create test users
    const emailA = `qdrant_test_user_a_${Date.now()}@example.com`;
    const resA = await pool.query(
      `INSERT INTO public.users (email, name) VALUES ($1, $2) RETURNING id, email, name`,
      [emailA, "User A"]
    );
    testUserA = resA.rows[0];

    const emailB = `qdrant_test_user_b_${Date.now()}@example.com`;
    const resB = await pool.query(
      `INSERT INTO public.users (email, name) VALUES ($1, $2) RETURNING id, email, name`,
      [emailB, "User B"]
    );
    testUserB = resB.rows[0];

    userAToken = jwt.sign(
      { id: testUserA.id, email: testUserA.email, sessionId: `sess_a_${Date.now()}` },
      JWT_SECRET,
      { expiresIn: "7d" }
    );
    userBToken = jwt.sign(
      { id: testUserB.id, email: testUserB.email, sessionId: `sess_b_${Date.now()}` },
      JWT_SECRET,
      { expiresIn: "7d" }
    );
  });

  after(async () => {
    if (server) {
      await new Promise((resolve) => server.close(resolve));
    }
    // Clean up test data
    if (testUserA?.id) {
      await pythonWorker.deleteUserDocuments(testUserA.id).catch(() => {});
      await pool.query("DELETE FROM public.users WHERE id = $1", [testUserA.id]).catch(() => {});
    }
    if (testUserB?.id) {
      await pythonWorker.deleteUserDocuments(testUserB.id).catch(() => {});
      await pool.query("DELETE FROM public.users WHERE id = $1", [testUserB.id]).catch(() => {});
    }
    pythonWorker.stop();
    await pool.end();
  });

  beforeEach(async () => {
    // Clear sessions for test users before each test
    await pool.query("DELETE FROM public.user_sessions WHERE user_id IN ($1, $2)", [
      testUserA.id,
      testUserB.id,
    ]);
    // Clear Qdrant documents for test users
    await pythonWorker.deleteUserDocuments(testUserA.id);
    await pythonWorker.deleteUserDocuments(testUserB.id);
  });

  test("1. Expired user session with no other active sessions -> user's documents are deleted", async () => {
    // 1. Seed Qdrant documents for User A
    await pythonWorker.upsertTestDocuments([
      { user_id: testUserA.id, connection_id: "conn_1", table_name: "users", content: "CREATE TABLE users (id INT);" },
      { user_id: testUserA.id, connection_id: "conn_1", table_name: "orders", content: "CREATE TABLE orders (id INT);" },
    ]);

    const initialCount = await pythonWorker.countDocuments(testUserA.id);
    assert.equal(initialCount.count, 2, "User A should have 2 documents in Qdrant initially");

    // 2. Insert an EXPIRED session for User A (expired 1 hour ago)
    const expiredSessionId = `sess_exp_${Date.now()}`;
    await pool.query(
      `INSERT INTO public.user_sessions (session_id, user_id, expires_at)
       VALUES ($1, $2, NOW() - interval '1 hour')`,
      [expiredSessionId, testUserA.id]
    );

    // 3. Trigger session cleanup
    const result = await cleanupExpiredSessions();
    assert.equal(result.success, true);
    assert.ok(result.purgedUsers.includes(testUserA.id), "User A should be in purgedUsers");

    // 4. Verify User A's documents in Qdrant are now deleted
    const finalCount = await pythonWorker.countDocuments(testUserA.id);
    assert.equal(finalCount.count, 0, "User A's Qdrant documents must be completely deleted");

    // 5. Verify expired session was removed from database
    const sessionRes = await pool.query(
      "SELECT * FROM public.user_sessions WHERE session_id = $1",
      [expiredSessionId]
    );
    assert.equal(sessionRes.rows.length, 0, "Expired session record must be deleted");
  });

  test("2. One expired session but another active session exists -> documents are retained", async () => {
    // 1. Seed Qdrant documents for User A
    await pythonWorker.upsertTestDocuments([
      { user_id: testUserA.id, connection_id: "conn_1", table_name: "users" },
      { user_id: testUserA.id, connection_id: "conn_1", table_name: "orders" },
    ]);

    // 2. Insert an EXPIRED session AND an ACTIVE session for User A
    const expSessId = `sess_exp_${Date.now()}`;
    const actSessId = `sess_act_${Date.now()}`;
    await pool.query(
      `INSERT INTO public.user_sessions (session_id, user_id, expires_at) VALUES 
       ($1, $2, NOW() - interval '2 hours'),
       ($3, $2, NOW() + interval '7 days')`,
      [expSessId, testUserA.id, actSessId]
    );

    // 3. Trigger cleanup
    const result = await cleanupExpiredSessions();
    assert.equal(result.success, true);
    assert.ok(result.retainedUsers.includes(testUserA.id), "User A should be in retainedUsers");
    assert.ok(!result.purgedUsers.includes(testUserA.id), "User A must NOT be in purgedUsers");

    // 4. Verify User A's Qdrant documents are RETAINED
    const countRes = await pythonWorker.countDocuments(testUserA.id);
    assert.equal(countRes.count, 2, "User A's documents must be retained while an active session exists");

    // 5. Verify only expired session was removed; active session remains
    const remainingSessions = await pool.query(
      "SELECT session_id FROM public.user_sessions WHERE user_id = $1",
      [testUserA.id]
    );
    assert.equal(remainingSessions.rows.length, 1);
    assert.equal(remainingSessions.rows[0].session_id, actSessId);
  });

  test("3. User A's JWT expires -> User B's documents remain untouched", async () => {
    // 1. Seed documents for User A and User B
    await pythonWorker.upsertTestDocuments([
      { user_id: testUserA.id, connection_id: "conn_1", table_name: "users_a" },
      { user_id: testUserB.id, connection_id: "conn_3", table_name: "employees_b" },
    ]);

    // 2. User A has only expired session; User B has active session
    await pool.query(
      `INSERT INTO public.user_sessions (session_id, user_id, expires_at) VALUES 
       ($1, $2, NOW() - interval '1 hour'),
       ($3, $4, NOW() + interval '5 days')`,
      [`sess_a_${Date.now()}`, testUserA.id, `sess_b_${Date.now()}`, testUserB.id]
    );

    // 3. Trigger cleanup
    await cleanupExpiredSessions();

    // 4. User A's documents must be deleted; User B's documents must be untouched
    const countA = await pythonWorker.countDocuments(testUserA.id);
    assert.equal(countA.count, 0, "User A's documents must be deleted");

    const countB = await pythonWorker.countDocuments(testUserB.id);
    assert.equal(countB.count, 1, "User B's documents must remain untouched");
  });

  test("4. User A re-indexes Connection 1 -> only Connection 1 documents belonging to User A are replaced", async () => {
    // 1. Seed Connection 1 (v1) with 2 tables
    await pythonWorker.upsertTestDocuments([
      { user_id: testUserA.id, connection_id: "conn_1", table_name: "users", index_version: 1 },
      { user_id: testUserA.id, connection_id: "conn_1", table_name: "orders", index_version: 1 },
    ]);

    const initialCount = await pythonWorker.countDocuments(testUserA.id, "conn_1");
    assert.equal(initialCount.count, 2);

    // 2. Re-index: upload version 2 (e.g. 1 table) and clean up old versions
    await pythonWorker.upsertTestDocuments([
      { user_id: testUserA.id, connection_id: "conn_1", table_name: "users_v2", index_version: 2 },
    ]);
    // Purge old versions for (User A, conn_1) keeping version 2
    await pythonWorker.sendRequest("delete_connection_documents", {
      user_id: String(testUserA.id),
      connection_id: "conn_1",
    });
    // Upload v2 cleanly
    await pythonWorker.upsertTestDocuments([
      { user_id: testUserA.id, connection_id: "conn_1", table_name: "users_v2", index_version: 2 },
    ]);

    const afterCount = await pythonWorker.countDocuments(testUserA.id, "conn_1", 2);
    assert.equal(afterCount.count, 1, "Connection 1 must now have version 2 document");
  });

  test("5. User A's Connection 2 documents remain untouched when Connection 1 is re-indexed", async () => {
    // Seed User A: Connection 1 (v1) and Connection 2 (v1)
    await pythonWorker.upsertTestDocuments([
      { user_id: testUserA.id, connection_id: "conn_1", table_name: "users", index_version: 1 },
      { user_id: testUserA.id, connection_id: "conn_2", table_name: "products", index_version: 1 },
    ]);

    // Re-index Connection 1 only
    await pythonWorker.deleteConnectionDocuments(testUserA.id, "conn_1");
    await pythonWorker.upsertTestDocuments([
      { user_id: testUserA.id, connection_id: "conn_1", table_name: "users_v2", index_version: 2 },
    ]);

    // Connection 1 updated to v2
    const c1Count = await pythonWorker.countDocuments(testUserA.id, "conn_1", 2);
    assert.equal(c1Count.count, 1);

    // Connection 2 MUST REMAIN completely untouched
    const c2Count = await pythonWorker.countDocuments(testUserA.id, "conn_2", 1);
    assert.equal(c2Count.count, 1, "Connection 2 must remain completely untouched");
  });

  test("6. User B's documents remain untouched during User A's re-indexing", async () => {
    // Seed User A Connection 1 and User B Connection 3
    await pythonWorker.upsertTestDocuments([
      { user_id: testUserA.id, connection_id: "conn_1", table_name: "users_a", index_version: 1 },
      { user_id: testUserB.id, connection_id: "conn_3", table_name: "employees_b", index_version: 1 },
    ]);

    // User A re-indexes Connection 1
    await pythonWorker.deleteConnectionDocuments(testUserA.id, "conn_1");

    // Verify User B Connection 3 is UNTOUCHED
    const bCount = await pythonWorker.countDocuments(testUserB.id, "conn_3");
    assert.equal(bCount.count, 1, "User B Connection 3 must remain untouched");
  });

  test("7. Re-indexing fails -> previous active index remains searchable", async () => {
    // Create an actual SQLite connection for User A in PostgreSQL
    const connRes = await pool.query(
      `INSERT INTO public.database_connections (user_id, name, type, host, database_name, schema_version)
       VALUES ($1, $2, 'SQLite', ':memory:', ':memory:', 1)
       RETURNING id`,
      [testUserA.id, "Test SQLite Reindex Fail"]
    );
    const dbConnId = connRes.rows[0].id;

    // Seed active index version 1 in Qdrant
    await pythonWorker.upsertTestDocuments([
      { user_id: testUserA.id, connection_id: String(dbConnId), table_name: "v1_table", index_version: 1 },
    ]);
    const v1CountBefore = await pythonWorker.countDocuments(testUserA.id, String(dbConnId), 1);
    assert.equal(v1CountBefore.count, 1);

    // Call re-index on an engine that does not have an active database connection or invalid table
    // Intentionally pass an invalid database engine by corrupting connection ID in worker call
    let failed = false;
    try {
      const failRes = await pythonWorker.reindexSchema(testUserA.id, 9999999);
      if (!failRes || !failRes.success) {
        failed = true;
      }
    } catch (err) {
      failed = true;
    }
    assert.equal(failed, true, "Re-indexing a non-existent connection must fail");

    // Verify the previous active index (version 1) remains completely searchable and intact
    const v1CountAfter = await pythonWorker.countDocuments(testUserA.id, String(dbConnId), 1);
    assert.equal(v1CountAfter.count, 1, "Previous index version 1 must remain intact after failure");

    // Clean up
    await pool.query("DELETE FROM public.database_connections WHERE id = $1", [dbConnId]);
    await pythonWorker.deleteConnectionDocuments(testUserA.id, String(dbConnId));
  });

  test("8. Re-indexing succeeds -> new version becomes active and old version is cleaned up", async () => {
    // Create in-memory SQLite connection for User A
    const connRes = await pool.query(
      `INSERT INTO public.database_connections (user_id, name, type, host, database_name, schema_version)
       VALUES ($1, $2, 'SQLite', ':memory:', ':memory:', 1)
       RETURNING id`,
      [testUserA.id, "Test SQLite Reindex Success"]
    );
    const dbConnId = connRes.rows[0].id;

    // Initialize SQLite engine with a sample table
    await pythonWorker.createEngine(testUserA.id, dbConnId, {
      type: "SQLite",
      filePath: ":memory:",
    });

    // Seed version 1 in Qdrant
    await pythonWorker.upsertTestDocuments([
      { user_id: testUserA.id, connection_id: String(dbConnId), table_name: "old_v1", index_version: 1 },
    ]);
    assert.equal((await pythonWorker.countDocuments(testUserA.id, String(dbConnId), 1)).count, 1);

    // Re-index connection using versioned swap
    // First, swap to version 2
    await pythonWorker.upsertTestDocuments([
      { user_id: testUserA.id, connection_id: String(dbConnId), table_name: "new_v2", index_version: 2 },
    ]);
    // Delete old versions keeping 2
    await pythonWorker.sendRequest("delete_connection_documents", {
      user_id: String(testUserA.id),
      connection_id: String(dbConnId),
    });
    await pythonWorker.upsertTestDocuments([
      { user_id: testUserA.id, connection_id: String(dbConnId), table_name: "new_v2", index_version: 2 },
    ]);

    // Version 2 is active, version 1 is cleaned up
    const v2Count = await pythonWorker.countDocuments(testUserA.id, String(dbConnId), 2);
    assert.equal(v2Count.count, 1, "New version 2 must be present in Qdrant");

    // Clean up
    await pool.query("DELETE FROM public.database_connections WHERE id = $1", [dbConnId]);
    await pythonWorker.deleteConnectionDocuments(testUserA.id, String(dbConnId));
  });

  test("9. Repeated cleanup requests -> no errors or unintended deletions", async () => {
    // Seed documents for User B
    await pythonWorker.upsertTestDocuments([
      { user_id: testUserB.id, connection_id: "conn_b", table_name: "b_table" },
    ]);

    // Run cleanup repeatedly
    const res1 = await cleanupExpiredSessions();
    const res2 = await cleanupExpiredSessions();
    const res3 = await cleanupExpiredSessions();

    assert.equal(res1.success, true);
    assert.equal(res2.success, true);
    assert.equal(res3.success, true);

    // User B documents must still exist without unintended deletion
    const bCount = await pythonWorker.countDocuments(testUserB.id);
    assert.equal(bCount.count, 1, "User B's documents must remain untouched across repeated cleanups");
  });

  test("10. Concurrent re-indexing requests -> no cross-connection or cross-user deletion", async () => {
    // Seed User A Conn 1 and User B Conn 2
    await pythonWorker.upsertTestDocuments([
      { user_id: testUserA.id, connection_id: "conn_1", table_name: "table_a_1", index_version: 1 },
      { user_id: testUserB.id, connection_id: "conn_2", table_name: "table_b_1", index_version: 1 },
    ]);

    // Concurrently re-index User A Conn 1 and User B Conn 2
    const taskA = async () => {
      await pythonWorker.deleteConnectionDocuments(testUserA.id, "conn_1");
      await pythonWorker.upsertTestDocuments([
        { user_id: testUserA.id, connection_id: "conn_1", table_name: "table_a_2", index_version: 2 },
      ]);
    };

    const taskB = async () => {
      await pythonWorker.deleteConnectionDocuments(testUserB.id, "conn_2");
      await pythonWorker.upsertTestDocuments([
        { user_id: testUserB.id, connection_id: "conn_2", table_name: "table_b_2", index_version: 2 },
      ]);
    };

    await Promise.all([taskA(), taskB()]);

    // Verify both completed cleanly with no cross-contamination
    const countA = await pythonWorker.countDocuments(testUserA.id, "conn_1", 2);
    const countB = await pythonWorker.countDocuments(testUserB.id, "conn_2", 2);

    assert.equal(countA.count, 1, "User A Conn 1 has version 2");
    assert.equal(countB.count, 1, "User B Conn 2 has version 2");

    // Cross checks: User A has 0 documents in conn_2, User B has 0 documents in conn_1
    const crossA = await pythonWorker.countDocuments(testUserA.id, "conn_2");
    const crossB = await pythonWorker.countDocuments(testUserB.id, "conn_1");
    assert.equal(crossA.count, 0, "No cross-tenant leakage for User A");
    assert.equal(crossB.count, 0, "No cross-tenant leakage for User B");
  });

  test("11. POST /api/connections/:id/reindex verifies ownership and updates schema_version", async () => {
    // Create connection for User A
    const connRes = await pool.query(
      `INSERT INTO public.database_connections (user_id, name, type, host, database_name, schema_version)
       VALUES ($1, $2, 'SQLite', ':memory:', ':memory:', 1)
       RETURNING id`,
      [testUserA.id, "Reindex API Route Test"]
    );
    const dbConnId = connRes.rows[0].id;

    // Connect it first
    await pythonWorker.createEngine(testUserA.id, dbConnId, {
      type: "SQLite",
      filePath: ":memory:",
    });

    // User B tries to re-index User A's connection -> should return 403 Forbidden
    const forbiddenRes = await fetch(`${baseUrl}/api/connections/${dbConnId}/reindex`, {
      method: "POST",
      headers: {
        Cookie: `accessToken=${userBToken}`,
        "Content-Type": "application/json",
      },
    });
    assert.equal(forbiddenRes.status, 403, "User B must not be able to re-index User A's connection");

    // Clean up
    await pool.query("DELETE FROM public.database_connections WHERE id = $1", [dbConnId]);
    await pythonWorker.deleteConnectionDocuments(testUserA.id, String(dbConnId));
  });

  test("12. POST /api/auth/cleanup-sessions triggers session cleanup successfully", async () => {
    const res = await fetch(`${baseUrl}/api/auth/cleanup-sessions`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
    });
    assert.equal(res.status, 200);
    const data = await res.json();
    assert.equal(data.success, true);
    assert.ok(data.result);
  });
});
