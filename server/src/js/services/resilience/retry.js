const NON_RETRYABLE_STATUS_CODES = new Set([400, 401, 403, 404, 422]);
const RETRYABLE_STATUS_CODES = new Set([408, 429, 500, 502, 503, 504]);
const RETRYABLE_NETWORK_CODES = new Set([
  "ECONNRESET",
  "ETIMEDOUT",
  "ECONNREFUSED",
  "ENOTFOUND",
  "EAI_AGAIN",
  "EPIPE",
  "ECONNABORTED",
]);

function getErrorStatusCode(err) {
  const raw = err?.statusCode ?? err?.status ?? err?.response?.status ?? null;
  const parsed = Number(raw);
  return Number.isFinite(parsed) && parsed > 0 ? parsed : null;
}

/**
 * Determines whether an error is transient and safe to retry.
 * Never retries auth errors, validation errors, ordinary 4xx responses, or open circuits.
 */
function isTransientError(err) {
  if (!err) return false;
  if (err.code === "EOPENBREAKER" || err.isCircuitOpen || err.nonRetryable) {
    return false;
  }
  if (err.name === "ValidationError") {
    return false;
  }

  const statusCode = getErrorStatusCode(err);
  if (statusCode !== null) {
    if (NON_RETRYABLE_STATUS_CODES.has(statusCode)) return false;
    if (RETRYABLE_STATUS_CODES.has(statusCode)) return true;
    if (statusCode >= 400 && statusCode < 500) return false;
  }

  if (err.code && RETRYABLE_NETWORK_CODES.has(String(err.code).toUpperCase())) {
    return true;
  }

  const msg = String(err.message || "").toLowerCase();
  if (
    msg.includes("unauthorized") ||
    msg.includes("forbidden") ||
    msg.includes("invalid api key") ||
    msg.includes("authentication failed") ||
    msg.includes("validation") ||
    msg.includes("syntax error") ||
    msg.includes("invalid credentials")
  ) {
    return false;
  }

  return (
    msg.includes("connection reset") ||
    msg.includes("timed out") ||
    msg.includes("timeout") ||
    msg.includes("rate limit") ||
    msg.includes("too many requests") ||
    msg.includes("service unavailable") ||
    msg.includes("temporarily unavailable") ||
    msg.includes("bad gateway") ||
    msg.includes("econnreset") ||
    msg.includes("econnrefused")
  );
}

/**
 * Extracts Retry-After delay in milliseconds if provided as seconds or HTTP-date.
 */
function parseRetryAfterMs(err, maxDelayMs = 10000) {
  const header =
    err?.retryAfter ??
    err?.headers?.["retry-after"] ??
    err?.response?.headers?.["retry-after"] ??
    null;

  if (header === null || header === undefined || header === "") return 0;

  const numericSeconds = Number(header);
  if (Number.isFinite(numericSeconds) && numericSeconds >= 0) {
    return Math.min(maxDelayMs, Math.round(numericSeconds * 1000));
  }

  const parsedDate = Date.parse(String(header));
  if (Number.isFinite(parsedDate)) {
    const diff = parsedDate - Date.now();
    return diff > 0 ? Math.min(maxDelayMs, diff) : 0;
  }

  return 0;
}

/**
 * Computes exponential backoff with full/bounded random jitter, respecting Retry-After.
 */
function computeBackoffDelayMs(attempt, { baseDelayMs = 250, maxDelayMs = 5000, retryAfterMs = 0 } = {}) {
  const exp = baseDelayMs * Math.pow(2, attempt);
  const jitter = Math.floor(Math.random() * Math.max(1, baseDelayMs));
  const backoff = Math.min(maxDelayMs, exp + jitter);
  if (retryAfterMs > 0) {
    return Math.min(maxDelayMs, Math.max(backoff, retryAfterMs));
  }
  return backoff;
}

function sleep(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

/**
 * Executes an async operation with bounded exponential backoff and jitter.
 */
async function retryWithBackoff(fn, options = {}) {
  const {
    maxRetries = 2,
    baseDelayMs = 250,
    maxDelayMs = 5000,
    idempotent = true,
    shouldRetry = isTransientError,
    isCircuitOpen = null,
    sleepFn = sleep,
  } = options;

  const allowedRetries = idempotent ? Math.max(0, maxRetries) : 0;
  let lastError;

  for (let attempt = 0; attempt <= allowedRetries; attempt++) {
    if (isCircuitOpen && isCircuitOpen()) {
      const openErr = new Error("Circuit breaker is open; aborting retry attempt.");
      openErr.code = "EOPENBREAKER";
      openErr.isCircuitOpen = true;
      throw openErr;
    }

    try {
      return await fn(attempt);
    } catch (err) {
      lastError = err;
      if (attempt >= allowedRetries || !shouldRetry(err)) {
        throw err;
      }
      if (isCircuitOpen && isCircuitOpen()) {
        throw err;
      }

      const retryAfterMs = parseRetryAfterMs(err, maxDelayMs);
      const delayMs = computeBackoffDelayMs(attempt, {
        baseDelayMs,
        maxDelayMs,
        retryAfterMs,
      });
      await sleepFn(delayMs);
    }
  }

  throw lastError;
}

module.exports = {
  isTransientError,
  parseRetryAfterMs,
  computeBackoffDelayMs,
  retryWithBackoff,
};

