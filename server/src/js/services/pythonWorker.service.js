const { spawn } = require("child_process");
const readline = require("readline");
const path = require("path");
const fs = require("fs");
const { executeWithBreaker } = require("./resilience/circuitBreaker.service");

class PythonWorkerService {
  constructor() {
    this.child = null;
    this.readlineInterface = null;
    this.pendingRequests = new Map();
    this.seq = 0;
    this.isShuttingDown = false;
    this.restartAttempts = 0;
    this.maxRestartAttempts = 5;

    // Resolve Python interpreter path (server/.venv/bin/python)
    const candidates = [
      path.resolve(__dirname, "../../../.venv/bin/python"),
      path.resolve(process.cwd(), ".venv/bin/python"),
      path.resolve(process.cwd(), "server/.venv/bin/python"),
      process.env.PYTHON_BIN,
    ];

    this.pythonPath = candidates.find((p) => p && fs.existsSync(p)) || "python3";

    const scriptCandidates = [
      path.resolve(__dirname, "../../python/main.py"),
      path.resolve(__dirname, "../../python/database_engine/main.py"),
      path.resolve(process.cwd(), "src/python/main.py"),
      path.resolve(process.cwd(), "server/src/python/main.py"),
    ];

    this.scriptPath =
      scriptCandidates.find((p) => fs.existsSync(p)) ||
      path.resolve(__dirname, "../../python/main.py");

    // Register exit handlers for graceful cleanup
    this._bindShutdownSignals();
  }

  _bindShutdownSignals() {
    const cleanup = () => {
      this.stop();
    };
    process.once("exit", cleanup);
    process.once("SIGINT", cleanup);
    process.once("SIGTERM", cleanup);
  }

  /**
   * Spawns and initializes the persistent Python worker process.
   */
  start() {
    if (this.child && !this.child.killed) {
      return this;
    }

    this.isShuttingDown = false;

    // Verify paths
    if (!fs.existsSync(this.scriptPath)) {
      throw new Error(`Python worker script not found at: ${this.scriptPath}`);
    }

    const pythonDir = path.resolve(__dirname, "../../python");

    this.child = spawn(this.pythonPath, [this.scriptPath], {
      stdio: ["pipe", "pipe", "pipe"],
      env: {
        ...process.env,
        PYTHONUNBUFFERED: "1",
        PYTHONPATH: pythonDir,
      },
    });

    // Handle line-by-line JSON reading from stdout
    this.readlineInterface = readline.createInterface({
      input: this.child.stdout,
      crlfDelay: Infinity,
    });

    this.readlineInterface.on("line", (line) => {
      this._handleStdoutLine(line);
    });

    // Diagnostic logs from stderr
    this.child.stderr.on("data", (chunk) => {
      const msg = chunk.toString().trim();
      if (msg) {
        console.error(msg);
      }
    });

    // Handle process crash / termination
    this.child.on("error", (err) => {
      console.error("[pythonWorker] Worker process error:", err);
      this._rejectAllPending(new Error(`Python worker error: ${err.message}`));
    });

    this.child.on("exit", (code, signal) => {
      console.warn(
        `[pythonWorker] Worker exited with code ${code}, signal ${signal}`
      );
      this._rejectAllPending(
        new Error(`Python worker terminated (code: ${code}, signal: ${signal})`)
      );
      this.child = null;

      if (!this.isShuttingDown && this.restartAttempts < this.maxRestartAttempts) {
        this.restartAttempts++;
        const backoff = Math.min(1000 * this.restartAttempts, 5000);
        console.log(
          `[pythonWorker] Scheduling worker restart in ${backoff}ms (attempt ${this.restartAttempts})...`
        );
        setTimeout(() => {
          if (!this.isShuttingDown) {
            try {
              this.start();
            } catch (err) {
              console.error("[pythonWorker] Failed to restart worker:", err);
            }
          }
        }, backoff);
      }
    });

    return this;
  }

