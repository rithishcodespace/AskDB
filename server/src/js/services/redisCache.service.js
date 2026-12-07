const crypto = require("crypto");
const { createClient } = require("redis");

const DEFAULT_TTL_SECONDS = 180;
const rawTtl = parseInt(process.env.QUERY_CACHE_TTL_SECONDS || "", 10);
const QUERY_CACHE_TTL_SECONDS =
  Number.isFinite(rawTtl) && rawTtl >= 10 && rawTtl <= 3600
    ? rawTtl
    : DEFAULT_TTL_SECONDS;

let redisClient = null;
let connectPromise = null;
let lastErrorLoggedAt = 0;

/**
 * Normalizes a natural-language prompt and builds a deterministic cache key
 * scoped by user, connection, and schema version.
 */
const buildQueryCacheKey = ({ userId, connectionId, schemaVersion = 1, prompt }) => {
  const normalizedPrompt = String(prompt || "")
    .trim()
    .replace(/\s+/g, " ")
    .toLowerCase();
  const promptHash = crypto
    .createHash("sha256")
    .update(normalizedPrompt)
    .digest("hex")
    .slice(0, 24);
  const safeUser = userId ? String(userId) : "anon";
  const safeConn = String(connectionId);
  const safeVer = Number.isFinite(Number(schemaVersion)) ? Number(schemaVersion) : 1;
  return `askdb:qcache:${safeUser}:${safeConn}:v${safeVer}:${promptHash}`;
};

/**
 * Lazily initializes and returns a connected node-redis client when REDIS_URL is configured.
 * Returns null if REDIS_URL is absent or Redis is currently unreachable.
 */
const getRedisClient = async () => {
  const redisUrl = process.env.REDIS_URL;
  if (!redisUrl) return null;

  if (redisClient?.isReady) {
    return redisClient;
  }

  if (!redisClient) {
    redisClient = createClient({
      url: redisUrl,
      socket: {
        connectTimeout: 2500,
        reconnectStrategy: (retries) => {
          if (retries > 5) return false;
          return Math.min(retries * 200, 1500);
        },
      },
    });

    redisClient.on("error", (err) => {
      const now = Date.now();
      if (now - lastErrorLoggedAt > 30000) {
        lastErrorLoggedAt = now;
        console.warn(`[redisCache] Redis notice: ${err.message}`);
      }
    });
  }

  if (!connectPromise) {
    connectPromise = redisClient
      .connect()
      .catch((err) => {
        console.warn(`[redisCache] Unable to connect to Redis: ${err.message}`);
        return null;
      })
      .finally(() => {
        connectPromise = null;
      });
  }

  await connectPromise;
  return redisClient?.isReady ? redisClient : null;
};

/**
 * Fetches a cached NL-to-SQL response payload from Redis.
 */
const getCachedQueryResult = async (params) => {
  try {
    const client = await getRedisClient();
    if (!client) return null;
    const key = buildQueryCacheKey(params);
    const raw = await client.get(key);
    if (!raw) return null;
    return JSON.parse(raw);
  } catch (err) {
    console.warn(`[redisCache] Read failed: ${err.message}`);
    return null;
  }
};

/**
 * Stores a successful NL-to-SQL response payload in Redis with a short TTL.
 */
const setCachedQueryResult = async (params, payload, ttlSeconds = QUERY_CACHE_TTL_SECONDS) => {
  try {
    const client = await getRedisClient();
    if (!client) return false;
    const key = buildQueryCacheKey(params);
    await client.set(key, JSON.stringify(payload), { EX: ttlSeconds });
    return true;
  } catch (err) {
    console.warn(`[redisCache] Write failed: ${err.message}`);
    return false;
  }
};

/**
 * Gracefully closes the Redis client during server shutdown.
 */
const disconnectRedis = async () => {
  if (redisClient) {
    try {
      if (redisClient.isOpen) {
        await redisClient.quit();
      }
    } catch {
      // Ignore shutdown errors
    } finally {
      redisClient = null;
      connectPromise = null;
    }
  }
};

module.exports = {
  QUERY_CACHE_TTL_SECONDS,
  buildQueryCacheKey,
  getRedisClient,
  getCachedQueryResult,
  setCachedQueryResult,
  disconnectRedis,
};

