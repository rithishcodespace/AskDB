const { pool } = require("../configs/database");
const { pythonWorker } = require("./pythonWorker.service");
const { isKafkaEnabled, publishSchemaSyncEvent } = require("./kafkaProducer.service");
const { decryptCredential } = require("../utils/crypto");

let cronTimer = null;
let cronInterval = null;
let isUpdating = false;

/**
 * Calculates milliseconds until the next 12:00:00 (12 o'clock noon).
 */
function getMsUntilNext12() {
  const now = new Date();
  let next12 = new Date(now.getFullYear(), now.getMonth(), now.getDate(), 12, 0, 0, 0);
  if (now.getTime() >= next12.getTime()) {
    next12.setDate(next12.getDate() + 1);
  }
  return next12.getTime() - now.getTime();
}

function isPlaceholderOrInvalidHost(conn) {
  const type = String(conn.type || "").toLowerCase();
  if (type === "sqlite") return false;

  const host = String(conn.host || "").trim().toLowerCase();
  if (!host) return true;
  if (
    host === "example.com" ||
    host.endsWith(".example.com") ||
    host.endsWith(".example.org") ||
    host.endsWith(".internal")
  ) {
    return true;
  }
  if (
    process.env.NODE_ENV === "production" &&
    (host === "localhost" || host === "127.0.0.1" || host === "::1")
  ) {
    return true;
  }
  return false;
}

/**
 * Executes schema extraction and live catalog refresh for active database connections.
 * Triggered automatically once a day at 12:00.
 */
async function runDailySchemaExtraction() {
  if (isUpdating) {
    return { success: true, running: true, message: "Schema cron extraction already in progress" };
  }
  isUpdating = true;

  try {
    // Fetch all database connections
    const res = await pool.query(
      "SELECT id, user_id, type, host, port, database_name, username, password, ssl, pooling FROM public.database_connections ORDER BY updated_at DESC"
    );

    const connections = res.rows || [];
    const results = [];

    for (const conn of connections) {
      if (isPlaceholderOrInvalidHost(conn)) {
        results.push({
          connectionId: conn.id,
          database: conn.database_name,
          success: false,
          skipped: true,
          reason: "Skipped placeholder or local-only host",
        });
        continue;
      }

      try {
        const statusRes = await pythonWorker
          .getConnectionStatus(conn.user_id, conn.id)
          .catch(() => null);
        let isActive = Boolean(
          statusRes?.active || statusRes?.is_active || statusRes?.status === "Active"
        );

        if (!isActive) {
          const config = {
            type: conn.type,
            host: conn.host,
            port: conn.port,
            database_name: conn.database_name,
            username: conn.username,
            password: decryptCredential(conn.password),
            ssl: conn.ssl,
            pooling: conn.pooling,
            filePath: conn.host,
          };

          const createRes = await pythonWorker
            .createEngine(conn.user_id, conn.id, config)
            .catch((err) => ({ success: false, error: err.message }));

          if (!createRes || createRes.success === false) {
            results.push({
              connectionId: conn.id,
              database: conn.database_name,
              success: false,
              skipped: true,
              reason: createRes?.error || "Connection inactive or unreachable",
            });
            continue;
          }
          isActive = true;
        }

        if (!isActive) {
          results.push({
            connectionId: conn.id,
            database: conn.database_name,
            success: false,
            skipped: true,
            reason: "Connection inactive",
          });
          continue;
        }

        if (isKafkaEnabled()) {
          const queueRes = await publishSchemaSyncEvent({
            userId: conn.user_id,
            databaseId: conn.id,
            enrich: false,
            safeSwap: true,
            source: "cron",
          });
          results.push({
            connectionId: conn.id,
            database: conn.database_name,
            queued: true,
            eventId: queueRes.eventId,
            success: true,
          });
        } else {
          // Run live schema extraction via FastMCP tools only when engine is active
          const schemaRes = await pythonWorker.extractSchema(conn.user_id, conn.id, { enrich: false });
          results.push({
            connectionId: conn.id,
            database: conn.database_name,
            tablesCount: schemaRes?.tables_count ?? (schemaRes?.tables_data || []).length,
            success: Boolean(schemaRes && schemaRes.success !== false),
          });
        }
      } catch (connErr) {
        console.warn(`[schemaCron] Failed schema update for connection ${conn.id}:`, connErr.message);
        results.push({
          connectionId: conn.id,
          database: conn.database_name,
          success: false,
          error: connErr.message,
        });
      }
    }

    console.log(`[schemaCron] Daily 12:00 schema extraction finished for ${results.length} connections.`);
    return {
      success: true,
      timestamp: new Date().toISOString(),
      processedCount: results.length,
      results,
    };
  } catch (error) {
    console.error("[schemaCron] Error during daily schema extraction:", error.message);
    throw error;
  } finally {
    isUpdating = false;
  }
}

/**
 * Starts the daily 12:00 cron worker.
 */
function startSchemaCronWorker() {
  if (cronTimer || cronInterval) return;

  const scheduleNext = () => {
    const delay = getMsUntilNext12();
    cronTimer = setTimeout(async () => {
      try {
        await runDailySchemaExtraction();
      } catch (_) {}
      scheduleNext();
    }, delay);
  };

  scheduleNext();

  // Heartbeat check every 60s against machine sleep or drift
  let lastRunDate = null;
  cronInterval = setInterval(async () => {
    const now = new Date();
    const todayStr = `${now.getFullYear()}-${now.getMonth() + 1}-${now.getDate()}`;
    if (now.getHours() === 12 && now.getMinutes() === 0 && lastRunDate !== todayStr) {
      lastRunDate = todayStr;
      try {
        await runDailySchemaExtraction();
      } catch (_) {}
    }
  }, 60000);
}

/**
 * Stops the daily 12:00 cron worker.
 */
function stopSchemaCronWorker() {
  if (cronTimer) {
    clearTimeout(cronTimer);
    cronTimer = null;
  }
  if (cronInterval) {
    clearInterval(cronInterval);
    cronInterval = null;
  }
}

module.exports = {
  runDailySchemaExtraction,
  startSchemaCronWorker,
  stopSchemaCronWorker,
  getMsUntilNext12,
};

