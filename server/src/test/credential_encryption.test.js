const { test, describe, before, after } = require("node:test");
const assert = require("node:assert/strict");
const express = require("express");
const cookieParser = require("cookie-parser");
const {
  ENCRYPTED_PREFIX,
  isEncryptedCredential,
  encryptCredential,
  decryptCredential,
} = require("../js/utils/crypto");
const { pool, migratePlaintextConnectionCredentials } = require("../js/configs/database");
const connectionRoutes = require("../js/routes/connectionRoutes");
const { pythonWorker } = require("../js/services/pythonWorker.service");

describe("Credential Encryption, Reconnection & Isolation Tests", () => {
  let app;
  let server;
  let baseUrl;
  let origTestConnection;
  let origCreateEngine;
  let origIngestSchema;
  let origDeleteConnectionDocs;
  const createdIds = [];
  const createdUserIds = [];

  before(async () => {
    process.env.TOKEN_ENCRYPTION_KEY =
      process.env.TOKEN_ENCRYPTION_KEY ||
      "0123456789abcdef0123456789abcdef0123456789abcdef0123456789abcdef";

    origTestConnection = pythonWorker.testConnection.bind(pythonWorker);
    origCreateEngine = pythonWorker.createEngine.bind(pythonWorker);
    origIngestSchema = pythonWorker.ingestSchema.bind(pythonWorker);
    origDeleteConnectionDocs = pythonWorker.deleteConnectionDocuments.bind(pythonWorker);

    pythonWorker.testConnection = async () => ({ success: true, latency_ms: 2 });
    pythonWorker.ingestSchema = async () => ({ success: true, active_version: 1 });
    pythonWorker.deleteConnectionDocuments = async () => ({ deleted: true });

    app = express();
    app.use(express.json());
    app.use(cookieParser());
    app.use("/api/connections", connectionRoutes);

    await new Promise((resolve) => {
      server = app.listen(0, "127.0.0.1", () => {
        baseUrl = `http://127.0.0.1:${server.address().port}`;
        resolve();
      });
    });
  });

  after(async () => {
    pythonWorker.testConnection = origTestConnection;
    pythonWorker.createEngine = origCreateEngine;
    pythonWorker.ingestSchema = origIngestSchema;
    pythonWorker.deleteConnectionDocuments = origDeleteConnectionDocs;

    for (const id of createdIds) {
      await pool.query("DELETE FROM public.database_connections WHERE id = $1", [id]).catch(() => {});
    }
    for (const uid of createdUserIds) {
      await pool.query("DELETE FROM public.users WHERE id = $1", [uid]).catch(() => {});
    }
    if (server) {
      await new Promise((resolve) => server.close(resolve));
    }
    await pool.end();
  });

  test("1. AES-256-GCM utility encrypts with unique IVs, detects tampering, and is idempotent", () => {
    const secret = "Super$ecretDBPass!2026";
    const enc1 = encryptCredential(secret);
    const enc2 = encryptCredential(secret);

    assert.ok(isEncryptedCredential(enc1));
    assert.ok(enc1.startsWith(ENCRYPTED_PREFIX));
    assert.notEqual(enc1, enc2, "Each encryption must use a fresh random IV");
    assert.notEqual(enc1, secret);
    assert.equal(encryptCredential(enc1), enc1, "Already-encrypted value must not double-encrypt");
    assert.equal(decryptCredential(enc1), secret);
    assert.equal(decryptCredential(""), "");
    assert.equal(decryptCredential(null), null);
    assert.equal(decryptCredential("legacy-plaintext"), "legacy-plaintext");

    // Tampered ciphertext must fail authentication tag verification
    const tampered = enc1.slice(0, -2) + (enc1.endsWith("AA") ? "BB" : "AA");
    assert.throws(() => decryptCredential(tampered));
  });

  test("2. Create Connection encrypts password at rest and never exposes it in API responses", async () => {
    const guestId = `enc-test-${Date.now()}`;
    const res = await fetch(`${baseUrl}/api/connections/create`, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        "x-guest-session-id": guestId,
      },
      body: JSON.stringify({
        name: "Encrypted Prod PG",
        type: "PostgreSQL",
        host: "pg.internal.local",
        port: 5432,
        database: "orders_db",
        username: "svc_user",
        password: "MyVerySecretPassword#99",
      }),
    });

    assert.equal(res.status, 201);
    const body = await res.json();
    assert.equal(body.success, true);
    assert.equal(body.connection.password, undefined);
    assert.equal(body.connection.hasPassword, true);

    const dbId = body.connection.dbId;
    createdIds.push(dbId);
    createdUserIds.push(body.connection.userId);

    // Inspect raw database row directly
    const rawRow = await pool.query("SELECT password FROM public.database_connections WHERE id = $1", [dbId]);
    assert.equal(rawRow.rows.length, 1);
    const storedPassword = rawRow.rows[0].password;
    assert.ok(isEncryptedCredential(storedPassword));
    assert.ok(!storedPassword.includes("MyVerySecretPassword#99"));
    assert.equal(decryptCredential(storedPassword), "MyVerySecretPassword#99");

    // Verify GET /my_connections never exposes password
    const listRes = await fetch(`${baseUrl}/api/connections/my_connections`, {
      headers: { "x-guest-session-id": guestId },
    });
    assert.equal(listRes.status, 200);
    const listBody = await listRes.json();
    const found = listBody.connections.find((c) => c.dbId === dbId);
    assert.ok(found);
    assert.equal(found.password, undefined);
    assert.equal(found.hasPassword, true);
  });

  test("3. Reconnect decrypts stored credentials on backend without re-entering password and enforces ownership", async () => {
    const ownerGuest = `enc-owner-${Date.now()}`;
    const otherGuest = `enc-other-${Date.now()}`;

    const createRes = await fetch(`${baseUrl}/api/connections/create`, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        "x-guest-session-id": ownerGuest,
      },
      body: JSON.stringify({
        name: "Reconnectable DB",
        type: "MySQL",
        host: "mysql.internal.local",
        port: 3306,
        database: "shop_db",
        username: "shop_user",
        password: "ReconnectSecret!42",
      }),
    });
    const created = await createRes.json();
    const dbId = created.connection.dbId;
    createdIds.push(dbId);
    createdUserIds.push(created.connection.userId);

    let capturedConfig = null;
    pythonWorker.createEngine = async (_uid, _cid, cfg) => {
      capturedConfig = cfg;
      return { success: true, latency_ms: 3, driver: "pymysql" };
    };

    // Other user must be rejected with 403 before decryption or createEngine
    const forbiddenRes = await fetch(`${baseUrl}/api/connections/${dbId}/connect`, {
      method: "POST",
      headers: { "x-guest-session-id": otherGuest },
    });
    assert.equal(forbiddenRes.status, 403);
    assert.equal(capturedConfig, null);

    // Track other guest user for cleanup
    const otherUserRow = await pool.query("SELECT id FROM public.users WHERE email = $1", [
      `${otherGuest}@guest.askdb.ai`,
    ]);
    if (otherUserRow.rows[0]) createdUserIds.push(otherUserRow.rows[0].id);

    // Owner reconnects without sending password in request body
    const connectRes = await fetch(`${baseUrl}/api/connections/${dbId}/connect`, {
      method: "POST",
      headers: { "x-guest-session-id": ownerGuest },
    });
    assert.equal(connectRes.status, 200);
    const connectBody = await connectRes.json();
    assert.equal(connectBody.success, true);
    assert.equal(connectBody.connection.password, undefined);
    assert.equal(connectBody.connection.hasPassword, true);
    assert.ok(capturedConfig, "createEngine must receive decrypted config");
    assert.equal(capturedConfig.password, "ReconnectSecret!42");
  });

  test("4. Migration encrypts legacy plaintext credentials in-place while preserving IDs", async () => {
    const guestId = `enc-migrate-${Date.now()}`;
    const uRes = await pool.query("INSERT INTO public.users (email, name) VALUES ($1, $2) RETURNING id", [
      `${guestId}@guest.askdb.ai`,
      "Migrate User",
    ]);
    const userId = uRes.rows[0].id;
    createdUserIds.push(userId);

    const ins = await pool.query(
      `INSERT INTO public.database_connections (user_id, name, type, host, port, database_name, username, password, ssl, pooling)
       VALUES ($1, 'Legacy Conn', 'PostgreSQL', 'legacy.local', '5432', 'legacydb', 'leguser', 'LegacyPlaintext99', true, true)
       RETURNING id`,
      [userId]
    );
    const connId = ins.rows[0].id;
    createdIds.push(connId);

    const mig1 = await migratePlaintextConnectionCredentials(pool);
    assert.ok(mig1.migrated >= 1);

    const rowAfter = await pool.query("SELECT id, password FROM public.database_connections WHERE id = $1", [connId]);
    assert.equal(rowAfter.rows[0].id, connId);
    assert.ok(isEncryptedCredential(rowAfter.rows[0].password));
    assert.equal(decryptCredential(rowAfter.rows[0].password), "LegacyPlaintext99");

    // Second migration pass is idempotent
    const mig2 = await migratePlaintextConnectionCredentials(pool);
    assert.equal(mig2.migrated, 0);
  });
});

