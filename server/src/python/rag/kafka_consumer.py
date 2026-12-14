"""Standalone Kafka Consumer for Asynchronous Schema Extraction & RAG Indexing.

Consumes `schema.sync.requested` events, ensures the target database engine is
registered in `engine_manager`, executes failure-safe versioned re-indexing via
`reindex_database_schema`, updates `schema_version` in Postgres, and commits
offsets manually. Repeated failures are routed to `schema.sync.dlq`.

Run from `server/src/python`:
    python -m rag.kafka_consumer
"""

from __future__ import annotations

import base64
import hashlib
import json
import logging
import os
import signal
import sys
import tempfile
import time
from typing import Any, Dict, Optional

# Ensure `src/python` is on sys.path when invoked directly
CURRENT_DIR = os.path.dirname(os.path.abspath(__file__))
PYTHON_ROOT = os.path.dirname(CURRENT_DIR)
if PYTHON_ROOT not in sys.path:
    sys.path.insert(0, PYTHON_ROOT)

try:
    from dotenv import load_dotenv

    load_dotenv(os.path.join(os.path.dirname(os.path.dirname(PYTHON_ROOT)), ".env"))
except Exception:
    pass

import psycopg
from confluent_kafka import Consumer, KafkaError, Producer
from cryptography.hazmat.primitives.ciphers.aead import AESGCM

from database_engine.engine_manager import engine_manager
from rag.schema_ingestion import reindex_database_schema

logging.basicConfig(
    level=logging.INFO,
    format="%(asctime)s [kafka-consumer] %(levelname)s: %(message)s",
)
logger = logging.getLogger("askdb.kafka_consumer")

ENCRYPTED_PREFIX = "enc:v1:"
DEFAULT_SYNC_TOPIC = "schema.sync.requested"
DEFAULT_DLQ_TOPIC = "schema.sync.dlq"
DEFAULT_GROUP_ID = "askdb-rag-indexers"
MAX_RETRIES = 3

_RUNNING = True


def _get_encryption_key() -> bytes:
    """Derives the 32-byte AES-256 key matching server/src/js/utils/crypto.js."""
    raw_key = os.getenv("TOKEN_ENCRYPTION_KEY") or (
        os.getenv("JWT_SECRET") if os.getenv("NODE_ENV") != "production" else None
    )
    if not raw_key or not raw_key.strip():
        raise RuntimeError(
            "TOKEN_ENCRYPTION_KEY environment variable is required to decrypt credentials."
        )

    trimmed = raw_key.strip()
    if len(trimmed) == 64:
        try:
            return bytes.fromhex(trimmed)
        except ValueError:
            pass

    return hashlib.sha256(trimmed.encode("utf-8")).digest()


def decrypt_credential(stored_value: Optional[str]) -> Optional[str]:
    """Decrypts `enc:v1:<iv>:<tag>:<ciphertext>` credentials encrypted by Node.js."""
    if stored_value is None:
        return None
    text = str(stored_value)
    if text == "" or not text.startswith(ENCRYPTED_PREFIX):
        return text

    payload = text[len(ENCRYPTED_PREFIX) :]
    parts = payload.split(":")
    if len(parts) != 3:
        raise ValueError("Malformed encrypted credential format.")

    iv = base64.b64decode(parts[0])
    auth_tag = base64.b64decode(parts[1])
    ciphertext = base64.b64decode(parts[2])

    key = _get_encryption_key()
    aesgcm = AESGCM(key)
    plaintext = aesgcm.decrypt(iv, ciphertext + auth_tag, None)
    return plaintext.decode("utf-8")


def _materialize_ca_cert() -> Optional[str]:
    """Decodes KAFKA_CA_CERT_BASE64 to a temp PEM file for confluent_kafka."""
    ca_b64 = (os.getenv("KAFKA_CA_CERT_BASE64") or "").strip()
    if not ca_b64:
        return None

    ca_pem = base64.b64decode(ca_b64).decode("utf-8")
    ca_path = os.path.join(tempfile.gettempdir(), "kafka-ca.pem")
    with open(ca_path, "w", encoding="utf-8") as f:
        f.write(ca_pem)
    try:
        os.chmod(ca_path, 0o600)
    except OSError:
        pass
    return ca_path


