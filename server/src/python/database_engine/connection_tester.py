"""Connection Tester for SQLAlchemy database connectivity.

Executes lightweight SELECT 1 query to verify connectivity.
Disposes temporary engines and sanitizes error messages to protect credentials.
"""

import re
import time
from typing import Any, Dict, Optional
from sqlalchemy import text
from sqlalchemy.engine import Engine
from .connection_factory import ConnectionFactory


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

    # Clean redundant internal trace prefixes
    cleaned = msg.strip()
    return cleaned if cleaned else "Failed to establish database connection"


class ConnectionTester:
    """Tests connectivity to a target database."""

    @classmethod
    def test_connection(cls, config: Dict[str, Any]) -> Dict[str, Any]:
        """Test database connection by creating a temporary engine and running SELECT 1.

        Always disposes the temporary engine in a finally block.

        Args:
            config: Database connection configuration.

        Returns:
            Dict[str, Any]: Structured result with success status, latency, or sanitized error.
        """
        engine: Optional[Engine] = None
        try:
            # Create a temporary engine with NullPool
            engine = ConnectionFactory.create_engine(config, is_temporary=True)

            start_time = time.perf_counter()
            # Execute lightweight probe
            with engine.connect() as conn:
                conn.execute(text("SELECT 1"))
            latency_ms = round((time.perf_counter() - start_time) * 1000, 2)

            return {
                "success": True,
                "message": "Database connection test successful",
                "latency_ms": latency_ms,
            }
        except Exception as e:
            return {
                "success": False,
                "error": sanitize_error_message(e, config),
            }
        finally:
            if engine is not None:
                try:
                    engine.dispose()
                except Exception:
                    pass

    @classmethod
    def test_existing_engine(cls, engine: Engine) -> Dict[str, Any]:
        """Test an existing registered Engine by running SELECT 1.

        Does NOT dispose the engine.
        """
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
            return {
                "success": False,
                "error": sanitize_error_message(e),
            }

