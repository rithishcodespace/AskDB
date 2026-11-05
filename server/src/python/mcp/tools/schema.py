"""AskDB MCP Schema Tools.

Provides schema discovery, column inspection, foreign key inspection,
bidirectional relationship graph, sample rows, and distinct column values.
"""

from datetime import date, datetime, time as dt_time
from decimal import Decimal
import re
from typing import Any, Dict, List, Optional
import uuid
from sqlalchemy import inspect, select, Table, MetaData

from .connection import _resolve_engine

# Identifier validation pattern (alphanumeric, underscore, optionally period for schema)
_IDENTIFIER_PATTERN = re.compile(r"^[A-Za-z_][A-Za-z0-9_]*$")


def _validate_identifier(name: str, field_name: str = "identifier") -> None:
    """Validate SQL identifier against invalid characters to prevent injection."""
    if not name or not _IDENTIFIER_PATTERN.match(name.strip()):
        raise ValueError(
            f"Invalid {field_name} '{name}'. Identifiers must start with a letter/underscore and contain only alphanumeric characters and underscores."
        )


def _json_safe(val: Any) -> Any:
    """Recursively convert database values to JSON-serializable primitives."""
    if val is None or isinstance(val, (int, float, str, bool)):
        return val
    if isinstance(val, (datetime, date, dt_time)):
        return val.isoformat()
    if isinstance(val, Decimal):
        return float(val) if (val % 1) else int(val)
    if isinstance(val, uuid.UUID):
        return str(val)
    if isinstance(val, (bytes, bytearray)):
        return f"<binary {len(val)} bytes>"
    if isinstance(val, (list, tuple)):
        return [_json_safe(x) for x in val]
    if isinstance(val, dict):
        return {str(k): _json_safe(v) for k, v in val.items()}
    return str(val)


def list_tables(
    user_id: str,
    connection_id: str,
    schema_name: Optional[str] = None,
    include_views: bool = True,
) -> Dict[str, Any]:
    """List all accessible tables and views in the database.

    Args:
        user_id: Authenticated user ID or guest session.
        connection_id: Database connection ID.
        schema_name: Optional schema name (defaults to 'public' for PostgreSQL).
        include_views: Whether to include views in the output (default True).

    Returns:
        Structured list of table and view names.
    """
    engine = _resolve_engine(user_id, connection_id)
    inspector = inspect(engine)

    target_schema = schema_name
    if not target_schema and engine.dialect.name == "postgresql":
        target_schema = "public"

    try:
        tables = inspector.get_table_names(schema=target_schema)
        views = inspector.get_view_names(schema=target_schema) if include_views else []

        items = [{"name": t, "type": "table", "schema": target_schema} for t in tables]
        items.extend([{"name": v, "type": "view", "schema": target_schema} for v in views])

        return {
            "success": True,
            "schema": target_schema,
            "total_count": len(items),
            "tables": tables,
            "views": views,
            "items": items,
        }
    except Exception as exc:
        return {
            "success": False,
            "error": f"Failed to list tables: {exc}",
            "tables": [],
            "views": [],
        }


def get_table_schema(
    user_id: str,
    connection_id: str,
    table_name: str,
    schema_name: Optional[str] = None,
) -> Dict[str, Any]:
    """Inspect columns, datatypes, nullability, defaults, primary keys, and indexes for a table.

    Args:
        user_id: Authenticated user ID or guest session.
        connection_id: Database connection ID.
        table_name: Table name to inspect.
        schema_name: Optional schema name.

    Returns:
        Structured schema definition of columns, constraints, and index details.
    """
    _validate_identifier(table_name, "table_name")
    if schema_name:
        _validate_identifier(schema_name, "schema_name")

    engine = _resolve_engine(user_id, connection_id)
    inspector = inspect(engine)

    target_schema = schema_name
    if not target_schema and engine.dialect.name == "postgresql":
        target_schema = "public"

    try:
        raw_columns = inspector.get_columns(table_name, schema=target_schema)
        pk_constraint = inspector.get_pk_constraint(table_name, schema=target_schema) or {}
        pk_cols = set(pk_constraint.get("constrained_columns") or [])

        columns = []
        for col in raw_columns:
            col_name = col.get("name", "")
            columns.append({
                "name": col_name,
                "type": str(col.get("type")),
                "nullable": col.get("nullable", True),
                "default": col.get("default"),
                "primary_key": col_name in pk_cols or bool(col.get("primary_key")),
                "autoincrement": col.get("autoincrement", False),
            })

        indexes = []
        try:
            for idx in inspector.get_indexes(table_name, schema=target_schema):
                indexes.append({
                    "name": idx.get("name"),
                    "columns": idx.get("column_names"),
                    "unique": idx.get("unique", False),
                })
        except Exception:
            pass

        return {
            "success": True,
            "table_name": table_name,
            "schema": target_schema,
            "column_count": len(columns),
            "columns": columns,
            "primary_key": list(pk_cols),
            "indexes": indexes,
        }
    except Exception as exc:
        return {
            "success": False,
            "table_name": table_name,
            "error": f"Failed to retrieve schema for '{table_name}': {exc}",
            "columns": [],
        }