def _build_kafka_client_config(ca_path: Optional[str]) -> Dict[str, Any]:
    brokers = (os.getenv("KAFKA_BROKERS") or "").strip()
    if not brokers:
        raise RuntimeError("KAFKA_BROKERS environment variable is required.")

    conf: Dict[str, Any] = {
        "bootstrap.servers": brokers,
    }

    username = os.getenv("KAFKA_SASL_USERNAME")
    password = os.getenv("KAFKA_SASL_PASSWORD")
    protocol = (os.getenv("KAFKA_SECURITY_PROTOCOL") or "").strip().upper()

    if not protocol:
        protocol = "SASL_SSL" if (username and password) else "PLAINTEXT"

    if protocol != "PLAINTEXT":
        conf["security.protocol"] = protocol

    if ca_path:
        conf["ssl.ca.location"] = ca_path

    if username and password:
        conf["sasl.mechanisms"] = (os.getenv("KAFKA_SASL_MECHANISM") or "SCRAM-SHA-256").strip()
        conf["sasl.username"] = username
        conf["sasl.password"] = password

    return conf


def _get_pg_dsn() -> str:
    dsn = (os.getenv("DB_CONNECTION_STRING") or "").strip()
    if not dsn:
        raise RuntimeError("DB_CONNECTION_STRING environment variable is required.")
    return dsn


def _fetch_connection_row(user_id: str, database_id: str) -> Optional[Dict[str, Any]]:
    """Fetches a database connection record from PostgreSQL."""
    with psycopg.connect(_get_pg_dsn()) as conn:
        with conn.cursor() as cur:
            cur.execute(
                """
                SELECT id, user_id, type, host, port, database_name, username, password, ssl, pooling
                FROM public.database_connections
                WHERE id = %s AND user_id = %s
                """,
                (int(database_id), int(user_id)),
            )
            row = cur.fetchone()
            if not row:
                return None
            return {
                "id": row[0],
                "user_id": row[1],
                "type": row[2],
                "host": row[3],
                "port": row[4],
                "database_name": row[5],
                "username": row[6],
                "password": row[7],
                "ssl": row[8],
                "pooling": row[9],
            }


def _update_schema_version(user_id: str, database_id: str, active_version: int) -> None:
    """Persists the active Qdrant schema_version back to PostgreSQL."""
    with psycopg.connect(_get_pg_dsn()) as conn:
        with conn.cursor() as cur:
            cur.execute(
                """
                UPDATE public.database_connections
                SET schema_version = %s, updated_at = NOW()
                WHERE id = %s AND user_id = %s
                """,
                (int(active_version), int(database_id), int(user_id)),
            )
        conn.commit()


def _ensure_engine_registered(user_id: str, database_id: str) -> None:
    """Ensures an active SQLAlchemy engine exists in engine_manager for this connection."""
    status = engine_manager.get_connection_status(user_id, database_id)
    if status.get("active"):
        return

    row = _fetch_connection_row(user_id, database_id)
    if not row:
        raise ValueError(
            f"Connection {database_id} for user {user_id} was not found in database_connections."
        )

    config = {
        "type": row["type"],
        "host": row["host"],
        "port": row["port"],
        "database_name": row["database_name"],
        "username": row["username"],
        "password": decrypt_credential(row["password"]),
        "ssl": row["ssl"],
        "pooling": row["pooling"],
        "filePath": row["host"],
    }
    engine_manager.create_engine(user_id, database_id, config)


def _process_schema_sync(payload: Dict[str, Any]) -> Dict[str, Any]:
    user_id = str(payload.get("userId") or payload.get("user_id") or "").strip()
    database_id = str(
        payload.get("databaseId")
        or payload.get("database_id")
        or payload.get("connectionId")
        or ""
    ).strip()
    if not user_id or not database_id:
        raise ValueError("Message payload missing required 'userId' or 'databaseId'.")

    enrich = bool(payload.get("enrich", False))
    safe_swap = bool(payload.get("safeSwap", True))

    _ensure_engine_registered(user_id, database_id)

    result = reindex_database_schema(
        user_id=user_id,
        database_id=database_id,
        enrich=enrich,
        safe_swap=safe_swap,
    )
    if not result.get("success"):
        raise RuntimeError(result.get("error") or "reindex_database_schema returned failure")

    active_version = result.get("active_version")
    if active_version:
        _update_schema_version(user_id, database_id, int(active_version))

    return result


