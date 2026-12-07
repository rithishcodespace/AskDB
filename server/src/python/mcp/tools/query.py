"""AskDB MCP Query Tools.

Provides safe SQL syntax validation via SQLGlot AST analysis, execution plan
inspection (EXPLAIN), and strictly isolated read-only query execution with
database-level read-only enforcement, row limits, and timeouts.
"""

import threading
import time
from typing import Any, Dict, List, Optional
from sqlalchemy import text
import sqlglot
from sqlglot import exp

from agent.cancellation import cancellation_registry
from guardrails.sql_guard import SQLGuard, FORBIDDEN_MUTATION_NODES, DANGEROUS_FUNCTIONS
from .connection import _resolve_engine
from .schema import _json_safe


def _check_readonly_ast(sql: str, dialect: Optional[str] = None) -> tuple[bool, str, Optional[str]]:
    """Parse SQL with SQLGlot and verify it contains exactly one read-only SELECT query."""
    guard = SQLGuard(default_dialect=dialect)
    res = guard.validate(sql, dialect=dialect)
    return res.allowed, res.message, res.statement_type


def validate_sql(sql: str, dialect: Optional[str] = None) -> Dict[str, Any]:
    """Validate SQL syntax and verify query is strictly read-only using SQLGlot AST parsing.

    Args:
        sql: SQL query string to validate.
        dialect: Optional target database dialect (postgresql, mysql, sqlite).

    Returns:
        Structured validation response indicating whether query is valid and read-only.
    """
    guard = SQLGuard(default_dialect=dialect)
    return guard.validate(sql, dialect=dialect).to_dict()


def explain_query(user_id: str, connection_id: str, sql: str) -> Dict[str, Any]:
    """Run EXPLAIN on a SELECT query to inspect query execution plan and table scans.

    Args:
        user_id: Authenticated user ID or guest session.
        connection_id: Database connection ID.
        sql: SELECT query to explain.

    Returns:
        Execution plan output lines and dialect information.
    """
    # Pre-flight security check
    valid, error_msg, _ = _check_readonly_ast(sql)
    if not valid:
        return {
            "success": False,
            "error": f"Security validation failed: {error_msg}",
            "plan": [],
        }

    engine = _resolve_engine(user_id, connection_id)
    dialect_name = engine.dialect.name
    clean_sql = sql.strip().rstrip(";")

    if dialect_name == "sqlite":
        explain_sql = f"EXPLAIN QUERY PLAN {clean_sql}"
    elif dialect_name == "postgresql":
        explain_sql = f"EXPLAIN (FORMAT TEXT) {clean_sql}"
    else:
        explain_sql = f"EXPLAIN {clean_sql}"

    try:
        with engine.connect() as conn:
            result = conn.execute(text(explain_sql))
            rows = result.fetchall()

        plan_lines: List[str] = []
        for row in rows:
            if isinstance(row[0], str):
                plan_lines.append(row[0])
            else:
                plan_lines.append(" | ".join(str(val) for val in row))

        return {
            "success": True,
            "dialect": dialect_name,
            "plan": plan_lines,
            "line_count": len(plan_lines),
        }
    except Exception as exc:
        return {
            "success": False,
            "dialect": dialect_name,
            "error": f"Failed to explain query: {exc}",
            "plan": [],
        }


