const { pool } = require("../configs/database");
const { pythonWorker } = require("./pythonWorker.service");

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

/**
 * Executes schema extraction and live catalog refresh for database connections.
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
      try {
        const config = {
          type: conn.type,
          host: conn.host,
          port: conn.port,
          database_name: conn.database_name,
          username: conn.username,
          password: conn.password,
          ssl: conn.ssl,
          pooling: conn.pooling,
          filePath: conn.host,
        };

        // Ensure engine is active in Python worker
        await pythonWorker.createEngine(conn.user_id, conn.id, config).catch(() => null);

        // Run live schema extraction via FastMCP tools
        const schemaRes = await pythonWorker.extractSchema(conn.user_id, conn.id, { enrich: false });
        results.push({
          connectionId: conn.id,
          database: conn.database_name,
          tablesCount: schemaRes?.tables_count ?? (schemaRes?.tables_data || []).length,
          success: Boolean(schemaRes && schemaRes.success !== false),
        });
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

