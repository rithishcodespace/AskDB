"""Connection Tester for SQLAlchemy database connectivity.

Executes lightweight SELECT 1 query to verify connectivity.
Disposes temporary engines and sanitizes error messages to protect credentials.
"""

import random
import re
import time
from typing import Any, Dict, Optional
from sqlalchemy import text
from sqlalchemy.engine import Engine
from .connection_factory import ConnectionFactory


def _is_transient_connect_error(error: Exception) -> bool:
    """Return True only for transient connection timeouts/resets safe to retry."""
    msg = str(error).lower()
    permanent_markers = (
        "network is unreachable",
        "connection refused",
        "failed to resolve host",
        "name or service not known",
        "nodename nor servname",
        "authentication failed",
        "access denied",
        "does not exist",
        "invalid",
    )
    if any(m in msg for m in permanent_markers):
        return False
    return (
        "timeout" in msg
        or "timed out" in msg
        or "temporarily unavailable" in msg
        or "connection reset" in msg
    )


def sanitize_error_message(error: Exception, raw_config: Optional[Dict[str, Any]] = None) -> str:
    """Sanitize error message to ensure no credentials or sensitive URLs leak."""
    msg = str(error)

    # If raw config had a password, scrub it
    if raw_config:
        password = raw_config.get("password")
        if password and str(password) in msg:
            msg = msg.replace(str(password), "******")

    # Scrub standard URI patterns with passwords (user:pass@host)
    msg = re.sub(r"://([^:@\s]+):([^@\s]+)@", r"://\1:******@", msg)
    msg = re.sub(r"password=([^\s,;]+)", "password=******", msg, flags=re.IGNORECASE)

    cleaned = msg.strip()
    if not cleaned:
        return "Failed to establish database connection"

    lower = cleaned.lower()
    if "network is unreachable" in lower and ":" in cleaned and "session pooler host" not in lower:
        cleaned += (
            " (The database host resolved to an IPv6 address that is unreachable from this server. "
            "If using Supabase on Render, use the IPv4-compatible Session Pooler host instead of the direct db.*.supabase.co host.)"
        )
    elif (
        "connection refused" in lower
        and ("127.0.0.1" in lower or "localhost" in lower)
        and "inside this runtime" not in lower
    ):
        cleaned += (
            " (No database server is accepting connections on localhost/127.0.0.1 inside this runtime.)"
        )

    return cleaned


class ConnectionTester:
    """Tests connectivity to a target database."""

    @classmethod
    def test_connection(cls, config: Dict[str, Any], max_retries: int = 1) -> Dict[str, Any]:
        """Test database connection by creating a temporary engine and running SELECT 1.

        Always disposes the temporary engine in a finally block.
        Retries only transient timeouts/resets with bounded exponential backoff + jitter.
        """
        attempts = max(1, max_retries + 1)
        last_error: Optional[Exception] = None

        for attempt in range(attempts):
            engine: Optional[Engine] = None
            try:
                # Create a temporary engine with NullPool
                engine = ConnectionFactory.create_engine(config, is_temporary=True)

                start_time = time.perf_counter()
                with engine.connect() as conn:
                    conn.execute(text("SELECT 1"))
                latency_ms = round((time.perf_counter() - start_time) * 1000, 2)

                return {
                    "success": True,
                    "message": "Database connection test successful",
                    "latency_ms": latency_ms,
                }
            except Exception as e:
                last_error = e
                if attempt + 1 >= attempts or not _is_transient_connect_error(e):
                    return {
                        "success": False,
                        "error": sanitize_error_message(e, config),
                    }
                delay = min(2.0, (0.3 * (2 ** attempt)) + random.uniform(0, 0.2))
                time.sleep(delay)
            finally:
                if engine is not None:
                    try:
                        engine.dispose()
                    except Exception:
                        pass

        return {
            "success": False,
            "error": sanitize_error_message(last_error or RuntimeError("Connection failed"), config),
        }

    @classmethod
    def test_existing_engine(cls, engine: Engine, max_retries: int = 1) -> Dict[str, Any]:
        """Test an existing registered Engine by running SELECT 1.

        Does NOT dispose the engine.
        """
        attempts = max(1, max_retries + 1)
        last_error: Optional[Exception] = None

        for attempt in range(attempts):
            try:
                start_time = time.perf_counter()
                with engine.connect() as conn:
                    conn.execute(text("SELECT 1"))
                latency_ms = round((time.perf_counter() - start_time) * 1000, 2)

                return {
                    "success": True,
                    "message": "Database ping successful",
                    "latency_ms": latency_ms,
                }
            except Exception as e:
                last_error = e
                if attempt + 1 >= attempts or not _is_transient_connect_error(e):
                    return {
                        "success": False,
                        "error": sanitize_error_message(e),
                    }
                delay = min(2.0, (0.3 * (2 ** attempt)) + random.uniform(0, 0.2))
                time.sleep(delay)

        return {
            "success": False,
            "error": sanitize_error_message(last_error or RuntimeError("Database ping failed")),
        }

