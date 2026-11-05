"""AskDB MCP Statistics Tools.

Provides table statistics, row counts (exact or estimated), sizing metrics,
and constraint summaries to help LangGraph agents plan efficient join orders.
"""

from typing import Any, Dict, Optional
from sqlalchemy import func, inspect, select, Table, MetaData, text

from .connection import _resolve_engine
from .schema import _validate_identifier


def _format_size(num_bytes: Optional[int]) -> Optional[str]:
    """Format bytes into human-readable size string."""
    if num_bytes is None:
        return None
    for unit in ["B", "KB", "MB", "GB", "TB"]:
        if abs(num_bytes) < 1024.0:
            return f"{num_bytes:3.1f} {unit}"
        num_bytes = int(num_bytes / 1024.0)
    return f"{num_bytes:.1f} PB"


def get_table_stats(
    user_id: str,
    connection_id: str,
    table_name: str,
    schema_name: Optional[str] = None,
) -> Dict[str, Any]:
    """Retrieve statistical metrics for a table including row count, columns, and size.

    Avoids expensive full-table scans where dialect catalog statistics are available.

    Args:
        user_id: Authenticated user ID or guest session.
        connection_id: Database connection ID.
        table_name: Target table name.
        schema_name: Optional schema name.

    Returns:
        Structured statistics including row count, estimate flag, columns, and size.
    """
    _validate_identifier(table_name, "table_name")
    if schema_name:
        _validate_identifier(schema_name, "schema_name")

    engine = _resolve_engine(user_id, connection_id)
    inspector = inspect(engine)
    dialect = engine.dialect.name

    target_schema = schema_name
    if not target_schema and dialect == "postgresql":
        target_schema = "public"

    try:
        # 1. Structural inspection
        columns = inspector.get_columns(table_name, schema=target_schema)
        pk_constraint = inspector.get_pk_constraint(table_name, schema=target_schema) or {}
        pks = pk_constraint.get("constrained_columns") or []
        fks = inspector.get_foreign_keys(table_name, schema=target_schema) or []
        indexes = inspector.get_indexes(table_name, schema=target_schema) or []

        row_count = 0
        is_estimated = False
        size_bytes: Optional[int] = None

        with engine.connect() as conn:
            # 2. Fast catalog-based statistics estimation to avoid full-table scans
            if dialect == "postgresql":
                # Check pg_class for reltuples and relsize
                cat_res = conn.execute(
                    text(
                        "SELECT c.reltuples, pg_total_relation_size(c.oid) "
                        "FROM pg_class c "
                        "JOIN pg_namespace n ON n.oid = c.relnamespace "
                        "WHERE c.relname = :tbl AND n.nspname = :schema"
                    ),
                    {"tbl": table_name, "schema": target_schema or "public"},
                ).fetchone()

                if cat_res and cat_res[0] is not None and cat_res[0] >= 0:
                    reltuples = int(cat_res[0])
                    size_bytes = int(cat_res[1]) if cat_res[1] is not None else None
                    if reltuples > 50000:
                        # For large tables, use catalog estimate to avoid scanning
                        row_count = reltuples
                        is_estimated = True

            elif dialect == "mysql":
                cat_res = conn.execute(
                    text(
                        "SELECT table_rows, (data_length + index_length) "
                        "FROM information_schema.tables "
                        "WHERE table_schema = DATABASE() AND table_name = :tbl"
                    ),
                    {"tbl": table_name},
                ).fetchone()

                if cat_res and cat_res[0] is not None:
                    row_count = int(cat_res[0])
                    is_estimated = True
                    size_bytes = int(cat_res[1]) if cat_res[1] is not None else None

            # 3. If exact count is needed or table is small, compute exact COUNT(*)
            if not is_estimated:
                metadata = MetaData()
                tbl = Table(table_name, metadata, autoload_with=engine, schema=target_schema)
                stmt = select(func.count()).select_from(tbl)
                cnt = conn.execute(stmt).scalar()
                row_count = cnt if cnt is not None else 0
                is_estimated = False

        return {
            "success": True,
            "table_name": table_name,
            "schema": target_schema,
            "row_count": row_count,
            "is_estimated": is_estimated,
            "column_count": len(columns),
            "primary_keys": pks,
            "foreign_key_count": len(fks),
            "index_count": len(indexes),
            "estimated_size_bytes": size_bytes,
            "estimated_size": _format_size(size_bytes),
            "is_empty": row_count == 0,
        }
    except Exception as exc:
        return {
            "success": False,
            "table_name": table_name,
            "error": f"Failed to retrieve table statistics: {exc}",
            "row_count": 0,
            "column_count": 0,
            "is_estimated": False,
        }
