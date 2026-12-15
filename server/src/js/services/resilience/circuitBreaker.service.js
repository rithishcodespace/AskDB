const { AsyncLocalStorage } = require("node:async_hooks");
const CircuitBreaker = require("opossum");
const { isTransientError, retryWithBackoff } = require("./retry");
const { setCircuitBreakerState } = require("../metrics.service");

const correlationStorage = new AsyncLocalStorage();

function envInt(name, fallback) {
  const val = parseInt(process.env[name], 10);
  return Number.isFinite(val) && val > 0 ? val : fallback;
}

/**
 * Configurable circuit breaker defaults per external dependency.
 */
function getCircuitConfig() {
  const shared = {
    errorThresholdPercentage: envInt("CB_ERROR_THRESHOLD_PERCENTAGE", 50),
    volumeThreshold: envInt("CB_VOLUME_THRESHOLD", 5),
    rollingCountTimeout: envInt("CB_ROLLING_WINDOW_MS", 10000),
    rollingCountBuckets: envInt("CB_ROLLING_BUCKETS", 10),
    resetTimeout: envInt("CB_RESET_TIMEOUT_MS", 15000),
  };

  return {
    llm: {
      ...shared,
      timeout: envInt("CB_LLM_TIMEOUT_MS", 45000),
      retry: {
        maxRetries: envInt("CB_LLM_MAX_RETRIES", 1),
        baseDelayMs: 300,
        maxDelayMs: 3000,
      },
    },
    embedding: {
      ...shared,
      timeout: envInt("CB_EMBEDDING_TIMEOUT_MS", 45000),
      retry: {
        maxRetries: envInt("CB_EMBEDDING_MAX_RETRIES", 2),
        baseDelayMs: 300,
        maxDelayMs: 4000,
      },
    },
    qdrant: {
      ...shared,
      timeout: envInt("CB_QDRANT_TIMEOUT_MS", 12000),
      retry: {
        maxRetries: envInt("CB_QDRANT_MAX_RETRIES", 1),
        baseDelayMs: 250,
        maxDelayMs: 2500,
      },
    },
  };
}

class DependencyUnavailableError extends Error {
  constructor(dependency, message) {
    super(message);
    this.name = "DependencyUnavailableError";
    this.code = "DEPENDENCY_UNAVAILABLE";
    this.dependency = dependency;
    this.statusCode = 503;
    this.isCircuitOpen = true;
  }
}

function getBreakerStateLabel(breaker) {
  if (breaker.opened) return "open";
  if (breaker.halfOpen) return "halfOpen";
  return "closed";
}

function emitStructuredLog(dependency, event, breaker, extra = {}) {
  const ctx = correlationStorage.getStore();
  const payload = {
    level: event === "open" || event === "failure" || event === "timeout" ? "warn" : "info",
    component: "circuit_breaker",
    dependency,
    state: getBreakerStateLabel(breaker),
    event,
    timestamp: new Date().toISOString(),
    correlationId: ctx?.correlationId || null,
    ...(extra.reason ? { reason: String(extra.reason).slice(0, 200) } : {}),
  };

  if (payload.level === "warn") {
    console.warn(JSON.stringify(payload));
  } else {
    console.log(JSON.stringify(payload));
  }
}

/**
 * Creates an independent Opossum circuit breaker for a named external dependency.
 */