  /**
   * Handle incoming JSON line from Python worker stdout.
   */
  _handleStdoutLine(line) {
    const trimmed = line.trim();
    if (!trimmed) return;

    let response;
    try {
      response = JSON.parse(trimmed);
    } catch (err) {
      console.error("[pythonWorker] Failed to parse JSON from worker:", trimmed);
      return;
    }

    const { id, type, event, success, data, error } = response;
    if (!id) return;

    const pending = this.pendingRequests.get(id);
    if (!pending) return;

    if (type === "progress") {
      if (typeof pending.onProgress === "function" && event) {
        try {
          pending.onProgress(event);
        } catch (_) {}
      }
      return;
    }

    clearTimeout(pending.timer);
    this.pendingRequests.delete(id);

    if (success) {
      pending.resolve(data);
    } else {
      pending.reject(new Error(error || "Operation failed in Python worker"));
    }
  }

  /**
   * Reject all active pending requests.
   */
  _rejectAllPending(error) {
    for (const [id, req] of this.pendingRequests.entries()) {
      clearTimeout(req.timer);
      req.reject(error);
    }
    this.pendingRequests.clear();
  }

  /**
   * Send a JSON-line command to the worker and await correlated response.
   */
  async sendRequest(action, payload = {}, timeoutMs = 35000, onProgress = null) {
    if (!this.child || this.child.killed) {
      this.start();
    }

    const id = `req_${Date.now()}_${++this.seq}_${Math.random()
      .toString(36)
      .substring(2, 7)}`;

    return new Promise((resolve, reject) => {
      const timer = setTimeout(() => {
        if (this.pendingRequests.has(id)) {
          this.pendingRequests.delete(id);
          reject(
            new Error(
              `Python worker request '${action}' timed out after ${timeoutMs}ms`
            )
          );
        }
      }, timeoutMs);

      this.pendingRequests.set(id, {
        resolve,
        reject,
        timer,
        onProgress,
        correlationId: payload?.correlation_id ? String(payload.correlation_id) : null,
        action,
      });

      try {
        const message = JSON.stringify({ id, action, payload }) + "\n";
        this.child.stdin.write(message, "utf8", (err) => {
          if (err) {
            clearTimeout(timer);
            this.pendingRequests.delete(id);
            reject(
              new Error(
                `Failed to write to Python worker stdin: ${err.message}`
              )
            );
          }
        });
      } catch (err) {
        clearTimeout(timer);
        this.pendingRequests.delete(id);
        reject(err);
      }
    });
  }

  /**
   * Test database connectivity using a temporary SQLAlchemy engine.
   */
  async testConnection(config) {
    return this.sendRequest("test_connection", { config });
  }

  /**
   * Create, test, and register a persistent SQLAlchemy engine for a user and connection.
   */
  async createEngine(userId, connectionId, config) {
    return this.sendRequest("create_engine", {
      user_id: String(userId),
      connection_id: String(connectionId),
      config,
    });
  }

  /**
   * Get active connection status for (user_id, connection_id).
   */
  async getConnectionStatus(userId, connectionId) {
    return this.sendRequest("get_connection_status", {
      user_id: String(userId),
      connection_id: String(connectionId),
    });
  }

  /**
   * Dispose and remove engine for (user_id, connection_id).
   */
  async removeEngine(userId, connectionId) {
    return this.sendRequest("remove_engine", {
      user_id: String(userId),
      connection_id: String(connectionId),
    });
  }

  /**
   * Alias for removeEngine.
   */
  async disposeEngine(userId, connectionId) {
    return this.removeEngine(userId, connectionId);
  }

  /**
   * Ping worker to verify responsiveness.
   */
  async ping() {
    return this.sendRequest("ping", {});
  }

  /**
   * Run MCP-based schema extraction and RAG ingestion for a connected database.
   * Protected by the independent 'embedding' circuit breaker.
   */
  async ingestSchema(userId, databaseId, options = {}) {
    return executeWithBreaker(
      "embedding",
      () =>
        this.sendRequest(
          "ingest_schema",
          {
            user_id: String(userId),
            database_id: String(databaseId),
            connection_id: String(databaseId),
            schema_name: options.schemaName || null,
            enrich: Boolean(options.enrich),
            safe_swap: options.safeSwap !== false,
          },
          45000
        ),
      { correlationId: options.correlationId || null }
    );
  }

