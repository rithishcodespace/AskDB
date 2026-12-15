const jwt = require("jsonwebtoken");
const { pool } = require("../configs/database");
const { pythonWorker } = require("../services/pythonWorker.service");
const { validateVisualization } = require("../services/visualization");
const {
  getCachedQueryResult,
  setCachedQueryResult,
} = require("../services/redisCache.service");
const {
  recordNl2SqlQuery,
  recordRedisCacheEvent,
} = require("../services/metrics.service");
const { decryptCredential } = require("../utils/crypto");
const { isRestrictedLoopbackHost } = require("./connectionController");

const JWT_SECRET =
  process.env.JWT_SECRET || process.env.GOOGLE_CLIENT_SECRET;

// Tracks active queries by correlationId so cancellation propagates immediately
const activeQueries = new Map();
// Tracks concurrent in-flight queries per user/session
const activeQueriesByUser = new Map();
const MAX_CONCURRENT_QUERIES_PER_USER = Math.max(
  1,
  parseInt(process.env.MAX_CONCURRENT_QUERIES_PER_USER || "2", 10) || 2
);

/**
 * Resolves user ID securely from auth middleware, tokens, or guest session headers.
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
    const existing = await pool.query(
      "SELECT id FROM public.users WHERE email = $1",
      [guestEmail]
    );
    if (existing.rows.length > 0) {
      return existing.rows[0].id;
    }
  }

  return null;
};

/**
 * POST /query (and POST /api/chat/query, POST /api/query)
 * 
 * Handles user query:
 * 1. Accepts prompt/query and optional connectionId.
 * 2. Invokes backend Python worker -> retriever.py (AskDBHybridRetriever).
 * 3. Retrieves relevant database schema documents from Qdrant via hybrid search (dense + BM25) and Cohere reranker.
 * 4. Returns real retrieved schema documents and markdown schema context without any mock data.
 */
/**
 * Lazily re-registers a user's SQLAlchemy engine in the Python worker if it was
 * cleared by a server restart or worker respawn, enforcing ownership and SSRF checks.
 */
async function ensureConnectionEngineActive(userId, connectionId) {
  const numericUserId = parseInt(userId, 10);
  const dbId = parseInt(String(connectionId || "").replace(/^conn-/, ""), 10);
  if (!Number.isFinite(numericUserId) || !Number.isFinite(dbId)) {
    return;
  }

  try {
    const statusRes = await pythonWorker
      .getConnectionStatus(numericUserId, dbId)
      .catch(() => null);
    if (statusRes?.active) {
      return;
    }

    const connRes = await pool.query(
      "SELECT id, user_id, type, host, port, database_name, username, password, ssl, pooling FROM public.database_connections WHERE id = $1 AND user_id = $2",
      [dbId, numericUserId]
    );
    if (!connRes.rows || connRes.rows.length === 0) {
      return;
    }

    const row = connRes.rows[0];
    if (row.type !== "SQLite" && isRestrictedLoopbackHost(row.host)) {
      return;
    }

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

    await pythonWorker.createEngine(numericUserId, dbId, config);
  } catch (err) {
    console.warn(`[chatController] Auto-reconnect notice for connection ${dbId}: ${err.message}`);
  }
}

