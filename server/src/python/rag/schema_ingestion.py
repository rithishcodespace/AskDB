"""MCP-Based Database Schema Extraction and RAG Ingestion Pipeline.

Orchestrates automated schema inspection using AskDB FastMCP tools
(test_connection, get_database_info, list_tables, get_table_schema,
get_foreign_keys, get_table_relationships) and indexes structured
table schema documents into Qdrant using Cohere dense vectors and
Qdrant native BM25 full-text indexing.
"""

import logging
from typing import Any, Dict, List, Optional
from langchain_core.documents import Document

from .config import RAGConfig, get_rag_config
from .embeddings import CohereEmbeddings
from .schema_chunker import SchemaChunker
from .vector_store import QdrantVectorStore

# Import MCP tools directly
from mcp.tools.connection import get_database_info, test_connection
from mcp.tools.schema import (
    get_foreign_keys,
    get_table_relationships,
    get_table_sample,
    get_table_schema,
    list_tables,
)
from mcp.tools.statistics import get_table_stats

logger = logging.getLogger(__name__)


def extract_schema_with_mcp(
    user_id: str,
    database_id: str,
    schema_name: Optional[str] = None,
    enrich: bool = False,
) -> Dict[str, Any]:
    """Execute MCP-based database connectivity verification and schema extraction.

    Workflow:
        1. MCP: test_connection (verifies connectivity probe; stops if unhealthy)
        2. MCP: get_database_info (retrieves dialect, engine, version, catalog name)
        3. MCP: list_tables (discovers all accessible tables in the schema)
        4. MCP: get_table_schema (for each table: column names, types, nullability, PKs)
        5. MCP: get_foreign_keys (extracts explicit FK constraints per table)
        6. MCP: get_table_relationships (builds bidirectional join relationships across tables)
        7. Optional: get_table_sample & get_table_stats (if enrich=True)

    Args:
        user_id: Authenticated user ID.
        database_id: Connected database / connection ID.
        schema_name: Optional schema name filter (e.g. 'public').
        enrich: If True, optionally enriches schema with sample rows and table statistics.

    Returns:
        Dict[str, Any]: Extracted metadata, database info, and per-table definitions.
    """
    conn_id = database_id
    u_id = user_id

    # -------------------------------------------------------------------------
    # 1. DATABASE CONNECTION VERIFICATION
    # -------------------------------------------------------------------------
    probe = test_connection(user_id=u_id, connection_id=conn_id)
    if not probe.get("success") or probe.get("status") != "healthy":
        err_msg = probe.get("error") or f"Database connection unhealthy (status: {probe.get('status')})"
        return {
            "success": False,
            "step": "test_connection",
            "error": err_msg,
        }

    # Retrieve database metadata (engine, dialect, version, catalog name)
    db_info = get_database_info(user_id=u_id, connection_id=conn_id)
    database_type = str(db_info.get("dialect") or db_info.get("engine") or "unknown").lower()
    database_name = str(db_info.get("database_name") or "database")
    resolved_schema = schema_name or db_info.get("current_schema")

    # -------------------------------------------------------------------------
    # 2. SCHEMA RETRIEVAL
    # -------------------------------------------------------------------------
    tables_result = list_tables(
        user_id=u_id,
        connection_id=conn_id,
        schema_name=resolved_schema,
        include_views=True,
    )
    if not tables_result.get("success"):
        return {
            "success": False,
            "step": "list_tables",
            "error": tables_result.get("error", "Failed to list tables"),
        }

    table_names: List[str] = tables_result.get("tables", [])
    if not table_names:
        # Empty database schema: return cleanly without error
        return {
            "success": True,
            "database_id": conn_id,
            "database_type": database_type,
            "database_name": database_name,
            "tables_count": 0,
            "tables_data": [],
            "relationships": [],
            "message": "Database connected successfully, but contains no accessible tables.",
        }

    # Fetch database-wide relationships graph once to avoid duplicate queries
    all_relationships: List[Dict[str, Any]] = []
    try:
        rel_result = get_table_relationships(
            user_id=u_id,
            connection_id=conn_id,
            schema_name=resolved_schema,
        )
        if rel_result.get("success") and "graph" in rel_result:
            graph = rel_result.get("graph", {})
            for source_tbl, edge_data in graph.items():
                for out_rel in edge_data.get("outgoing_relationships", []):
                    all_relationships.append({
                        "source_table": source_tbl,
                        "from_table": source_tbl,
                        "target_table": out_rel.get("target_table"),
                        "to_table": out_rel.get("target_table"),
                        "from_columns": out_rel.get("from_columns", []),
                        "to_columns": out_rel.get("to_columns", []),
                        "join_condition": out_rel.get("join_condition", ""),
                        "type": "many_to_one",
                    })
    except Exception as rel_exc:
        logger.warning(f"Failed to fetch table relationships for {conn_id}: {rel_exc}")

    # Inspect each table's columns, primary keys, and foreign keys
    tables_data: List[Dict[str, Any]] = []
    for tbl_name in table_names:
        schema_def = get_table_schema(
            user_id=u_id,
            connection_id=conn_id,
            table_name=tbl_name,
            schema_name=resolved_schema,
        )

        fk_def = get_foreign_keys(
            user_id=u_id,
            connection_id=conn_id,
            table_name=tbl_name,
            schema_name=resolved_schema,
        )

        columns = schema_def.get("columns", []) if schema_def.get("success") else []
        pks = schema_def.get("primary_key", []) if schema_def.get("success") else []
        fks = fk_def.get("foreign_keys", []) if fk_def.get("success") else []

        sample_rows = None
        table_stats = None
        if enrich:
            try:
                sample_res = get_table_sample(
                    user_id=u_id,
                    connection_id=conn_id,
                    table_name=tbl_name,
                    limit=3,
                    schema_name=resolved_schema,
                )
                if sample_res.get("success"):
                    sample_rows = sample_res.get("rows")
            except Exception:
                pass

            try:
                stats_res = get_table_stats(
                    user_id=u_id,
                    connection_id=conn_id,
                    table_name=tbl_name,
                    schema_name=resolved_schema,
                )
                if stats_res.get("success"):
                    table_stats = stats_res.get("stats")
            except Exception:
                pass

        tables_data.append({
            "table_name": tbl_name,
            "columns": columns,
            "primary_keys": pks,
            "foreign_keys": fks,
            "schema_name": resolved_schema,
            "database_name": database_name,
            "database_type": database_type,
            "sample_rows": sample_rows,
            "table_stats": table_stats,
        })

    return {
        "success": True,
        "database_id": conn_id,
        "database_type": database_type,
        "database_name": database_name,
        "server_version": db_info.get("version"),
        "schema_name": resolved_schema,
        "tables_count": len(tables_data),
        "tables_data": tables_data,
        "relationships": all_relationships,
    }