  /**
   * Extract live database schema using MCP schema inspection tools (list_tables, get_table_schema, get_foreign_keys, get_table_relationships).
   */
  async extractSchema(userId, databaseId, options = {}) {
    return this.sendRequest(
      "extract_schema",
      {
        user_id: String(userId),
        database_id: String(databaseId),
        connection_id: String(databaseId),
        schema_name: options.schemaName || null,
        enrich: Boolean(options.enrich),
      },
      45000
    );
  }

  /**
   * Run failure-safe versioned index-and-swap re-indexing for a database connection.
   * Protected by the independent 'embedding' circuit breaker.
   */
  async reindexSchema(userId, databaseId, options = {}) {
    return executeWithBreaker(
      "embedding",
      () =>
        this.sendRequest(
          "reindex_schema",
          {
            user_id: String(userId),
            database_id: String(databaseId),
            connection_id: String(databaseId),
            schema_name: options.schemaName || null,
            enrich: Boolean(options.enrich),
            safe_swap: options.safeSwap !== false,
          },
          45000
        ),
      { correlationId: options.correlationId || null }
    );
  }

  /**
   * Delete all Qdrant documents belonging to a user (e.g. on JWT/session expiration).
   * Protected by the independent 'qdrant' circuit breaker.
   */
  async deleteUserDocuments(userId, timeoutMs = 12000, options = {}) {
    return executeWithBreaker(
      "qdrant",
      () =>
        this.sendRequest(
          "delete_user_documents",
          {
            user_id: String(userId),
          },
          timeoutMs
        ),
      { correlationId: options?.correlationId || null }
    );
  }

  /**
   * Dispose all active database connection engines for a user in EngineManager.
   */
  async removeUserEngines(userId) {
    return this.sendRequest("remove_user_engines", {
      user_id: String(userId),
    });
  }

  /**
   * Delete Qdrant documents belonging to a specific user and connection.
   * Protected by the independent 'qdrant' circuit breaker.
   */
  async deleteConnectionDocuments(userId, connectionId, options = {}) {
    return executeWithBreaker(
      "qdrant",
      () =>
        this.sendRequest("delete_connection_documents", {
          user_id: String(userId),
          connection_id: String(connectionId),
          database_id: String(connectionId),
        }),
      { correlationId: options?.correlationId || null }
    );
  }

  /**
   * Count Qdrant documents matching filters (user_id, connection_id, index_version).
   * Protected by the independent 'qdrant' circuit breaker.
   */
  async countDocuments(userId = null, connectionId = null, indexVersion = null, options = {}) {
    return executeWithBreaker(
      "qdrant",
      () =>
        this.sendRequest("count_documents", {
          user_id: userId !== null ? String(userId) : null,
          connection_id: connectionId !== null ? String(connectionId) : null,
          index_version: indexVersion !== null ? parseInt(indexVersion, 10) : null,
        }),
      { correlationId: options?.correlationId || null }
    );
  }

  /**
   * Retrieve active indexing version for a user connection.
   */
  async getActiveVersion(userId, databaseId) {
    return this.sendRequest("get_active_version", {
      user_id: String(userId),
      database_id: String(databaseId),
    });
  }

  /**
   * Fast seed test documents into Qdrant for lifecycle testing without external Cohere calls.
   */
  async upsertTestDocuments(documents) {
    return this.sendRequest("upsert_test_documents", { documents });
  }

  /**
   * Retrieve relevant schema documents from Qdrant via retriever.py.
   *
   * @param {string} query - Natural language user question or SQL prompt.
   * @param {Object} options - { userId, connectionId, indexVersion, topK }
   * @returns {Promise<Object>} Object containing retrieved documents, scores, and markdown schema_context.
   */
  async retrieveSchema(query, options = {}) {
    return executeWithBreaker(
      "qdrant",
      () =>
        this.sendRequest(
          "retrieve_schema",
          {
            query: String(query || ""),
            prompt: String(query || ""),
            user_id: options.userId ? String(options.userId) : null,
            connection_id: options.connectionId ? String(options.connectionId) : null,
            database_id: options.connectionId ? String(options.connectionId) : null,
            index_version:
              options.indexVersion !== undefined && options.indexVersion !== null
                ? Number(options.indexVersion)
                : null,
            top_k: options.topK || options.top_k || 5,
          },
          25000
        ),
      { correlationId: options.correlationId || null }
    );
  }

