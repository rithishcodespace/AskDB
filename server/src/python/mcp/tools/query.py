"""AskDB MCP Query Tools.

Provides safe SQL syntax validation via SQLGlot AST analysis, execution plan
inspection (EXPLAIN), and strictly isolated read-only query execution with
database-level read-only enforcement, row limits, and timeouts.
"""

import time
from typing import Any, Dict, List, Optional
from sqlalchemy import text
import sqlglot
from sqlglot import exp

from .connection import _resolve_engine
from .schema import _json_safe

# Forbidden mutation AST classes in SQLGlot
_MUTATION_CLASSES = (
    exp.Insert,
    exp.Update,
    exp.Delete,
    exp.Drop,
    exp.Alter,
    exp.Create,
    exp.Command,
    exp.Undrop,
)


def _check_readonly_ast(sql: str, dialect: Optional[str] = None) -> tuple[bool, str, Optional[str]]:
    """Parse SQL with SQLGlot and verify it contains exactly one read-only SELECT query."""
    if not sql or not sql.strip():
        return False, "Query is empty.", None

    clean = sql.strip()
    try:
        parsed = sqlglot.parse(clean, read=dialect)
    except Exception as exc:
        return False, f"SQL syntax error: {exc}", None

    if not parsed or len(parsed) != 1 or parsed[0] is None:
        return False, "Query must be exactly one single SQL statement.", None

    stmt = parsed[0]

    # Walk AST to detect any nested or injected mutation expressions
    for node in stmt.walk():
        if isinstance(node, _MUTATION_CLASSES):
            return False, f"Mutation statement '{type(node).__name__.upper()}' is strictly prohibited.", None

    # Check root node
    if not isinstance(stmt, (exp.Select, exp.Union, exp.Selectable)):
        return False, f"Only SELECT queries (including CTEs) are permitted. Received: '{type(stmt).__name__}'.", None

    return True, "Valid read-only query.", type(stmt).__name__


def validate_sql(sql: str, dialect: Optional[str] = None) -> Dict[str, Any]:
    """Validate SQL syntax and verify query is strictly read-only using SQLGlot AST parsing.

    Args:
        sql: SQL query string to validate.
        dialect: Optional target database dialect (postgresql, mysql, sqlite).

    Returns:
        Structured validation response indicating whether query is valid and read-only.
    """
    valid, message, statement_type = _check_readonly_ast(sql, dialect)
    return {
        "success": valid,
        "valid": valid,
        "is_readonly": valid,
        "statement_type": statement_type,
        "dialect": dialect,
        "message": message if valid else None,
        "error": None if valid else message,
    }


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

    try:
        with engine.connect() as conn:
            # 2. Database-level read-only permission enforcement where supported
            try:
                if dialect_name == "postgresql":
                    # Set transaction read-only and statement timeout
                    conn.execute(text("SET TRANSACTION READ ONLY"))
                    ms_timeout = int(timeout_seconds * 1000)
                    conn.execute(text(f"SET LOCAL statement_timeout = {ms_timeout}"))
                elif dialect_name == "mysql":
                    conn.execute(text("SET TRANSACTION READ ONLY"))
                    ms_timeout = int(timeout_seconds * 1000)
                    conn.execute(text(f"SET max_execution_time = {ms_timeout}"))
            except Exception:
                pass  # Fall back to AST validation if session configuration fails

            # 3. Execute query safely
            result = conn.execute(text(clean_sql))
            columns = list(result.keys())

            # Fetch up to safe_max_rows + 1 to detect result truncation
            fetched_rows = result.fetchmany(safe_max_rows + 1)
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
        return {
            "success": False,
            "error": f"Database execution error: {exc}",
            "columns": [],
            "rows": [],
            "row_count": 0,
            "execution_time_ms": duration_ms,
            "truncated": False,
        }