def ingest_database_schema(
    user_id: str,
    database_id: str,
    schema_name: Optional[str] = None,
    enrich: bool = False,
    config: Optional[RAGConfig] = None,
    vector_store: Optional[QdrantVectorStore] = None,
    embeddings: Optional[CohereEmbeddings] = None,
) -> Dict[str, Any]:
    """Execute full automated pipeline: MCP Schema Extraction -> Cohere Embed -> Qdrant Hybrid Indexing.

    Flow:
        1. Extract verified schema via MCP tools (test_connection, get_database_info, list_tables, get_table_schema, get_foreign_keys, get_table_relationships).
        2. Construct structured schema documents (one per table, embedding relevant relationship info).
        3. Generate dense vectors using Cohere embed API (embed-english-v3.0).
        4. Upsert into Qdrant with original schema text and multi-tenant payload metadata.
        5. Qdrant full-text index automatically indexes payload for server-side BM25 scoring.

    Args:
        user_id: Authenticated user ID.
        database_id: Connected database identifier.
        schema_name: Optional database schema filter.
        enrich: If True, optionally captures sample records and table statistics.
        config: Optional RAG configuration override.

    Returns:
        Dict[str, Any]: Ingestion outcome, point count, and indexed table summary.
    """
    resolved_config = config or get_rag_config()

    # 1. MCP-based schema extraction
    extracted = extract_schema_with_mcp(
        user_id=user_id,
        database_id=database_id,
        schema_name=schema_name,
        enrich=enrich,
    )

    if not extracted.get("success"):
        return extracted

    tables_data = extracted.get("tables_data", [])
    if not tables_data:
        return {
            "success": True,
            "database_id": database_id,
            "indexed_count": 0,
            "message": extracted.get("message", "No tables to index."),
        }

    # 2. Schema Document Construction via SchemaChunker
    chunker = SchemaChunker()
    schema_documents: List[Document] = chunker.chunk_database_schema(
        tables_data=tables_data,
        relationships_data=extracted.get("relationships", []),
        database_id=database_id,
        user_id=user_id,
        database_type=extracted.get("database_type"),
        database_name=extracted.get("database_name"),
    )

    # 3. Dense Vector Generation via Cohere
    embeddings_service = embeddings or CohereEmbeddings(config=resolved_config)
    texts = [doc.page_content for doc in schema_documents]
    dense_embeddings = embeddings_service.embed_documents(texts)

    # 4. Qdrant Vector & Native BM25 Inverted Index Storage
    store = vector_store or QdrantVectorStore(config=resolved_config)

    # Clean old points for this database to guarantee idempotent re-indexing
    try:
        store.delete_by_database(database_id=database_id, user_id=user_id)
    except Exception as del_exc:
        logger.debug(f"Pre-indexing cleanup notice for {database_id}: {del_exc}")

    # Upsert documents with dense embeddings and full payload
    point_ids = store.upsert_documents(schema_documents, dense_embeddings)

    return {
        "success": True,
        "database_id": database_id,
        "user_id": user_id,
        "database_type": extracted.get("database_type"),
        "database_name": extracted.get("database_name"),
        "tables_indexed": [t["table_name"] for t in tables_data],
        "indexed_count": len(schema_documents),
        "point_ids": point_ids,
        "message": f"Successfully indexed {len(schema_documents)} table schema documents for database '{database_id}' into Qdrant.",
    }
