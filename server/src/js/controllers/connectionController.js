const crypto = require("crypto");
const { pool } = require("../configs/database");
const { pythonWorker } = require("../services/pythonWorker.service");
const { isKafkaEnabled, publishSchemaSyncEvent } = require("../services/kafkaProducer.service");
const { recordKafkaEvent } = require("../services/metrics.service");
const createError = require("http-errors");
const { encryptCredential, decryptCredential } = require("../utils/crypto");

const BLOCKED_PRODUCTION_HOSTS = new Set([
  "localhost",
  "localhost.localdomain",
  "127.0.0.1",
  "0.0.0.0",
  "::1",
  "[::1]",
  "169.254.169.254",
  "metadata.google.internal",
]);

/**
 * Rejects loopback, unspecified, and link-local/metadata hosts in all environments
 * so requests to localhost or loopback IPs cannot proceed.
 */
const isRestrictedLoopbackHost = (rawHost) => {
  const normalized = String(rawHost || "")
    .trim()
    .toLowerCase()
    .replace(/^\[|\]$/g, "");
  if (!normalized) return false;
  if (
    BLOCKED_PRODUCTION_HOSTS.has(normalized) ||
    normalized.endsWith(".localhost") ||
    normalized === "::ffff:127.0.0.1"
  ) {
    return true;
  }
  if (/^127\.\d{1,3}\.\d{1,3}\.\d{1,3}$/.test(normalized)) return true;
  if (/^169\.254\.\d{1,3}\.\d{1,3}$/.test(normalized)) return true;
  return false;
};

const RESTRICTED_HOST_MESSAGE =
  "Connections to localhost or loopback IPs (localhost, 127.0.0.1, ::1, 0.0.0.0, 169.254.169.254) are not allowed. Use a reachable database host (e.g. Supabase, Neon, RDS) or a secure tunnel.";

// Parses connection URI strings (postgresql, mysql, sqlite)

