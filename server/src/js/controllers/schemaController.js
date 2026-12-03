const jwt = require("jsonwebtoken");
const { pool } = require("../configs/database");
const { pythonWorker } = require("../services/pythonWorker.service");
const { decryptCredential } = require("../utils/crypto");

const JWT_SECRET =
  process.env.JWT_SECRET || process.env.GOOGLE_CLIENT_SECRET;

/**
 * Resolves user ID from auth middleware, tokens, headers, or guest sessions.
 */
const resolveUserId = async (req) => {
  if (req.user?.id) {
    return req.user.id;
  }

  // Header override
  const headerUserId = req.headers["x-user-id"];
  if (headerUserId) {
    const parsed = parseInt(headerUserId, 10);
    if (!isNaN(parsed)) return parsed;
  }

  // Token from cookie or Authorization header
  const token =
    req.cookies?.accessToken ||
    (req.headers.authorization && req.headers.authorization.startsWith("Bearer ")
      ? req.headers.authorization.split(" ")[1]
      : null);

  if (token) {
    try {
      const decoded = jwt.verify(token, JWT_SECRET);
      if (decoded?.id) return decoded.id;
    } catch (_) {}
  }

  // Guest session ID
  const guestSessionId =
    req.cookies?.guest_session_id || req.headers["x-guest-session-id"];
  if (guestSessionId) {
    const guestEmail = `${guestSessionId}@guest.askdb.ai`;
    try {
      const existing = await pool.query(
        "SELECT id FROM public.users WHERE email = $1",
        [guestEmail]
      );
      if (existing.rows.length > 0) {
        return existing.rows[0].id;
      }
    } catch (_) {}
  }

  // Explicit query / body param
  const explicitId = req.query?.userId || req.query?.user_id || req.body?.userId || req.body?.user_id;
  if (explicitId) {
    const parsed = parseInt(explicitId, 10);
    if (!isNaN(parsed)) return parsed;
  }

  return null;
};

/**
 * GET/POST /api/schema/fetch_schema
 * 
 * Fetches real live database schema and relationships via FastMCP tools:
 * 1. Resolves authenticated user and active database connection.
 * 2. Ensures the SQLAlchemy Engine is active in Python worker.
 * 3. Executes MCP tools: list_tables, get_table_schema, get_foreign_keys, get_table_relationships.
 * 4. Returns structured live schema without any mock or dummy tables.
 */
