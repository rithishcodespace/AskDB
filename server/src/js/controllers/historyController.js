const { pool } = require("../configs/database");
const createError = require("http-errors");


// Format relative time string from ISO date

const formatRelativeTime = (date) => {
  if (!date) return "";
  const now = new Date();
  const past = new Date(date);
  const diffMs = now - past;
  const diffSec = Math.floor(diffMs / 1000);
  const diffMin = Math.floor(diffSec / 60);
  const diffHour = Math.floor(diffMin / 60);
  const diffDay = Math.floor(diffHour / 24);

  if (diffSec < 60) return "Just now";
  if (diffMin < 60) return `${diffMin}m ago`;
  if (diffHour < 24) return `${diffHour}h ago`;
  if (diffDay === 1) return "Yesterday";
  if (diffDay < 7) return `${diffDay}d ago`;
  return past.toLocaleDateString();
};

// Fetches query history records from public.query_history
 
const getQueryHistory = async (req, res, next) => {
  try {
    const rawUserId = req.user?.id || req.headers["x-user-id"] || req.query.userId;
    const userId = rawUserId ? parseInt(rawUserId, 10) : null;

    let query = `
      SELECT 
        id, 
        user_id, 
        connection_id, 
        prompt, 
        generated_sql, 
        execution_status, 
        execution_time_ms, 
        row_count, 
        error_message, 
        result_columns, 
        result_preview, 
        is_favorite, 
        created_at 
      FROM public.query_history
      ORDER BY id DESC
    `;
    let params = [];

    if (userId && !isNaN(userId)) {
      query = `
        SELECT 
          id, 
          user_id, 
          connection_id, 
          prompt, 
          generated_sql, 
          execution_status, 
          execution_time_ms, 
          row_count, 
          error_message, 
          result_columns, 
          result_preview, 
          is_favorite, 
          created_at 
        FROM public.query_history 
        WHERE user_id = $1 
        ORDER BY id DESC
      `;
      params = [userId];
    }

    const result = await pool.query(query, params);

    const history = result.rows.map((row) => {
      // Determine columns array
      let columns = [];
      if (Array.isArray(row.result_columns)) {
        columns = row.result_columns;
      } else if (
        Array.isArray(row.result_preview) &&
        row.result_preview.length > 0 &&
        typeof row.result_preview[0] === "object" &&
        !Array.isArray(row.result_preview[0])
      ) {
        columns = Object.keys(row.result_preview[0]);
      }

      // Determine rows array of arrays for direct table rendering
      let rows = [];
      let textResult = null;

      if (typeof row.result_preview === "string") {
        textResult = row.result_preview;
      } else if (
        row.result_preview &&
        typeof row.result_preview === "object" &&
        !Array.isArray(row.result_preview)
      ) {
        if (row.result_preview.text || row.result_preview.message) {
          textResult = String(row.result_preview.text || row.result_preview.message);
        } else {
          textResult = JSON.stringify(row.result_preview, null, 2);
        }
      } else if (Array.isArray(row.result_preview)) {
        if (row.result_preview.length > 0 && Array.isArray(row.result_preview[0])) {
          rows = row.result_preview;
        } else {
          rows = row.result_preview.map((obj) => {
            if (Array.isArray(obj)) return obj;
            if (!obj || typeof obj !== "object") return [String(obj)];
            return columns.map((col) => {
              const val = obj[col];
              return val !== undefined && val !== null ? String(val) : "-";
            });
          });
        }
      }

      return {
        id: row.id,
        dbId: row.id,
        userId: row.user_id,
        user_id: row.user_id,
        connectionId: row.connection_id,
        connection_id: row.connection_id,
        prompt: row.prompt,
        generatedSql: row.generated_sql,
        generated_sql: row.generated_sql,
        sql: row.generated_sql,
        executionStatus: row.execution_status,
        execution_status: row.execution_status,
        status: row.execution_status === "success" ? "Success" : "Failed",
        executionTimeMs: row.execution_time_ms,
        execution_time_ms: row.execution_time_ms,
        latency: row.execution_time_ms ? `${row.execution_time_ms}ms` : "0ms",
        rowCount: row.row_count,
        row_count: row.row_count,
        errorMessage: row.error_message,
        error_message: row.error_message,
        resultColumns: row.result_columns,
        result_columns: row.result_columns,
        columns,
        resultPreview: row.result_preview,
        result_preview: row.result_preview,
        rows,
        textResult,
        text_result: textResult,
        isFavorite: row.is_favorite,
        is_favorite: row.is_favorite,
        createdAt: row.created_at,
        created_at: row.created_at,
        time: formatRelativeTime(row.created_at)
      };
    });

    return res.status(200).json({
      success: true,
      count: history.length,
      history
    });
  } catch (error) {
    next(error);
  }
};

module.exports = {
  getQueryHistory
};