  /**
   * Run multi-stage input guardrail protection (Input validation -> Prompt injection -> Topic & intent -> Sensitive data/PII).
   *
   * @param {string} prompt - User query or prompt text.
   * @returns {Promise<Object>} Object with { allowed: boolean, stage: string|null, reason: string|null, message: string|null }
   */
  async validateInput(prompt) {
    return this.sendRequest("validate_input", {
      query: String(prompt || ""),
      prompt: String(prompt || ""),
    }, 15000);
  }

  /**
   * Run the LangGraph ReAct agent workflow connecting:
   * Analysis -> RAG Schema Retrieval -> ReAct Loop (MCP Tools) -> SQL Generation ->
   * SQLGlot AST Validation -> Self-Correction -> Read-only Execution -> Result Synthesis -> Visualization.
   *
   * @param {string} prompt - User natural language question.
   * @param {Object} options - { userId, connectionId, maxRetries, maxReactSteps }
   * @returns {Promise<Object>} Final sanitized agent response.
   */
  async runAgent(prompt, options = {}) {
    return executeWithBreaker(
      "llm",
      () =>
        this.sendRequest(
          "run_agent",
          {
            prompt: String(prompt || ""),
            query: String(prompt || ""),
            user_id: options.userId ? String(options.userId) : "default_user",
            connection_id: options.connectionId ? String(options.connectionId) : null,
            correlation_id: options.correlationId ? String(options.correlationId) : null,
            max_retries: options.maxRetries || 3,
            max_react_steps: options.maxReactSteps || 3,
            stream: Boolean(options.onProgress),
          },
          45000,
          options.onProgress || null
        ),
      { correlationId: options.correlationId || null }
    );
  }

  /**
   * Cancel an in-flight query across the Python agent, SQLAlchemy, and database.
   *
   * @param {string} correlationId - Request/correlation ID of the active query.
   * @returns {Promise<Object>}
   */
  async cancelQuery(correlationId) {
    if (!correlationId) return { cancelled: false };
    const targetId = String(correlationId);

    // Resolve any pending run_agent promise immediately as cancelled (without tripping circuit breaker)
    for (const [id, req] of this.pendingRequests.entries()) {
      if (req.correlationId === targetId && req.action === "run_agent") {
        clearTimeout(req.timer);
        this.pendingRequests.delete(id);
        req.resolve({
          success: false,
          cancelled: true,
          status: "cancelled",
          answer: "Query cancelled by user.",
          textResult: "Query cancelled by user.",
          sql: null,
          columns: [],
          rows: [],
          visualization: null,
        });
      }
    }

    if (!this.isAlive()) {
      return { cancelled: false };
    }

    try {
      return await this.sendRequest(
        "cancel_query",
        { correlation_id: targetId },
        5000
      );
    } catch (err) {
      console.warn(`[pythonWorker] Cancel query notice (${targetId}): ${err.message}`);
      return { cancelled: false };
    }
  }

  /**
   * Run SQLGlot AST validation to ensure query is syntactically valid and strictly read-only.
   *
   * @param {string} sql - SQL query string.
   * @param {string|null} dialect - Target dialect (e.g., 'postgresql', 'mysql', 'sqlite').
   * @returns {Promise<Object>}
   */
  async validateSql(sql, dialect = null) {
    return this.sendRequest("validate_sql", {
      sql: String(sql || ""),
      dialect: dialect || null,
    }, 15000);
  }

  /**
   * Checks whether the Python process is currently alive.
   */
  isAlive() {
    return !!(this.child && !this.child.killed);
  }

  /**
   * Cleanly stop worker.
   */
  stop() {
    this.isShuttingDown = true;
    if (this.readlineInterface) {
      try {
        this.readlineInterface.close();
      } catch (e) {}
    }
    if (this.child && !this.child.killed) {
      try {
        this.child.stdin.end();
        this.child.kill("SIGTERM");
      } catch (e) {}
    }
    this._rejectAllPending(new Error("Python worker stopped"));
  }
}

// Export singleton instance
const pythonWorker = new PythonWorkerService();

module.exports = {
  PythonWorkerService,
  pythonWorker,
};