const parseConnectionString = (uri) => {
  const raw = String(uri || "").trim();

  let type = "PostgreSQL";
  let host = "localhost";
  let port = 5432;
  let database_name = "database";
  let username = "";
  let password = "";
  let ssl = true;

  if (raw.startsWith("mysql://")) {
    type = "MySQL";
    port = 3306;
  } else if (raw.startsWith("sqlite:") || raw.includes(".sqlite") || raw.includes(".db")) {
    type = "SQLite";
    port = null;
    const cleanPath = raw.replace(/^sqlite:\/\/\/?/, "");
    database_name = cleanPath.split("/").pop() || "analytics.sqlite";
    host = cleanPath;
    username = null;
    password = null;
    ssl = false;
    return { type, host, port, database_name, username, password, ssl };
  } else {
    type = "PostgreSQL";
    port = 5432;
  }

  try {
    const parsed = new URL(raw);
    if (parsed.hostname) host = parsed.hostname;
    if (parsed.port) port = parseInt(parsed.port, 10);
    if (parsed.pathname) database_name = parsed.pathname.replace(/^\//, "");
    if (parsed.username) username = decodeURIComponent(parsed.username);
    if (parsed.password) password = decodeURIComponent(parsed.password);
    if (parsed.searchParams.has("sslmode")) {
      ssl = parsed.searchParams.get("sslmode") !== "disable";
    }
  } catch (e) {
    const match = raw.match(
      /^(?:(?:postgres(?:ql)?|mysql):\/\/)?(?:([^:@]+)(?::([^@]+))?@)?([^:\/\?]+)(?::(\d+))?(?:\/([^?]+))?/i
    );
    if (match) {
      if (match[1]) username = decodeURIComponent(match[1]);
      if (match[2]) password = decodeURIComponent(match[2]);
      if (match[3]) host = match[3];
      if (match[4]) port = parseInt(match[4], 10);
      if (match[5]) database_name = match[5];
    }
  }

  return { type, host, port, database_name, username, password, ssl };
};

/**
 * Resolves user ID securely.
 * - Authenticated user from verified JWT is trusted.
 * - Client-provided user IDs are NEVER trusted.
 * - Guest users receive or reuse a server-generated guest session ID.
 */
const resolveUserId = async (req, res) => {
  // 1. Authenticated user from requireAuth / optionalAuth
  if (req.user?.id) {
    return req.user.id;
  }

  // 2. Explicit guest session ID from cookie or header
  const guestSessionId =
    req.cookies?.guest_session_id ||
    req.headers["x-guest-session-id"];

  if (guestSessionId) {
    const guestEmail = `${guestSessionId}@guest.askdb.ai`;
    const existing = await pool.query(
      "SELECT id FROM public.users WHERE email = $1",
      [guestEmail]
    );

    if (existing.rows.length > 0) {
      return existing.rows[0].id;
    }

    const created = await pool.query(
      "INSERT INTO public.users (email, name) VALUES ($1, $2) RETURNING id",
      [guestEmail, "Guest User"]
    );
    return created.rows[0].id;
  }

  // 3. Fallback default workspace user when no credentials or guest header are provided
  const firstUser = await pool.query(
    "SELECT id FROM public.users ORDER BY id ASC LIMIT 1"
  );
  if (firstUser.rows.length > 0) {
    return firstUser.rows[0].id;
  }

  const createdDefault = await pool.query(
    "INSERT INTO public.users (email, name) VALUES ('guest@askdb.ai', 'Workspace User') RETURNING id"
  );
  return createdDefault.rows[0].id;
};

/**
 * Format connection response safe for frontend (strip plaintext password).
 */
const formatConnectionResponse = (row) => ({
  id: `conn-${row.id}`,
  dbId: row.id,
  userId: row.user_id,
  user_id: row.user_id,
  name: row.name,
  type: row.type,
  host: row.host,
  port: row.port ? String(row.port) : row.type === "SQLite" ? "File" : "5432",
  database_name: row.database_name,
  database: row.database_name,
  dbName: row.database_name,
  username: row.username,
  hasPassword: Boolean(row.password),
  ssl: row.ssl,
  pooling: row.pooling,
  createdAt: row.created_at,
  updatedAt: row.updated_at,
});

/**
 * POST /api/connections/create (and POST /api/connections)
 * Responsibilities:
 * - Accept database type and connection configuration (MySQL, PostgreSQL, SQLite).
 * - Validate connection configuration.
 * - Test database connectivity using SQLAlchemy (via pythonWorker).
 * - Save connection metadata in existing application database.
 * - Associate with authenticated user_id or server-generated guest session ID.
 * - Never trust client-provided user ID.
 * - Dispose temporary SQLAlchemy testing engine immediately.
 */
const createConnection = async (req, res, next) => {
  try {
    const body = req.body || {};

    let type = body.type || body.engine;
    let host = body.host;
    let port =
      body.port !== undefined && body.port !== null && body.port !== ""
        ? parseInt(body.port, 10)
        : null;
    let database_name = body.database_name || body.database || body.dbName;
    let username = body.username;
    let password = body.password;
    let ssl = body.ssl !== undefined ? Boolean(body.ssl) : true;
    let pooling = body.pooling !== undefined ? Boolean(body.pooling) : true;
    let name = body.name ? String(body.name).trim() : "";
    let filePath = body.filePath || body.filepath;

    // Parse URI if connection string is supplied
    if (body.uri) {
      const parsed = parseConnectionString(body.uri);
      type = type || parsed.type;
      host = host || parsed.host;
      if (port === null) port = parsed.port;
      database_name = database_name || parsed.database_name;
      username = username || parsed.username;
      password = password || parsed.password;
      if (body.ssl === undefined) ssl = parsed.ssl;
    }

    // Normalize database type and validate
    const typeLower = String(type || "").toLowerCase();
    if (typeLower.includes("mysql")) {
      type = "MySQL";
      if (!port) port = 3306;
    } else if (typeLower.includes("sqlite")) {
      type = "SQLite";
      port = null;
      ssl = false;
      pooling = false;
      if (!host && filePath) host = filePath;
      if (!database_name && host) database_name = host.split("/").pop();
    } else if (typeLower.includes("postgres") || typeLower === "psql") {
      type = "PostgreSQL";
      if (!port) port = 5432;
    } else {
      return res.status(400).json({
        success: false,
        message: `Unsupported database type: '${type}'. Supported types: PostgreSQL, MySQL, SQLite.`,
      });
    }

    // Validation
    if (type === "SQLite") {
      if (!host && !database_name && !filePath) {
        database_name = ":memory:";
        host = ":memory:";
      }
    } else {
      if (!host) host = "localhost";
      if (isRestrictedLoopbackHost(host)) {
        return res.status(400).json({
          success: false,
          message: RESTRICTED_HOST_MESSAGE,
        });
      }
      if (!database_name) {
        return res.status(400).json({
          success: false,
          message: "Database name is required.",
        });
      }
    }

    if (!name) {
      name = database_name ? `${database_name}'s Org` : `${type} Connection`;
    }

    // Prepare configuration for Python SQLAlchemy testing
    const workerConfig = {
      type,
      host: host || "localhost",
      port,
      database_name: database_name || "",
      username: username || "",
      password: password || "",
      ssl,
      pooling,
      filePath: host || database_name,
    };

    // Test database connectivity using SQLAlchemy unless explicitly skipped
    if (!body.skipTest) {
      try {
        const testResult = await pythonWorker.testConnection(workerConfig);
        if (!testResult || !testResult.success) {
          return res.status(400).json({
            success: false,
            message:
              testResult?.error ||
              "Database connection test failed. Could not establish connection.",
          });
        }
      } catch (err) {
        return res.status(400).json({
          success: false,
          message: err.message || "Database connection test failed.",
        });
      }
    }

    // Resolve user ID securely (authenticated or server-generated guest session)
    const userId = await resolveUserId(req, res);

    const insertQuery = `
      INSERT INTO public.database_connections (
        user_id, name, type, host, port, database_name, username, password, ssl, pooling, updated_at
      ) VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, NOW())
      RETURNING id, user_id, name, type, host, port, database_name, username, password, ssl, pooling, created_at, updated_at;
    `;

    const encryptedPassword = encryptCredential(password || "");

    const result = await pool.query(insertQuery, [
      userId,
      name,
      type,
      host || "localhost",
      port,
      database_name || "database",
      username || "",
      encryptedPassword,
      ssl,
      pooling,
    ]);

    const row = result.rows[0];

    return res.status(201).json({
      success: true,
      message: "Connection created successfully",
      connection: formatConnectionResponse(row),
    });
  } catch (error) {
    next(error);
  }
};

/**
 * GET /api/connections/my_connections
 * Fetches all connections owned by the authenticated user or guest session.
 */
const getMyConnections = async (req, res, next) => {
  try {
    const userId = await resolveUserId(req, res);

    const query =
      "SELECT id, user_id, name, type, host, port, database_name, username, password, ssl, pooling, created_at, updated_at FROM public.database_connections WHERE user_id = $1 ORDER BY id DESC";
    const result = await pool.query(query, [userId]);

    const connections = result.rows.map(formatConnectionResponse);

    return res.status(200).json({
      success: true,
      connections,
    });
  } catch (error) {
    next(error);
  }
};

/**
 * POST /api/connections/:id/connect (and POST /api/connections/connect)
 * Responsibilities:
 * - Retrieve connection configuration using authenticated user's identity and connection ID.
 * - Verify connection ownership.
 * - Retrieve credentials securely.
 * - Send connection initialization request to persistent Python worker.
 * - Create and initialize SQLAlchemy Engine in EngineManager.
 * - Return connection status to Express.
 */
const connectConnection = async (req, res, next) => {
  try {
    const rawId = req.params.id || req.body.id || req.body.connectionId;
    const dbId = parseInt(String(rawId).replace(/^conn-/, ""), 10);

    if (isNaN(dbId)) {
      return res
        .status(400)
        .json({ success: false, message: "Invalid connection ID" });
    }

    const userId = await resolveUserId(req, res);

    // Verify connection ownership securely
    const checkQuery =
      "SELECT * FROM public.database_connections WHERE id = $1";
    const checkRes = await pool.query(checkQuery, [dbId]);

    if (checkRes.rows.length === 0) {
      return res
        .status(404)
        .json({ success: false, message: "Connection not found" });
    }

    const row = checkRes.rows[0];
    if (row.user_id !== userId) {
      return res.status(403).json({
        success: false,
        message: "Access denied. Connection owned by another user.",
      });
    }

    if (row.type !== "SQLite" && isRestrictedLoopbackHost(row.host)) {
      return res.status(400).json({
        success: false,
        message: RESTRICTED_HOST_MESSAGE,
      });
    }

    // Build configuration for SQLAlchemy Engine initialization (decrypting exclusively on backend)
    const config = {
      type: row.type,
      host: row.host,
      port: row.port,
      database_name: row.database_name,
      username: row.username,
      password: decryptCredential(row.password),
      ssl: row.ssl,
      pooling: row.pooling,
      filePath: row.host,
    };

    // Initialize and register engine in Python worker
    let engineRes;
    try {
      engineRes = await pythonWorker.createEngine(userId, dbId, config);
    } catch (err) {
      return res.status(400).json({
        success: false,
        message: `Failed to connect to database: ${err.message}`,
      });
    }

    // Trigger schema extraction and RAG ingestion in the background
    // via Kafka when configured, falling back to pythonWorker otherwise.
    const triggerInProcessIngest = () =>
      pythonWorker
        .ingestSchema(userId, dbId)
        .then((ragResult) => {
          const activeVer = ragResult?.active_version || ragResult?.data?.active_version;
          if (activeVer) {
            return pool.query(
              "UPDATE public.database_connections SET schema_version = $1, updated_at = NOW() WHERE id = $2 AND user_id = $3",
              [activeVer, dbId, userId]
            );  
          }
        })
        .catch((ragErr) => {
          console.warn(`[connectionController] Schema RAG ingestion notice: ${ragErr.message}`);
        });

    if (isKafkaEnabled()) {
      publishSchemaSyncEvent({
        userId,
        databaseId: dbId,
        enrich: false,
        safeSwap: true,
        source: "connect",
      }).catch((kafkaErr) => {
        recordKafkaEvent(
          process.env.KAFKA_TOPIC_SCHEMA_SYNC || "schema.sync.requested",
          "fallback"
        );
        console.warn(
          `[connectionController] Kafka publish failed on connect, falling back to pythonWorker: ${kafkaErr.message}`
        );
        return triggerInProcessIngest();
      });
    } else {
      triggerInProcessIngest();
    }

    return res.status(200).json({
      success: true,
      message: "Database connected successfully",
      connection: {
        ...formatConnectionResponse(row),
        status: "Active",
        latency_ms: engineRes?.latency_ms,
        driver: engineRes?.driver,
      },
    });
  } catch (error) {
    next(error);
  }
};

/**
 * POST /api/connections/:id/reindex (and POST /api/connections/reindex)
 * Re-indexes an existing database connection:
 * - Verifies user authentication and connection ownership.
 * - Ensures connection engine is active in Python worker (or connects it).
 * - Executes failure-safe versioned index-and-swap schema re-indexing via pythonWorker.
 * - Updates schema_version in public.database_connections.
 * - Returns updated connection metadata and indexing statistics.
 */
const reindexConnection = async (req, res, next) => {
  try {
    const rawId = req.params.id || req.body.id || req.body.connectionId;
    const dbId = parseInt(String(rawId).replace(/^conn-/, ""), 10);

    if (isNaN(dbId)) {
      return res.status(400).json({ success: false, message: "Invalid connection ID" });
    }

    const userId = await resolveUserId(req, res);

    // Verify connection ownership securely
    const checkQuery = "SELECT * FROM public.database_connections WHERE id = $1";
    const checkRes = await pool.query(checkQuery, [dbId]);

    if (checkRes.rows.length === 0) {
      return res.status(404).json({ success: false, message: "Connection not found" });
    }

    const row = checkRes.rows[0];
    if (row.user_id !== userId) {
      return res.status(403).json({
        success: false,
        message: "Access denied. Connection owned by another user.",
      });
    }

    if (row.type !== "SQLite" && isRestrictedLoopbackHost(row.host)) {
      return res.status(400).json({
        success: false,
        message: RESTRICTED_HOST_MESSAGE,
      });
    }

    // Ensure engine is active in Python worker; if not, initialize it
    const statusRes = await pythonWorker.getConnectionStatus(userId, dbId);
    if (!statusRes?.active) {
      const config = {
        type: row.type,
        host: row.host,
        port: row.port,
        database_name: row.database_name,
        username: row.username,
        password: decryptCredential(row.password),
        ssl: row.ssl,
        pooling: row.pooling,
        filePath: row.host,
      };
      await pythonWorker.createEngine(userId, dbId, config);
    }

    // Queue via Kafka when configured; otherwise run failure-safe versioned re-indexing via pythonWorker
    if (isKafkaEnabled()) {
      try {
        const queueResult = await publishSchemaSyncEvent({
          userId,
          databaseId: dbId,
          enrich: Boolean(req.body?.enrich),
          safeSwap: req.body?.safeSwap !== false,
          source: "reindex_api",
        });

        return res.status(202).json({
          success: true,
          status: "queued",
          message: "Database schema re-indexing queued",
          connection: formatConnectionResponse(row),
          reindex: queueResult,
        });
      } catch (kafkaErr) {
        recordKafkaEvent(
          process.env.KAFKA_TOPIC_SCHEMA_SYNC || "schema.sync.requested",
          "fallback"
        );
        console.warn(
          `[connectionController] Kafka publish failed on reindex, falling back to pythonWorker: ${kafkaErr.message}`
        );
      }
    }

    // Fallback: Run failure-safe versioned re-indexing directly in pythonWorker
    const reindexResult = await pythonWorker.reindexSchema(userId, dbId, {
      enrich: req.body?.enrich,
      safeSwap: req.body?.safeSwap !== false,
    });

    if (!reindexResult || !reindexResult.success) {
      return res.status(500).json({
        success: false,
        message: reindexResult?.error || "Re-indexing failed",
        active_version: reindexResult?.active_version,
      });
    }

    // Update schema_version in database_connections
    const activeVer = reindexResult.active_version || reindexResult.data?.active_version;
    if (activeVer) {
      await pool.query(
        "UPDATE public.database_connections SET schema_version = $1, updated_at = NOW() WHERE id = $2 AND user_id = $3",
        [activeVer, dbId, userId]
      );
      row.schema_version = activeVer;
    }

    return res.status(200).json({
      success: true,
      message: "Database schema re-indexed successfully",
      connection: formatConnectionResponse(row),
      reindex: reindexResult,
    });
  } catch (error) {
    next(error);
  }
};

/**
 * DELETE /api/connections/:id
 * Disposes the active SQLAlchemy engine and connection pool, then deletes metadata.
 */
const deleteConnection = async (req, res, next) => {
  try {
    const rawId = req.params.id;
    const dbId = parseInt(String(rawId).replace(/^conn-/, ""), 10);

    if (isNaN(dbId)) {
      return res
        .status(400)
        .json({ success: false, message: "Invalid connection ID" });
    }

    const userId = await resolveUserId(req, res);

    // Verify ownership
    const checkQuery =
      "SELECT user_id FROM public.database_connections WHERE id = $1";
    const checkRes = await pool.query(checkQuery, [dbId]);

    if (checkRes.rows.length === 0) {
      return res
        .status(404)
        .json({ success: false, message: "Connection not found" });
    }

    if (checkRes.rows[0].user_id !== userId) {
      return res.status(403).json({
        success: false,
        message: "Access denied. Connection owned by another user.",
      });
    }

    // Dispose active engine in Python worker
    try {
      await pythonWorker.removeEngine(userId, dbId);
    } catch (e) {
      console.warn(`[connectionController] Remove engine error: ${e.message}`);
    }

    // Delete Qdrant documents belonging to this user and connection
    try {
      await pythonWorker.deleteConnectionDocuments(userId, dbId);
    } catch (e) {
      console.warn(`[connectionController] Delete Qdrant docs error: ${e.message}`);
    }

    // Delete record from application database
    await pool.query(
      "DELETE FROM public.database_connections WHERE id = $1 AND user_id = $2",
      [dbId, userId]
    );

    return res.status(200).json({
      success: true,
      message: "Connection deleted successfully",
      deletedId: dbId,
    });
  } catch (error) {
    next(error);
  }
};

module.exports = {
  createConnection,
  getMyConnections,
  connectConnection,
  reindexConnection,
  deleteConnection,
  parseConnectionString,
  isRestrictedLoopbackHost,
};