def get_foreign_keys(
    user_id: str,
    connection_id: str,
    table_name: str,
    schema_name: Optional[str] = None,
) -> Dict[str, Any]:
    """Retrieve foreign key constraints defined on a table.

    Args:
        user_id: Authenticated user ID or guest session.
        connection_id: Database connection ID.
        table_name: Table name to inspect.
        schema_name: Optional schema name.

    Returns:
        List of foreign key definitions with referenced tables and columns.
    """
    _validate_identifier(table_name, "table_name")
    if schema_name:
        _validate_identifier(schema_name, "schema_name")

    engine = _resolve_engine(user_id, connection_id)
    inspector = inspect(engine)

    target_schema = schema_name
    if not target_schema and engine.dialect.name == "postgresql":
        target_schema = "public"

    try:
        raw_fks = inspector.get_foreign_keys(table_name, schema=target_schema)
        foreign_keys = []
        for fk in raw_fks:
            foreign_keys.append({
                "name": fk.get("name"),
                "constrained_columns": fk.get("constrained_columns", []),
                "referred_schema": fk.get("referred_schema"),
                "referred_table": fk.get("referred_table"),
                "referred_columns": fk.get("referred_columns", []),
                "options": fk.get("options", {}),
            })

        return {
            "success": True,
            "table_name": table_name,
            "schema": target_schema,
            "count": len(foreign_keys),
            "foreign_keys": foreign_keys,
        }
    except Exception as exc:
        return {
            "success": False,
            "table_name": table_name,
            "error": f"Failed to retrieve foreign keys for '{table_name}': {exc}",
            "foreign_keys": [],
        }


def get_table_relationships(
    user_id: str,
    connection_id: str,
    table_name: Optional[str] = None,
    schema_name: Optional[str] = None,
) -> Dict[str, Any]:
    """Build bidirectional foreign key relationships and join paths for a table or entire database.

    Args:
        user_id: Authenticated user ID or guest session.
        connection_id: Database connection ID.
        table_name: Optional specific table name. If omitted, returns database-wide relationships.
        schema_name: Optional schema name.

    Returns:
        Structured relationship dictionary with incoming, outgoing, and join conditions.
    """
    if table_name:
        _validate_identifier(table_name, "table_name")
    if schema_name:
        _validate_identifier(schema_name, "schema_name")

    engine = _resolve_engine(user_id, connection_id)
    inspector = inspect(engine)

    target_schema = schema_name
    if not target_schema and engine.dialect.name == "postgresql":
        target_schema = "public"

    try:
        all_tables = inspector.get_table_names(schema=target_schema)
        fks_by_table: Dict[str, Any] = {}
        for tbl in all_tables:
            try:
                fks_by_table[tbl] = list(inspector.get_foreign_keys(tbl, schema=target_schema))
            except Exception:
                fks_by_table[tbl] = []

        if table_name:
            if table_name not in all_tables:
                return {
                    "success": False,
                    "error": f"Table '{table_name}' does not exist in schema '{target_schema}'",
                }

            outgoing = []
            for fk in fks_by_table.get(table_name, []):
                ref_tbl = fk.get("referred_table")
                from_cols = fk.get("constrained_columns", [])
                to_cols = fk.get("referred_columns", [])
                join_cond = " AND ".join(
                    f"{table_name}.{fc} = {ref_tbl}.{tc}"
                    for fc, tc in zip(from_cols, to_cols)
                )
                outgoing.append({
                    "target_table": ref_tbl,
                    "from_columns": from_cols,
                    "to_columns": to_cols,
                    "join_condition": join_cond,
                    "type": "many_to_one",
                })

            incoming = []
            for other_tbl, fks in fks_by_table.items():
                if other_tbl == table_name:
                    continue
                for fk in fks:
                    if fk.get("referred_table") == table_name:
                        from_cols = fk.get("constrained_columns", [])
                        to_cols = fk.get("referred_columns", [])
                        join_cond = " AND ".join(
                            f"{other_tbl}.{fc} = {table_name}.{tc}"
                            for fc, tc in zip(from_cols, to_cols)
                        )
                        incoming.append({
                            "source_table": other_tbl,
                            "from_columns": from_cols,
                            "to_columns": to_cols,
                            "join_condition": join_cond,
                            "type": "one_to_many",
                        })

            return {
                "success": True,
                "table_name": table_name,
                "schema": target_schema,
                "outgoing": outgoing,
                "incoming": incoming,
                "total": len(outgoing) + len(incoming),
            }

        # Entire database relationship graph
        graph: Dict[str, Any] = {}
        for tbl in all_tables:
            outgoing_edges = []
            for fk in fks_by_table.get(tbl, []):
                ref_tbl = fk.get("referred_table")
                from_cols = fk.get("constrained_columns", [])
                to_cols = fk.get("referred_columns", [])
                join_cond = " AND ".join(
                    f"{tbl}.{fc} = {ref_tbl}.{tc}"
                    for fc, tc in zip(from_cols, to_cols)
                )
                outgoing_edges.append({
                    "target_table": ref_tbl,
                    "from_columns": from_cols,
                    "to_columns": to_cols,
                    "join_condition": join_cond,
                })
            graph[tbl] = {"outgoing_relationships": outgoing_edges}

        return {
            "success": True,
            "schema": target_schema,
            "tables_count": len(all_tables),
            "graph": graph,
        }
    except Exception as exc:
        return {
            "success": False,
            "error": f"Failed to compute relationships: {exc}",
        }


