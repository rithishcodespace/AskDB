"""AskDB MCP Connection Tools.

Provides database connectivity testing and metadata inspection tools for FastMCP.
Reuses existing SQLAlchemy EngineManager for isolated connection access.
"""

import os
import sys
import time
from typing import Any, Dict
from sqlalchemy import text
from sqlalchemy.engine import Engine

# Ensure src/python is in sys.path for database_engine import
_CURRENT_DIR = os.path.dirname(os.path.abspath(__file__))
_PYTHON_ROOT = os.path.dirname(os.path.dirname(_CURRENT_DIR))
if _PYTHON_ROOT not in sys.path:
    sys.path.insert(0, _PYTHON_ROOT)


def _resolve_engine(user_id: str, connection_id: str) -> Engine:
    """Resolve active SQLAlchemy Engine from EngineManager with user isolation."""
    from database_engine.engine_manager import engine_manager

    # Guard against multiple module aliases in sys.modules
    mgr = engine_manager
    if not mgr.get_engine(user_id, connection_id):
        for mod_name in (
            "database_engine.engine_manager",
            "src.python.database_engine.engine_manager",
            "python.database_engine.engine_manager",
        ):
            if mod_name in sys.modules:
                alt = getattr(sys.modules[mod_name], "engine_manager", None)
                if alt and alt.get_engine(user_id, connection_id):
                    mgr = alt
                    break

    active_engine = mgr.get_engine(user_id, connection_id)
    if active_engine is None:
        # Attempt auto-hydration from database_connections catalog
        try:
            import psycopg
            raw_conn_str = os.environ.get("DB_CONNECTION_STRING", "")
            if raw_conn_str:
                safe_url = raw_conn_str.replace("@2006@", "%402006@") if "@2006@" in raw_conn_str else raw_conn_str
                with psycopg.connect(safe_url) as app_db:
                    with app_db.cursor() as cur:
                        cur.execute(
                            "SELECT type, host, port, database_name, username, password, ssl, pooling FROM public.database_connections WHERE id = %s",
                            (int(str(connection_id).replace("conn-", "")),),
                        )
                        row = cur.fetchone()
                        if row:
                            cfg = {
                                "type": row[0],
                                "host": row[1],
                                "port": row[2],
                                "database_name": row[3],
                                "username": row[4],
                                "password": row[5],
                                "ssl": row[6],
                                "pooling": row[7],
                                "filePath": row[1],
                            }
                            mgr.create_engine(str(user_id), str(connection_id), cfg)
                            active_engine = mgr.get_engine(user_id, connection_id)
        except Exception:
            pass

    if active_engine is None:
        raise ValueError(
            f"No active database connection found for user '{user_id}' and connection '{connection_id}'. "
            "Please connect the database before executing tools."
        )
    return active_engine


def get_database_info(user_id: str, connection_id: str) -> Dict[str, Any]:
    """Retrieve database engine type, dialect, server version, and capabilities.

    Args:
        user_id: Authenticated user ID or guest session.
        connection_id: Database connection ID.

    Returns:
        Structured dictionary with engine, dialect, version, and driver information.
    """
    engine = _resolve_engine(user_id, connection_id)
    dialect_name = engine.dialect.name
    driver_name = engine.driver

    version_str = "unknown"
    database_name = None
    current_schema = None

    try:
        with engine.connect() as conn:
            if dialect_name == "postgresql":
                row = conn.execute(text("SELECT version(), current_database(), current_schema()")).fetchone()
                if row:
                    version_str = str(row[0])
                    database_name = str(row[1])
                    current_schema = str(row[2])
            elif dialect_name == "mysql":
                row = conn.execute(text("SELECT VERSION(), DATABASE()")).fetchone()
                if row:
                    version_str = str(row[0])
                    database_name = str(row[1])
                    current_schema = database_name
            elif dialect_name == "sqlite":
                row = conn.execute(text("SELECT sqlite_version()")).fetchone()
                if row:
                    version_str = f"SQLite {row[0]}"
                    database_name = "main"
                    current_schema = "main"
    except Exception as exc:
        version_str = f"Error querying server version: {exc}"

    return {
        "success": True,
        "engine": dialect_name,
        "dialect": dialect_name,
        "driver": driver_name,
        "version": version_str,
        "database_name": database_name,
        "current_schema": current_schema,
        "supports_schemas": dialect_name == "postgresql",
        "supports_transactions": True,
        "user_id": user_id,
        "connection_id": connection_id,
    }


def test_connection(user_id: str, connection_id: str) -> Dict[str, Any]:
    """Test database connectivity with a lightweight probe and measure latency.

    Args:
        user_id: Authenticated user ID or guest session.
        connection_id: Database connection ID.

    Returns:
        Structured dictionary with status, latency in milliseconds, and dialect.
    """
    try:
        engine = _resolve_engine(user_id, connection_id)
    except Exception as exc:
        return {
            "success": False,
            "status": "disconnected",
            "error": str(exc),
            "latency_ms": None,
        }

    start = time.perf_counter()
    try:
        with engine.connect() as conn:
            conn.execute(text("SELECT 1"))
        latency_ms = round((time.perf_counter() - start) * 1000, 2)
        return {
            "success": True,
            "status": "healthy",
            "dialect": engine.dialect.name,
            "latency_ms": latency_ms,
            "user_id": user_id,
            "connection_id": connection_id,
        }
    except Exception as exc:
        latency_ms = round((time.perf_counter() - start) * 1000, 2)
        return {
            "success": False,
            "status": "unhealthy",
            "error": str(exc),
            "latency_ms": latency_ms,
        }
