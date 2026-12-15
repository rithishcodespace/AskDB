const crypto = require("crypto");
const { Kafka, logLevel } = require("kafkajs");
const { recordKafkaEvent } = require("./metrics.service");

const DEFAULT_SCHEMA_SYNC_TOPIC = "schema.sync.requested";

let kafkaInstance = null;
let producer = null;
let isConnected = false;
let connectPromise = null;

function isKafkaEnabled() {
  return Boolean(process.env.KAFKA_BROKERS && process.env.KAFKA_BROKERS.trim());
}

function buildKafkaConfig() {
  const brokers = process.env.KAFKA_BROKERS.split(",")
    .map((b) => b.trim())
    .filter(Boolean);

  const config = {
    clientId: process.env.KAFKA_CLIENT_ID || "askdb-api",
    brokers,
    logLevel: logLevel.WARN,
    connectionTimeout: 10000,
    requestTimeout: 30000,
  };

  const securityProtocol = (process.env.KAFKA_SECURITY_PROTOCOL || "").toUpperCase();
  const caCertBase64 = process.env.KAFKA_CA_CERT_BASE64;

  if (caCertBase64 && caCertBase64.trim()) {
    const caCert = Buffer.from(caCertBase64.trim(), "base64").toString("utf8");
    config.ssl = {
      rejectUnauthorized: true,
      ca: [caCert],
    };
  } else if (securityProtocol.includes("SSL")) {
    config.ssl = true;
  }

  const username = process.env.KAFKA_SASL_USERNAME;
  const password = process.env.KAFKA_SASL_PASSWORD;
  if (username && password) {
    const mechanism = (process.env.KAFKA_SASL_MECHANISM || "SCRAM-SHA-256")
      .trim()
      .toLowerCase();
    config.sasl = {
      mechanism,
      username,
      password,
    };
  }

  return config;
}

/**
 * Connects the singleton Kafka producer if KAFKA_BROKERS is configured.
 */
async function connectKafkaProducer() {
  if (!isKafkaEnabled()) {
    return false;
  }

  if (isConnected && producer) {
    return true;
  }

  if (connectPromise) {
    return connectPromise;
  }

  connectPromise = (async () => {
    try {
      if (!kafkaInstance) {
        kafkaInstance = new Kafka(buildKafkaConfig());
      }
      if (!producer) {
        producer = kafkaInstance.producer({
          allowAutoTopicCreation: false,
        });
      }

      await producer.connect();
      isConnected = true;
      console.log("[kafkaProducer] Connected to Kafka broker(s).");
      return true;
    } catch (err) {
      isConnected = false;
      console.warn(`[kafkaProducer] Failed to connect to Kafka: ${err.message}`);
      return false;
    } finally {
      connectPromise = null;
    }
  })();

  return connectPromise;
}

/**
 * Disconnects the Kafka producer cleanly on server shutdown.
 */
async function disconnectKafkaProducer() {
  if (!producer || !isConnected) {
    return;
  }

  try {
    await producer.disconnect();
    isConnected = false;
    console.log("[kafkaProducer] Disconnected cleanly.");
  } catch (err) {
    console.warn(`[kafkaProducer] Error disconnecting producer: ${err.message}`);
  }
}

/**
 * Publishes a schema sync / re-indexing event partitioned by databaseId.
 */
async function publishSchemaSyncEvent({
  userId,
  databaseId,
  enrich = false,
  safeSwap = true,
  source = "api",
}) {
  if (!isKafkaEnabled()) {
    throw new Error("Kafka is not configured (KAFKA_BROKERS is empty)");
  }

  const topic = process.env.KAFKA_TOPIC_SCHEMA_SYNC || DEFAULT_SCHEMA_SYNC_TOPIC;
  const connected = await connectKafkaProducer();
  if (!connected || !producer) {
    recordKafkaEvent(topic, "failed");
    throw new Error("Kafka producer is not connected");
  }

  const eventId = crypto.randomUUID();
  const payload = {
    eventId,
    userId: String(userId),
    databaseId: String(databaseId),
    enrich: Boolean(enrich),
    safeSwap: Boolean(safeSwap),
    source,
    requestedAt: new Date().toISOString(),
  };

  try {
    await producer.send({
      topic,
      messages: [
        {
          key: String(databaseId),
          value: JSON.stringify(payload),
        },
      ],
    });
    recordKafkaEvent(topic, "published");
  } catch (err) {
    recordKafkaEvent(topic, "failed");
    throw err;
  }

  return {
    queued: true,
    topic,
    eventId,
    databaseId: String(databaseId),
  };
}

module.exports = {
  isKafkaEnabled,
  connectKafkaProducer,
  disconnectKafkaProducer,
  publishSchemaSyncEvent,
};