def _send_to_dlq(
    dlq_producer: Producer,
    dlq_topic: str,
    raw_value: Optional[bytes],
    raw_key: Optional[bytes],
    error_message: str,
    attempts: int,
) -> None:
    try:
        decoded_payload: Any
        if raw_value is not None:
            text = raw_value.decode("utf-8", errors="replace")
            try:
                decoded_payload = json.loads(text)
            except Exception:
                decoded_payload = text
        else:
            decoded_payload = None

        dlq_body = {
            "originalPayload": decoded_payload,
            "error": error_message,
            "attempts": attempts,
            "failedAt": time.strftime("%Y-%m-%dT%H:%M:%SZ", time.gmtime()),
        }
        dlq_producer.produce(
            dlq_topic,
            key=raw_key,
            value=json.dumps(dlq_body).encode("utf-8"),
        )
        dlq_producer.flush(5)
        logger.warning(f"Routed failed message to DLQ '{dlq_topic}': {error_message}")
    except Exception as dlq_err:
        logger.error(f"Failed to publish message to DLQ '{dlq_topic}': {dlq_err}")


def run_consumer() -> None:
    global _RUNNING

    def _handle_signal(signum, _frame):
        global _RUNNING
        logger.info(f"Received signal {signum}, shutting down Kafka consumer...")
        _RUNNING = False

    signal.signal(signal.SIGINT, _handle_signal)
    signal.signal(signal.SIGTERM, _handle_signal)

    ca_path = _materialize_ca_cert()
    base_conf = _build_kafka_client_config(ca_path)

    sync_topic = (os.getenv("KAFKA_TOPIC_SCHEMA_SYNC") or DEFAULT_SYNC_TOPIC).strip()
    dlq_topic = (os.getenv("KAFKA_TOPIC_SCHEMA_DLQ") or DEFAULT_DLQ_TOPIC).strip()
    group_id = (os.getenv("KAFKA_CONSUMER_GROUP") or DEFAULT_GROUP_ID).strip()

    consumer_conf = {
        **base_conf,
        "group.id": group_id,
        "enable.auto.commit": False,
        "auto.offset.reset": "earliest",
    }
    consumer = Consumer(consumer_conf)
    dlq_producer = Producer(base_conf)

    consumer.subscribe([sync_topic])
    logger.info(f"Subscribed to '{sync_topic}' (group='{group_id}', dlq='{dlq_topic}').")

    try:
        while _RUNNING:
            msg = consumer.poll(timeout=1.0)
            if msg is None:
                continue

            msg_error = msg.error()
            if msg_error is not None:
                if msg_error.code() == KafkaError._PARTITION_EOF:
                    continue
                logger.error(f"Kafka consumer error: {msg_error}")
                continue

            raw_value = msg.value()
            raw_key = msg.key()

            try:
                payload = json.loads((raw_value or b"{}").decode("utf-8"))
                if not isinstance(payload, dict):
                    raise ValueError("Kafka message value must be a JSON object.")
            except Exception as parse_err:
                _send_to_dlq(
                    dlq_producer,
                    dlq_topic,
                    raw_value,
                    raw_key,
                    f"Malformed JSON payload: {parse_err}",
                    attempts=1,
                )
                consumer.commit(message=msg, asynchronous=False)
                continue

            last_error: Optional[Exception] = None
            for attempt in range(1, MAX_RETRIES + 1):
                try:
                    res = _process_schema_sync(payload)
                    logger.info(
                        f"Indexed database={payload.get('databaseId')} "
                        f"active_version={res.get('active_version')} "
                        f"(attempt {attempt}/{MAX_RETRIES})"
                    )
                    last_error = None
                    break
                except Exception as exc:
                    last_error = exc
                    logger.warning(
                        f"Schema sync failed for database={payload.get('databaseId')} "
                        f"(attempt {attempt}/{MAX_RETRIES}): {exc}"
                    )
                    if attempt < MAX_RETRIES:
                        time.sleep(min(2 ** (attempt - 1), 5))

            if last_error is not None:
                _send_to_dlq(
                    dlq_producer,
                    dlq_topic,
                    raw_value,
                    raw_key,
                    str(last_error),
                    attempts=MAX_RETRIES,
                )

            consumer.commit(message=msg, asynchronous=False)
    finally:
        logger.info("Closing Kafka consumer and disposing SQLAlchemy engines...")
        try:
            consumer.close()
        except Exception:
            pass
        try:
            dlq_producer.flush(5)
        except Exception:
            pass
        engine_manager.dispose_all()
        logger.info("Kafka consumer stopped cleanly.")


if __name__ == "__main__":
    run_consumer()