const fetchSchema = async (req, res, next) => {
  try {
    let userId = await resolveUserId(req);

    let rawConnectionId =
      req.params?.connectionId !== undefined ? req.params.connectionId :
      req.body?.connectionId !== undefined ? req.body.connectionId :
      req.body?.connection_id !== undefined ? req.body.connection_id :
      req.query?.connectionId !== undefined ? req.query.connectionId :
      req.query?.connection_id !== undefined ? req.query.connection_id :
      req.body?.databaseId !== undefined ? req.body.databaseId :
      req.body?.database_id !== undefined ? req.body.database_id :
      null;

    let connectionId = rawConnectionId !== null && rawConnectionId !== undefined
      ? String(rawConnectionId).replace(/^conn-/, "")
      : null;

    let database =
      req.body?.database ||
      req.body?.database_name ||
      req.body?.dbName ||
      req.query?.database ||
      req.query?.database_name ||
      req.query?.dbName ||
      null;

    let type = req.body?.type || req.query?.type || null;
    const schemaName = req.body?.schema || req.query?.schema || null;

    // If connectionId was not provided, look for user's most recent database connection
    if (!connectionId && userId) {
      try {
        const latestConn = await pool.query(
          "SELECT id, type, host, port, database_name, username, password, ssl, pooling FROM public.database_connections WHERE user_id = $1 ORDER BY updated_at DESC, id DESC LIMIT 1",
          [userId]
        );
        if (latestConn.rows.length > 0) {
          connectionId = String(latestConn.rows[0].id);
          if (!database) database = latestConn.rows[0].database_name;
          if (!type) type = latestConn.rows[0].type;
        }
      } catch (_) {}
    }

    let liveSchema = null;
    let connRecord = null;
    let extractionError = null;

    if (connectionId) {
      // 1. Verify connection exists in Postgres and fetch connection parameters
      try {
        let connRes = null;
        if (userId) {
          connRes = await pool.query(
            "SELECT * FROM public.database_connections WHERE id = $1 AND user_id = $2",
            [connectionId, userId]
          );
        }
        if (!connRes || connRes.rows.length === 0) {
          connRes = await pool.query(
            "SELECT * FROM public.database_connections WHERE id = $1",
            [connectionId]
          );
        }
        if (connRes && connRes.rows.length > 0) {
          connRecord = connRes.rows[0];
          userId = userId || connRecord.user_id;
          database = database || connRecord.database_name;
          type = type || connRecord.type;
        }
      } catch (_) {}

      // 2. Ensure engine is registered in Python worker
      let engineActive = false;
      try {
        const statusRes = await pythonWorker.getConnectionStatus(userId, connectionId).catch(() => null);
        if (statusRes?.active || statusRes?.is_active || statusRes?.status === "Active") {
          engineActive = true;
        }
      } catch (_) {}

      if (!engineActive && connRecord) {
        try {
          const config = {
            type: connRecord.type,
            host: connRecord.host,
            port: connRecord.port,
            database_name: connRecord.database_name,
            username: connRecord.username,
            password: decryptCredential(connRecord.password),
            ssl: connRecord.ssl,
            pooling: connRecord.pooling,
            filePath: connRecord.host,
          };
          const createRes = await pythonWorker.createEngine(userId, connectionId, config);
          if (createRes && createRes.success !== false) {
            engineActive = true;
          } else {
            extractionError = createRes?.error || "Failed to initialize database engine.";
          }
        } catch (engineErr) {
          extractionError = engineErr.message;
          console.warn(`[schemaController] Engine ensure notice: ${engineErr.message}`);
        }
      } else if (!engineActive && !connRecord) {
        extractionError = "Active database connection not found. Please reconnect the database.";
      }

      // 3. Extract live schema using AskDB FastMCP inspection tools
      if (engineActive) {
        try {
          const shouldEnrich = req.query?.enrich === "true" || req.body?.enrich === true;
          const mcpSchemaRes = await pythonWorker.extractSchema(userId, connectionId, {
            schemaName,
            enrich: shouldEnrich,
          });
          if (mcpSchemaRes && mcpSchemaRes.success !== false) {
            liveSchema = mcpSchemaRes;
            extractionError = null;
          } else {
            extractionError = mcpSchemaRes?.error || "Schema extraction failed in MCP worker.";
          }
        } catch (mcpErr) {
          extractionError = mcpErr.message;
          console.warn(`[schemaController] MCP live schema extraction notice: ${mcpErr.message}`);
        }
      }
    }

    const tablesData = liveSchema?.tables_data || [];
    const relationships = liveSchema?.relationships || [];
    const tablesCount = liveSchema?.tables_count ?? tablesData.length;

    const outputConnectionId = rawConnectionId !== null && rawConnectionId !== undefined
      ? (typeof rawConnectionId === "string" && rawConnectionId.startsWith("conn-") ? connectionId : rawConnectionId)
      : (connectionId ? parseInt(connectionId, 10) || connectionId : null);

    // Consolidate received payload for backwards compatibility
    const receivedPayload = {
      userId,
      connectionId: outputConnectionId,
      database: liveSchema?.database_name || database,
      type: liveSchema?.database_type || type,
      ...req.query,
      ...req.body
    };

    return res.status(200).json({
      success: true,
      message: liveSchema
        ? "Live database schema retrieved successfully"
        : (extractionError || "Schema request received successfully"),
      error: extractionError,
      data: {
        userId,
        connectionId: outputConnectionId,
        database: liveSchema?.database_name || database,
        type: liveSchema?.database_type || type,
        tables_count: tablesCount,
        tables: tablesData,
        relationships: relationships,
        server_version: liveSchema?.server_version || null,
        schema_name: liveSchema?.schema_name || schemaName || null,
        is_live: Boolean(liveSchema),
        source: liveSchema ? "mcp_tools" : "none",
        error: extractionError,
      },
      tables: tablesData,
      relationships: relationships,
      tables_count: tablesCount,
      receivedPayload
    });
  } catch (error) {
    next(error);
  }
};

module.exports = {
  fetchSchema,
  resolveUserId
};