def get_table_sample(
    user_id: str,
    connection_id: str,
    table_name: str,
    limit: int = 3,
    schema_name: Optional[str] = None,
) -> Dict[str, Any]:
    """Retrieve sample rows from a table to inspect formatting, dates, and representations.

    Args:
        user_id: Authenticated user ID or guest session.
        connection_id: Database connection ID.
        table_name: Table name.
        limit: Number of rows to return (default 3, max 20).
        schema_name: Optional schema name.

    Returns:
        Structured dictionary of sample rows, column headers, and row count.
    """
    _validate_identifier(table_name, "table_name")
    if schema_name:
        _validate_identifier(schema_name, "schema_name")

    safe_limit = max(1, min(limit, 20))
    engine = _resolve_engine(user_id, connection_id)

    target_schema = schema_name
    if not target_schema and engine.dialect.name == "postgresql":
        target_schema = "public"

    try:
        metadata = MetaData()
        tbl = Table(table_name, metadata, autoload_with=engine, schema=target_schema)

        stmt = select(tbl).limit(safe_limit)
        with engine.connect() as conn:
            result = conn.execute(stmt)
            columns = list(result.keys())
            rows = [_json_safe(dict(row._mapping)) for row in result]

        return {
            "success": True,
            "table_name": table_name,
            "schema": target_schema,
            "columns": columns,
            "rows": rows,
            "row_count": len(rows),
        }
    except Exception as exc:
        return {
            "success": False,
            "table_name": table_name,
            "error": f"Failed to sample rows from '{table_name}': {exc}",
            "columns": [],
            "rows": [],
        }


def get_distinct_values(
    user_id: str,
    connection_id: str,
    table_name: str,
    column_name: str,
    limit: int = 20,
    schema_name: Optional[str] = None,
) -> Dict[str, Any]:
    """Retrieve distinct values for a categorical column to prevent WHERE-clause errors.

    Args:
        user_id: Authenticated user ID or guest session.
        connection_id: Database connection ID.
        table_name: Table name.
        column_name: Column name.
        limit: Maximum distinct values to return (default 20, max 100).
        schema_name: Optional schema name.

    Returns:
        List of distinct values sampled from the column.
    """
    _validate_identifier(table_name, "table_name")
    _validate_identifier(column_name, "column_name")
    if schema_name:
        _validate_identifier(schema_name, "schema_name")

    safe_limit = max(1, min(limit, 100))
    engine = _resolve_engine(user_id, connection_id)

    target_schema = schema_name
    if not target_schema and engine.dialect.name == "postgresql":
        target_schema = "public"

    try:
        metadata = MetaData()
        tbl = Table(table_name, metadata, autoload_with=engine, schema=target_schema)

        if column_name not in tbl.columns:
            return {
                "success": False,
                "table_name": table_name,
                "column_name": column_name,
                "error": f"Column '{column_name}' does not exist in table '{table_name}'",
                "distinct_values": [],
            }

        col = tbl.columns[column_name]
        stmt = (
            select(col)
            .distinct()
            .where(col.isnot(None))
            .order_by(col)
            .limit(safe_limit)
        )

        with engine.connect() as conn:
            result = conn.execute(stmt)
            values = [_json_safe(row[0]) for row in result]

        return {
            "success": True,
            "table_name": table_name,
            "column_name": column_name,
            "schema": target_schema,
            "distinct_values": values,
            "count": len(values),
            "limit": safe_limit,
        }
    except Exception as exc:
        return {
            "success": False,
            "table_name": table_name,
            "column_name": column_name,
            "error": f"Failed to get distinct values: {exc}",
            "distinct_values": [],
        }