function createDependencyBreaker(dependency, overrides = {}) {
  const defaults = getCircuitConfig()[dependency] || getCircuitConfig().qdrant;
  const cfg = { ...defaults, ...overrides };

  const breaker = new CircuitBreaker(
    async (taskFn) => taskFn(),
    {
      name: dependency,
      timeout: cfg.timeout,
      errorThresholdPercentage: cfg.errorThresholdPercentage,
      volumeThreshold: cfg.volumeThreshold,
      rollingCountTimeout: cfg.rollingCountTimeout,
      rollingCountBuckets: cfg.rollingCountBuckets,
      resetTimeout: cfg.resetTimeout,
      // Do not trip circuit on validation/auth 4xx errors; trip on transient/dependency failures
      errorFilter: (err) => {
        if (!err) return false;
        const status = Number(err.statusCode ?? err.status ?? err.response?.status);
        if (status === 400 || status === 401 || status === 403 || status === 404 || status === 422) {
          return true;
        }
        return err.name === "ValidationError";
      },
    }
  );

  breaker.on("open", () => {
    setCircuitBreakerState(dependency, "open");
    emitStructuredLog(dependency, "open", breaker);
  });
  breaker.on("close", () => {
    setCircuitBreakerState(dependency, "closed");
    emitStructuredLog(dependency, "close", breaker);
  });
  breaker.on("halfOpen", () => {
    setCircuitBreakerState(dependency, "half_open");
    emitStructuredLog(dependency, "halfOpen", breaker);
  });
  breaker.on("success", () => emitStructuredLog(dependency, "success", breaker));
  breaker.on("failure", (err) =>
    emitStructuredLog(dependency, "failure", breaker, { reason: err?.message || "Failure" })
  );
  breaker.on("timeout", (err) =>
    emitStructuredLog(dependency, "timeout", breaker, { reason: err?.message || "Request timed out" })
  );
  breaker.on("reject", () =>
    emitStructuredLog(dependency, "reject", breaker, { reason: "Circuit is open" })
  );

  return {
    breaker,
    retryConfig: cfg.retry || { maxRetries: 1, baseDelayMs: 250, maxDelayMs: 2500 },
  };
}

const DEPENDENCY_MESSAGES = {
  llm: "SQL generation is temporarily unavailable because the LLM provider is experiencing issues. Please try again shortly.",
  embedding: "Schema embedding service is temporarily unavailable. Please retry indexing shortly.",
  qdrant: "Vector retrieval service is temporarily unavailable.",
};

// Independent circuit breakers for each external dependency
const registry = {
  llm: createDependencyBreaker("llm"),
  embedding: createDependencyBreaker("embedding"),
  qdrant: createDependencyBreaker("qdrant"),
};

/**
 * Executes an operation through the dependency's Opossum circuit breaker + bounded retry.
 */
async function executeWithBreaker(dependency, fn, options = {}) {
  const entry = registry[dependency];
  if (!entry) {
    return fn();
  }

  const { breaker, retryConfig } = entry;
  const { correlationId = null, idempotent = true, retry = {} } = options;
  const mergedRetry = { ...retryConfig, ...retry };

  const runTask = () =>
    breaker.fire(() =>
      retryWithBackoff(fn, {
        ...mergedRetry,
        idempotent,
        shouldRetry: options.shouldRetry || isTransientError,
        isCircuitOpen: () => breaker.opened,
      })
    );

  try {
    if (correlationId) {
      return await correlationStorage.run({ correlationId }, runTask);
    }
    return await runTask();
  } catch (err) {
    if (err?.code === "EOPENBREAKER" || breaker.opened) {
      throw new DependencyUnavailableError(
        dependency,
        DEPENDENCY_MESSAGES[dependency] || `${dependency} service is temporarily unavailable.`
      );
    }
    throw err;
  }
}

/**
 * Returns safe diagnostic state & counters for all circuit breakers (no secrets/internal URLs).
 */
function getCircuitBreakerHealth() {
  const result = {};
  for (const [name, { breaker }] of Object.entries(registry)) {
    const stats = breaker.stats || {};
    result[name] = {
      state: getBreakerStateLabel(breaker),
      enabled: breaker.enabled,
      stats: {
        fires: stats.fires || 0,
        successes: stats.successes || 0,
        failures: stats.failures || 0,
        timeouts: stats.timeouts || 0,
        rejects: stats.rejects || 0,
      },
    };
  }
  return result;
}

module.exports = {
  DependencyUnavailableError,
  getCircuitConfig,
  createDependencyBreaker,
  executeWithBreaker,
  getCircuitBreakerHealth,
  registry,
};