def execute_readonly_query(
    user_id: str,
    connection_id: str,
    sql: str,
    max_rows: int = 100,
    timeout_seconds: float = 10.0,
    cancel_event: Optional[threading.Event] = None,
    correlation_id: Optional[str] = None,
) -> Dict[str, Any]:
    """Safely execute a verified SELECT query with timeouts and row limits.

    Uses both AST validation and database-level read-only permissions.

    Args:
        user_id: Authenticated user ID or guest session.
        connection_id: Database connection ID.
        sql: SELECT query to execute.
        max_rows: Maximum rows to return (default 100, max 1000).
        timeout_seconds: Maximum allowed query duration (default 10.0s).

    Returns:
        Structured result with column names, formatted rows, latency, and truncation status.
    """
    # 1. AST Security Validation: Never execute queries that fail validation
    valid, error_msg, _ = _check_readonly_ast(sql)
    if not valid:
        return {
            "success": False,
            "error": f"Security validation failed: {error_msg}",
            "columns": [],
            "rows": [],
            "row_count": 0,
            "execution_time_ms": 0,
            "truncated": False,
        }

    safe_max_rows = max(1, min(max_rows, 1000))
    engine = _resolve_engine(user_id, connection_id)
    dialect_name = engine.dialect.name
    clean_sql = sql.strip().rstrip(";")
    start_time = time.perf_counter()

    if cancel_event is not None and cancel_event.is_set():
        return {
            "success": False,
            "cancelled": True,
            "error": "Query cancelled by user.",
            "columns": [],
            "rows": [],
            "row_count": 0,
            "execution_time_ms": 0,
            "truncated": False,
        }

    try:
        with engine.connect() as conn:
            # 2. Database-level read-only permission enforcement where supported
            backend_pid: Optional[int] = None
            try:
                if dialect_name == "postgresql":
                    # Set transaction read-only and statement timeout
                    conn.execute(text("SET TRANSACTION READ ONLY"))
                    ms_timeout = int(timeout_seconds * 1000)
                    conn.execute(text(f"SET LOCAL statement_timeout = {ms_timeout}"))
                    backend_pid = conn.execute(text("SELECT pg_backend_pid()")).scalar()
                elif dialect_name == "mysql":
                    conn.execute(text("SET TRANSACTION READ ONLY"))
                    ms_timeout = int(timeout_seconds * 1000)
                    conn.execute(text(f"SET max_execution_time = {ms_timeout}"))
                    backend_pid = conn.execute(text("SELECT CONNECTION_ID()")).scalar()
            except Exception:
                pass  # Fall back to AST validation if session configuration fails

            # Register DBAPI / backend query cancellation callback
            if correlation_id:
                raw_conn = getattr(conn, "connection", None)
                driver_conn = (
                    getattr(raw_conn, "driver_connection", None)
                    or getattr(raw_conn, "dbapi_connection", None)
                    or raw_conn
                )

                def _cancel_active_db_query() -> None:
                    # 1. Try native DBAPI cancel/interrupt (psycopg, psycopg2, sqlite3)
                    if dialect_name == "sqlite" and hasattr(driver_conn, "interrupt"):
                        try:
                            driver_conn.interrupt()
                            return
                        except Exception:
                            pass
                    if dialect_name == "postgresql" and hasattr(driver_conn, "cancel"):
                        try:
                            driver_conn.cancel()
                            return
                        except Exception:
                            pass
                    # 2. Fallback: issue server-side cancel via a fresh connection
                    if backend_pid is not None:
                        try:
                            with engine.connect() as cancel_conn:
                                if dialect_name == "postgresql":
                                    cancel_conn.execute(
                                        text("SELECT pg_cancel_backend(:pid)"),
                                        {"pid": int(backend_pid)},
                                    )
                                elif dialect_name == "mysql":
                                    cancel_conn.execute(
                                        text(f"KILL QUERY {int(backend_pid)}")
                                    )
                        except Exception:
                            pass

                cancellation_registry.set_db_canceller(
                    correlation_id, _cancel_active_db_query
                )

            try:
                # 3. Execute query safely
                result = conn.execute(text(clean_sql))
                columns = list(result.keys())

                # Fetch up to safe_max_rows + 1 to detect result truncation
                fetched_rows = result.fetchmany(safe_max_rows + 1)
            finally:
                if correlation_id:
                    cancellation_registry.clear_db_canceller(correlation_id)

            if cancel_event is not None and cancel_event.is_set():
                duration_ms = round((time.perf_counter() - start_time) * 1000, 2)
                return {
                    "success": False,
                    "cancelled": True,
                    "error": "Query cancelled by user.",
                    "columns": [],
                    "rows": [],
                    "row_count": 0,
                    "execution_time_ms": duration_ms,
                    "truncated": False,
                }

            is_truncated = len(fetched_rows) > safe_max_rows
            final_rows = fetched_rows[:safe_max_rows]

            serialized_rows = []
            for row in final_rows:
                serialized_rows.append([_json_safe(val) for val in row])

        duration_ms = round((time.perf_counter() - start_time) * 1000, 2)

        return {
            "success": True,
            "columns": columns,
            "rows": serialized_rows,
            "row_count": len(serialized_rows),
            "execution_time_ms": duration_ms,
            "truncated": is_truncated,
            "max_rows": safe_max_rows,
        }
    except Exception as exc:
        duration_ms = round((time.perf_counter() - start_time) * 1000, 2)
        if cancel_event is not None and cancel_event.is_set():
            return {
                "success": False,
                "cancelled": True,
                "error": "Query cancelled by user.",
                "columns": [],
                "rows": [],
                "row_count": 0,
                "execution_time_ms": duration_ms,
                "truncated": False,
            }
        return {
            "success": False,
            "error": f"Database execution error: {exc}",
            "columns": [],
            "rows": [],
            "row_count": 0,
            "execution_time_ms": duration_ms,
            "truncated": False,
        }