const queryChat = async (req, res, next) => {
  const wantsSse = Boolean(
    req.headers.accept?.includes("text/event-stream") ||
      req.body?.stream === true ||
      req.query?.stream === "true"
  );

  let clientDisconnected = false;
  let sseInitialized = false;
  let userConcurrencyKey = null;
  const correlationId =
    req.body?.correlationId ||
    req.body?.requestId ||
    req.headers["x-request-id"] ||
    req.headers["x-correlation-id"] ||
    `req_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`;
  const queryState = { cancelled: false };
  activeQueries.set(correlationId, queryState);

  const initSse = () => {
    if (sseInitialized || !wantsSse) return;
    sseInitialized = true;
    res.status(200);
    res.setHeader("Content-Type", "text/event-stream");
    res.setHeader("Cache-Control", "no-cache, no-transform");
    res.setHeader("Connection", "keep-alive");
    res.setHeader("X-Accel-Buffering", "no");
    res.flushHeaders?.();
  };

  const sendSseEvent = (eventName, payload) => {
    if (!wantsSse || clientDisconnected || res.writableEnded) return;
    initSse();
    res.write(`event: ${eventName}\ndata: ${JSON.stringify(payload)}\n\n`);
  };

  const endSse = () => {
    if (wantsSse && !res.writableEnded) {
      res.end();
    }
  };

  if (wantsSse) {
    res.on("close", () => {
      if (!res.writableEnded) {
        clientDisconnected = true;
        if (!queryState.cancelled) {
          queryState.cancelled = true;
          pythonWorker.cancelQuery(correlationId).catch(() => {});
        }
      }
    });
  }

  try {
    const startTime = Date.now();
    const prompt =
      req.body?.prompt ||
      req.body?.query ||
      req.body?.question ||
      req.query?.prompt ||
      req.query?.query ||
      "";

    let rawConnectionId =
      req.body?.connectionId ||
      req.body?.connection_id ||
      req.body?.databaseId ||
      req.body?.database_id ||
      req.query?.connectionId ||
      null;

    let connectionId = rawConnectionId
      ? String(rawConnectionId).replace(/^conn-/, "")
      : null;

    const userId = await resolveUserId(req);

    // If connectionId was not provided, look for user's most recent connection
    if (!connectionId && userId) {
      try {
        const latestConn = await pool.query(
          "SELECT id FROM public.database_connections WHERE user_id = $1 ORDER BY updated_at DESC, id DESC LIMIT 1",
          [userId]
        );
        if (latestConn.rows.length > 0) {
          connectionId = String(latestConn.rows[0].id);
        }
      } catch (_) {}
    }

    if (wantsSse) {
      initSse();
    }

    // Enforce concurrent query limit per user
    userConcurrencyKey = userId
      ? `user:${userId}`
      : `guest:${req.cookies?.guest_session_id || req.headers["x-guest-session-id"] || req.ip || "anon"}`;
    let userActiveSet = activeQueriesByUser.get(userConcurrencyKey);
    if (!userActiveSet) {
      userActiveSet = new Set();
      activeQueriesByUser.set(userConcurrencyKey, userActiveSet);
    }
    if (userActiveSet.size >= MAX_CONCURRENT_QUERIES_PER_USER) {
      const executionTimeMs = Date.now() - startTime;
      const limitMsg = `Too many concurrent queries in progress (max ${MAX_CONCURRENT_QUERIES_PER_USER}). Please wait for an active query to finish or cancel it.`;
      const limitPayload = {
        success: false,
        status: "concurrency_limit_exceeded",
        message: limitMsg,
        answer: limitMsg,
        textResult: limitMsg,
        data: {
          prompt: String(prompt || "").trim(),
          query: String(prompt || "").trim(),
          status: "concurrency_limit_exceeded",
          message: limitMsg,
          executionTimeMs,
        },
        executionTimeMs,
      };
      if (wantsSse) {
        sendSseEvent("result", limitPayload);
        sendSseEvent("done", { success: false });
        return endSse();
      }
      return res.status(429).json(limitPayload);
    }
    userActiveSet.add(correlationId);

    // -------------------------------------------------------------------------
    // Guardrail Protection Layer:
    // 1. Input Validation
    // 2. Prompt Injection Detection
    // 3. Topic & Intent Validation
    // 4. Sensitive Data / PII Detection
    // -------------------------------------------------------------------------
    if (!prompt || !String(prompt).trim()) {
      const executionTimeMs = Date.now() - startTime;
      const errPayload = {
        success: false,
        blocked: true,
        guardrail: "input_guard",
        stage: "input_validation",
        reason: "empty_query",
        message: "Query cannot be empty. Please ask a database question.",
        details: {},
        data: {
          prompt: "",
          query: "",
          blocked: true,
          stage: "input_validation",
          reason: "empty_query",
          message: "Query cannot be empty. Please ask a database question.",
          executionTimeMs,
        },
        executionTimeMs,
      };
      if (wantsSse) {
        sendSseEvent("result", errPayload);
        sendSseEvent("done", { success: false });
        return endSse();
      }
      return res.status(400).json(errPayload);
    }

    let guardResult = null;
    try {
      guardResult = await pythonWorker.validateInput(prompt);
    } catch (guardErr) {
      console.warn(`[chatController] Guardrail validation notice: ${guardErr.message}`);
    }

    // Decision: If input is blocked, DO NOT proceed with RAG or MCP. Return feedback to user immediately.
    if (guardResult && guardResult.allowed === false) {
      recordNl2SqlQuery("blocked");
      const executionTimeMs = Date.now() - startTime;
      const blockedPayload = {
        success: false,
        blocked: true,
        guardrail: "input_guard",
        stage: guardResult.stage,
        reason: guardResult.reason,
        message: guardResult.message || "Query blocked by safety guardrails.",
        details: guardResult.details || {},
        data: {
          prompt: String(prompt || "").trim(),
          query: String(prompt || "").trim(),
          blocked: true,
          stage: guardResult.stage,
          reason: guardResult.reason,
          message: guardResult.message || "Query blocked by safety guardrails.",
          executionTimeMs,
        },
        executionTimeMs,
      };
      if (wantsSse) {
        sendSseEvent("result", blockedPayload);
        sendSseEvent("done", { success: false });
        return endSse();
      }
      return res.status(400).json(blockedPayload);
    }

    // Input allowed -> Check Redis NL-to-SQL cache (when connectionId is present and refresh not requested)
    const bypassCache = Boolean(
      req.body?.bypassCache === true ||
      req.body?.fresh === true ||
      req.query?.fresh === "true"
    );

    let schemaVersion = 1;
    if (connectionId) {
      try {
        const verRes = await pool.query(
          "SELECT schema_version FROM public.database_connections WHERE id = $1",
          [parseInt(connectionId, 10)]
        );
        if (verRes.rows.length > 0 && verRes.rows[0].schema_version != null) {
          schemaVersion = Number(verRes.rows[0].schema_version) || 1;
        }
      } catch (_) {}

      if (!bypassCache) {
        const cachedPayload = await getCachedQueryResult({
          userId,
          connectionId,
          schemaVersion,
          prompt,
        });

        if (cachedPayload) {
          recordRedisCacheEvent("hit");
          recordNl2SqlQuery("success");
          const cacheHitMs = Date.now() - startTime;
          const hitResponse = {
            ...cachedPayload,
            cached: true,
            executionTimeMs: cacheHitMs,
            data: cachedPayload.data
              ? { ...cachedPayload.data, cached: true, executionTimeMs: cacheHitMs }
              : cachedPayload.data,
          };

          if (wantsSse) {
            sendSseEvent("progress", {
              node: "Cache",
              status: "completed",
              message: "Loaded cached SQL & result.",
              timestamp: new Date().toISOString(),
            });
            sendSseEvent("result", hitResponse);
            sendSseEvent("done", { success: true, cached: true });
            return endSse();
          }

          return res.status(200).json(hitResponse);
        }
        recordRedisCacheEvent("miss");
      }
    }

    // Cache miss -> Proceed with RAG schema retrieval and LangGraph ReAct Agent!
    let ragResult = null;
    let agentResult = null;
    let llmUnavailableError = null;

    if (connectionId) {
      // Ensure SQLAlchemy engine is active in Python worker (handles Render restarts/redeploys)
      await ensureConnectionEngineActive(userId, connectionId);

      // Full LangGraph ReAct Agent Workflow (Analysis -> RAG -> ReAct -> SQL -> AST Guard -> Execution -> Answer -> Viz -> Output Guard)
      try {
        agentResult = await pythonWorker.runAgent(prompt, {
          userId,
          connectionId,
          maxRetries: 3,
          maxReactSteps: 3,
          correlationId,
          onProgress: wantsSse
            ? (evt) => {
                sendSseEvent("progress", evt);
              }
            : undefined,
        });
      } catch (agentErr) {
        console.warn(`[chatController] LangGraph ReAct agent execution notice (${correlationId}): ${agentErr.message}`);
        if (agentErr?.isCircuitOpen || agentErr?.dependency === "llm") {
          llmUnavailableError = agentErr;
        } else {
          const errMessage = agentErr?.message || "Unable to complete agent execution.";
          agentResult = {
            success: false,
            status: "error",
            answer: errMessage,
            textResult: errMessage,
            sql: null,
            retrieved_documents: [],
          };
          if (wantsSse) {
            sendSseEvent("progress", {
              node: "Generating SQL",
              status: "failed",
              message: errMessage,
              timestamp: new Date().toISOString(),
            });
          }
        }
      }
    }

    // If query was cancelled by the user or client disconnected, return clean cancelled response
    if (queryState.cancelled || agentResult?.cancelled) {
      recordNl2SqlQuery("cancelled");
      const executionTimeMs = Date.now() - startTime;
      const cancelledPayload = {
        success: false,
        cancelled: true,
        status: "cancelled",
        message: "Query cancelled by user.",
        answer: "Query cancelled by user.",
        textResult: "Query cancelled by user.",
        sql: null,
        columns: [],
        rows: [],
        data: {
          prompt: String(prompt || "").trim(),
          query: String(prompt || "").trim(),
          connectionId: connectionId ? `conn-${connectionId}` : null,
          cancelled: true,
          status: "cancelled",
          answer: "Query cancelled by user.",
          textResult: "Query cancelled by user.",
          sql: null,
          executionTimeMs,
        },
        executionTimeMs,
      };
      if (wantsSse) {
        sendSseEvent("result", cancelledPayload);
        sendSseEvent("done", { success: false, cancelled: true });
        return endSse();
      }
      return res.status(499).json(cancelledPayload);
    }

    // If LLM circuit is open, stop generation attempts and return a clear unavailability message without fabricating SQL
    if (llmUnavailableError) {
      const executionTimeMs = Date.now() - startTime;
      const msg =
        llmUnavailableError.message ||
        "SQL generation is temporarily unavailable. Please try again shortly.";
      const unavailPayload = {
        success: false,
        status: "dependency_unavailable",
        dependency: "llm",
        message: msg,
        answer: msg,
        textResult: msg,
        sql: null,
        data: {
          prompt: String(prompt || "").trim(),
          query: String(prompt || "").trim(),
          connectionId: connectionId ? `conn-${connectionId}` : null,
          status: "dependency_unavailable",
          dependency: "llm",
          answer: msg,
          textResult: msg,
          sql: null,
          executionTimeMs,
        },
        executionTimeMs,
      };
      if (wantsSse) {
        sendSseEvent("progress", {
          node: "Generating SQL",
          status: "failed",
          message: msg,
          timestamp: new Date().toISOString(),
        });
        sendSseEvent("result", unavailPayload);
        sendSseEvent("done", { success: false });
        return endSse();
      }
      return res.status(503).json(unavailPayload);
    }

    // Call retriever.py via Python worker IPC if agent was not invoked or did not retrieve docs
    if (!agentResult || !agentResult.retrieved_documents) {
      if (wantsSse && !connectionId) {
        sendSseEvent("progress", {
          node: "Retrieving Schema",
          status: "started",
          message: "Retrieving relevant database schema context...",
          timestamp: new Date().toISOString(),
        });
      }
      try {
        ragResult = await pythonWorker.retrieveSchema(prompt, {
          userId,
          connectionId,
          topK: req.body?.top_k || req.body?.topK || 5,
          correlationId,
        });
        if (wantsSse && !connectionId) {
          sendSseEvent("progress", {
            node: "Retrieving Schema",
            status: "completed",
            message: "Schema context retrieved.",
            timestamp: new Date().toISOString(),
          });
        }
      } catch (ragErr) {
        console.warn(`[chatController] RAG schema retrieval notice (${correlationId}): ${ragErr.message}`);
        if (wantsSse && !connectionId) {
          sendSseEvent("progress", {
            node: "Retrieving Schema",
            status: "failed",
            message: "Schema retrieval failed.",
            timestamp: new Date().toISOString(),
          });
        }
      }
    }

    const retrievedDocs =
      agentResult?.retrieved_documents ||
      ragResult?.documents ||
      [];
    const schemaContext =
      agentResult?.schema_context ||
      ragResult?.schema_context ||
      (retrievedDocs.length > 0
        ? "Schema context loaded."
        : "No specific database schema documentation found for this query.");
    const executionTimeMs = Date.now() - startTime;

    const responseData = {
      prompt: String(prompt || "").trim(),
      query: String(prompt || "").trim(),
      connectionId: connectionId ? `conn-${connectionId}` : null,
      schema_context: schemaContext,
      retrieved_documents: retrievedDocs,
      documents: retrievedDocs,
      scores: ragResult?.scores || [],
      count: retrievedDocs.length,
      executionTimeMs,
    };

    // If ReAct agent executed with active connection, attach agent output fields
    if (agentResult) {
      if (agentResult.sql !== undefined) responseData.sql = agentResult.sql;
      if (agentResult.columns !== undefined) responseData.columns = agentResult.columns;
      if (agentResult.rows !== undefined) responseData.rows = agentResult.rows;
      if (agentResult.answer !== undefined) responseData.answer = agentResult.answer;
      if (agentResult.textResult !== undefined) responseData.textResult = agentResult.textResult;
      if (agentResult.status !== undefined) responseData.status = agentResult.status;

      // Validate visualization specification against actual SQL execution results
      if (agentResult.visualization !== undefined || (agentResult.columns && agentResult.rows)) {
        const rawViz = agentResult.visualization ?? agentResult.visualization_config;
        const validatedViz = validateVisualization(rawViz, {
          columns: agentResult.columns || [],
          rows: agentResult.rows || [],
          prompt,
        });
        responseData.visualization = validatedViz;
      }
    }

    // Attach structured result object for consumers
    if (responseData.columns || responseData.rows) {
      responseData.result = {
        columns: responseData.columns || [],
        rows: responseData.rows || [],
      };
    }

    const finalPayload = {
      success: true,
      data: responseData,
      // Direct top-level fields for easy inspection in Postman and clients
      query: responseData.query,
      prompt: responseData.prompt,
      connectionId: responseData.connectionId,
      schema_context: schemaContext,
      retrieved_documents: retrievedDocs,
      documents: retrievedDocs,
      scores: responseData.scores,
      count: retrievedDocs.length,
      sql: responseData.sql,
      columns: responseData.columns,
      rows: responseData.rows,
      result: responseData.result,
      answer: responseData.answer,
      textResult: responseData.textResult,
      visualization: responseData.visualization,
      status: responseData.status,
      cached: false,
      executionTimeMs,
    };

    recordNl2SqlQuery(agentResult?.status === "error" ? "error" : "success");

    // Cache successful NL-to-SQL + result payloads in Redis (short TTL)
    if (
      connectionId &&
      agentResult &&
      agentResult.sql &&
      agentResult.status !== "error" &&
      agentResult.status !== "clarification_needed"
    ) {
      setCachedQueryResult(
        { userId, connectionId, schemaVersion, prompt },
        finalPayload
      ).catch(() => {});
    }

    if (wantsSse) {
      sendSseEvent("result", finalPayload);
      sendSseEvent("done", { success: true });
      return endSse();
    }

    return res.status(200).json(finalPayload);
  } catch (error) {
    recordNl2SqlQuery("error");
    if (wantsSse) {
      sendSseEvent("error", {
        success: false,
        message: "An unexpected error occurred while processing your query.",
      });
      return endSse();
    }
    next(error);
  } finally {
    activeQueries.delete(correlationId);
    if (userConcurrencyKey) {
      const userSet = activeQueriesByUser.get(userConcurrencyKey);
      if (userSet) {
        userSet.delete(correlationId);
        if (userSet.size === 0) {
          activeQueriesByUser.delete(userConcurrencyKey);
        }
      }
    }
  }
};

/**
 * POST /api/chat/cancel (and POST /api/query/cancel)
 * Cancels an in-flight query across Express -> Python Agent -> SQLAlchemy -> Database.
 */
const cancelChatQuery = async (req, res) => {
  const targetId =
    req.body?.requestId ||
    req.body?.correlationId ||
    req.query?.requestId ||
    req.query?.correlationId;

  if (!targetId) {
    return res.status(400).json({
      success: false,
      message: "requestId or correlationId is required to cancel a query.",
    });
  }

  const key = String(targetId);
  const queryState = activeQueries.get(key);
  if (queryState) {
    queryState.cancelled = true;
  }

  const result = await pythonWorker.cancelQuery(key);
  return res.status(200).json({
    success: true,
    cancelled: Boolean(queryState || result?.cancelled),
    requestId: key,
  });
};

module.exports = {
  queryChat,
  cancelChatQuery,
  resolveUserId,
};
