const client = require("prom-client");

// Dedicated Prometheus Registry for AskDB
const register = new client.Registry(); // A Registry is a central collection that holds all your application's metrics.

register.setDefaultLabels({
  service: "askdb-backend",
});

// Collect default Node.js runtime metrics (CPU, memory, event loop lag, GC, handles)
client.collectDefaultMetrics({ register });

// 1. HTTP Request Counter
const httpRequestsTotal = new client.Counter({
  name: "askdb_http_requests_total",
  help: "Total number of HTTP requests handled by Express",
  labelNames: ["method", "route", "status_code"],
  registers: [register],
});

// 2. HTTP Request Duration Histogram
const httpRequestDurationSeconds = new client.Histogram({
  name: "askdb_http_request_duration_seconds",
  help: "Duration of HTTP requests in seconds",
  labelNames: ["method", "route", "status_code"],
  buckets: [0.01, 0.05, 0.1, 0.25, 0.5, 1, 2.5, 5, 10, 20],
  registers: [register],
});

// 3. NL-to-SQL Query Outcomes
const nl2sqlQueriesTotal = new client.Counter({
  name: "askdb_nl2sql_queries_total",
  help: "Total NL-to-SQL queries by outcome (success, error, blocked, cancelled)",
  labelNames: ["status"],
  registers: [register],
});

// 4. Redis Cache Events
const redisCacheEventsTotal = new client.Counter({
  name: "askdb_redis_cache_events_total",
  help: "Total Redis NL-to-SQL cache lookups by result (hit, miss)",
  labelNames: ["result"],
  registers: [register],
});

// 5. Kafka Producer Events
const kafkaEventsTotal = new client.Counter({
  name: "askdb_kafka_events_total",
  help: "Total Kafka schema sync events by topic and status (published, fallback, failed)",
  labelNames: ["topic", "status"],
  registers: [register],
});

// 6. Circuit Breaker States (0 = closed, 0.5 = half_open, 1 = open)
const circuitBreakerState = new client.Gauge({
  name: "askdb_circuit_breaker_state",
  help: "Current state of dependency circuit breakers (0=closed, 0.5=half_open, 1=open)",
  labelNames: ["breaker"],
  registers: [register],
});

// Initialize known circuit breakers to closed (0)
for (const breaker of ["llm", "embedding", "qdrant"]) {
  circuitBreakerState.set({ breaker }, 0);
}

/**
 * Extracts a bounded-cardinality Express route label (never raw IDs/query strings).
 */
function getBoundedRouteLabel(req) {
  if (req?.route?.path) {
    const base = req.baseUrl || "";
    const routePath = typeof req.route.path === "string" ? req.route.path : String(req.route.path);
    return `${base}${routePath}` || "/";
  }
  return "unmatched";
}

function recordHttpRequest({ method, route, statusCode, durationSeconds }) {
  try {
    const labels = {
      method: String(method || "GET").toUpperCase(),
      route: String(route || "unmatched"),
      status_code: String(statusCode || 500),
    };
    httpRequestsTotal.inc(labels);
    if (Number.isFinite(durationSeconds) && durationSeconds >= 0) {
      httpRequestDurationSeconds.observe(labels, durationSeconds);
    }
  } catch (_) {}
}

function recordNl2SqlQuery(status) {
  try {
    const normalized = ["success", "error", "blocked", "cancelled"].includes(status)
      ? status
      : "error";
    nl2sqlQueriesTotal.inc({ status: normalized });
  } catch (_) {}
}

function recordRedisCacheEvent(result) {
  try {
    const normalized = result === "hit" ? "hit" : "miss";
    redisCacheEventsTotal.inc({ result: normalized });
  } catch (_) {}
}

function recordKafkaEvent(topic, status) {
  try {
    const normalizedStatus = ["published", "fallback", "failed"].includes(status)
      ? status
      : "failed";
    kafkaEventsTotal.inc({
      topic: String(topic || "schema.sync.requested"),
      status: normalizedStatus,
    });
  } catch (_) {}
}

function setCircuitBreakerState(breaker, state) {
  try {
    let numericState = 0;
    if (typeof state === "number") {
      numericState = state;
    } else {
      const normalized = String(state || "").toLowerCase();
      if (normalized === "open") numericState = 1;
      else if (normalized === "half_open" || normalized === "halfopen") numericState = 0.5;
      else numericState = 0;
    }
    circuitBreakerState.set({ breaker: String(breaker || "unknown") }, numericState);
  } catch (_) {}
}

module.exports = {
  register,
  httpRequestsTotal,
  httpRequestDurationSeconds,
  nl2sqlQueriesTotal,
  redisCacheEventsTotal,
  kafkaEventsTotal,
  circuitBreakerState,
  getBoundedRouteLabel,
  recordHttpRequest,
  recordNl2SqlQuery,
  recordRedisCacheEvent,
  recordKafkaEvent,
  setCircuitBreakerState,
};

