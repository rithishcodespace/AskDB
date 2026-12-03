const { pool } = require("../configs/database");
const { pythonWorker } = require("./pythonWorker.service");

let cleanupInterval = null;
let isCleaningUp = false;

/**
 * Identifies expired sessions in public.user_sessions.
 * 
 * Policy:
 * - If a user has expired sessions AND has NO other active sessions remaining,
 *   their associated documents in Qdrant are deleted using a payload filter on user_id,
 *   and their connection pools/engines in EngineManager are disposed.
 * - If a user has at least one other active session (expires_at > NOW()),
 *   their Qdrant documents and connection engines are retained.
 * - Expired session rows are deleted from public.user_sessions.
 * - Idempotent, concurrency-safe, and safe to retry.
 */
async function cleanupExpiredSessions() {
  if (isCleaningUp) {
    return { success: true, running: true, message: "Session cleanup already in progress" };
  }
  isCleaningUp = true;

  try {
    // 1. Identify users with at least one expired session
    const expiredRes = await pool.query(
      "SELECT DISTINCT user_id FROM public.user_sessions WHERE expires_at <= NOW()"
    );

    if (expiredRes.rows.length === 0) {
      return {
        success: true,
        processedUsers: 0,
        purgedUsers: [],
        retainedUsers: [],
        deletedSessions: 0,
      };
    }

    const candidateUserIds = expiredRes.rows.map((r) => r.user_id);
    const fullyExpiredUserIds = [];
    const retainedUserIds = [];

    // 2. Check each candidate user for any remaining active sessions (expires_at > NOW())
    for (const userId of candidateUserIds) {
      const activeRes = await pool.query(
        "SELECT COUNT(*) AS active_count FROM public.user_sessions WHERE user_id = $1 AND expires_at > NOW()",
        [userId]
      );
      const activeCount = parseInt(activeRes.rows[0].active_count, 10);

      if (activeCount === 0) {
        fullyExpiredUserIds.push(userId);
      } else {
        retainedUserIds.push(userId);
      }
    }

    // 3. For users with NO active sessions remaining:
    // Delete their documents from Qdrant and dispose their connection engines concurrently
    // so an unreachable vector store never stalls session cleanup or DB engine disposal.
    await Promise.allSettled(
      fullyExpiredUserIds.map(async (userId) => {
        const [docResult, engResult] = await Promise.allSettled([
          pythonWorker.deleteUserDocuments(userId, 12000),
          pythonWorker.removeUserEngines(userId),
        ]);

        if (docResult.status === "rejected") {
          console.warn(
            `[sessionCleanup] Qdrant cleanup notice for user ${userId}: ${docResult.reason?.message || docResult.reason}`
          );
        }
        if (engResult.status === "rejected") {
          console.error(
            `[sessionCleanup] Error disposing engines for user ${userId}:`,
            engResult.reason?.message || engResult.reason
          );
        }
      })
    );

    // 4. Remove all expired session records from the database
    const deleteRes = await pool.query(
      "DELETE FROM public.user_sessions WHERE expires_at <= NOW()"
    );

    return {
      success: true,
      processedUsers: candidateUserIds.length,
      purgedUsers: fullyExpiredUserIds,
      retainedUsers: retainedUserIds,
      deletedSessions: deleteRes.rowCount,
    };
  } catch (error) {
    console.error("[sessionCleanup] Error during session cleanup:", error.message);
    throw error;
  } finally {
    isCleaningUp = false;
  }
}

/**
 * Starts the periodic background worker to clean up expired sessions.
 */
function startSessionCleanupWorker(intervalMs = 60000) {
  if (cleanupInterval) return;

  // Run initial pass non-blockingly
  cleanupExpiredSessions().catch((err) => {
    console.warn("[sessionCleanup] Initial pass notice:", err.message);
  });

  cleanupInterval = setInterval(() => {
    cleanupExpiredSessions().catch((err) => {
      console.warn("[sessionCleanup] Scheduled cleanup run notice:", err.message);
    });
  }, intervalMs);

  if (cleanupInterval.unref) {
    cleanupInterval.unref();
  }
}

/**
 * Stops the periodic background cleanup worker.
 */
function stopSessionCleanupWorker() {
  if (cleanupInterval) {
    clearInterval(cleanupInterval);
    cleanupInterval = null;
  }
}

module.exports = {
  cleanupExpiredSessions,
  startSessionCleanupWorker,
  stopSessionCleanupWorker,
};

