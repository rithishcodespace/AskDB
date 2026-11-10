"""MCP-Based Database Schema Extraction and RAG Ingestion Pipeline.

Orchestrates automated schema inspection using AskDB FastMCP tools
(test_connection, get_database_info, list_tables, get_table_schema,
get_foreign_keys, get_table_relationships) and indexes structured
table schema documents into Qdrant using Cohere dense vectors and
Qdrant native BM25 full-text indexing.
"""

import logging
import threading
from concurrent.futures import ThreadPoolExecutor
from typing import Any, Dict, List, Optional, Tuple
from langchain_core.documents import Document

from .config import RAGConfig, get_rag_config
from .embeddings import CohereEmbeddings
from .schema_chunker import SchemaChunker
from .vector_store import QdrantVectorStore
from qdrant_client import models

# In-memory locks and active version registry for versioned index-and-swap
_REINDEX_LOCKS: Dict[Tuple[str, str], threading.Lock] = {}
_LOCKS_MUTEX = threading.Lock()
_ACTIVE_VERSIONS: Dict[Tuple[str, str], int] = {}


def get_active_version(user_id: str, database_id: str, store: Optional[Any] = None) -> int:
    """Retrieve the currently active indexing version for a connection."""
    key = (str(user_id), str(database_id))
    if key in _ACTIVE_VERSIONS:
        return _ACTIVE_VERSIONS[key]

    try:
        from .vector_store import QdrantVectorStore
        s = store or QdrantVectorStore()
        pts, _ = s.client.scroll(
            collection_name=s.collection_name,
            scroll_filter=models.Filter(
                must=[
                    models.FieldCondition(key="user_id", match=models.MatchValue(value=str(user_id))),
                    models.FieldCondition(key="connection_id", match=models.MatchValue(value=str(database_id))),
                ]
            ),
            limit=10,
            with_payload=True,
        )
        if pts:
            versions = [int(p.payload.get("index_version", 1)) for p in pts if p.payload and "index_version" in p.payload]
            if versions:
                max_ver = max(versions)
                _ACTIVE_VERSIONS[key] = max_ver
                return max_ver
    except Exception:
        pass

    return 1


def set_active_version(user_id: str, database_id: str, version: int) -> None:
    """Set the active indexing version for a connection."""
    _ACTIVE_VERSIONS[(str(user_id), str(database_id))] = int(version)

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

    # Inspect each table's columns, primary keys, and foreign keys concurrently
    def _inspect_single_table(tbl_name: str) -> Dict[str, Any]:
        try:
            schema_def = get_table_schema(
                user_id=u_id,
                connection_id=conn_id,
                table_name=tbl_name,
                schema_name=resolved_schema,
            )
        except Exception as se:
            schema_def = {"success": False, "columns": [], "error": str(se)}

        try:
            fk_def = get_foreign_keys(
                user_id=u_id,
                connection_id=conn_id,
                table_name=tbl_name,
                schema_name=resolved_schema,
            )
        except Exception as fe:
            fk_def = {"success": False, "foreign_keys": [], "error": str(fe)}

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

        return {
            "table_name": tbl_name,
            "columns": columns,
            "primary_keys": pks,
            "foreign_keys": fks,
            "schema_name": resolved_schema,
            "database_name": database_name,
            "database_type": database_type,
            "sample_rows": sample_rows,
            "table_stats": table_stats,
        }

    worker_count = min(8, max(1, len(table_names)))
    with ThreadPoolExecutor(max_workers=worker_count) as pool:
        tables_data = list(pool.map(_inspect_single_table, table_names))

    # If no explicit foreign key constraints exist in database catalog, infer relationships
    if not all_relationships:
        for t_data in tables_data:
            src_table = t_data["table_name"]
            for col in t_data.get("columns", []):
                cname = col.get("name", "")
                if cname.endswith("_id") and cname != "id":
                    prefix = cname[:-3]
                    for other in tables_data:
                        target_tbl = other["table_name"]
                        if target_tbl == src_table:
                            continue
                        if (
                            target_tbl.lower() in (prefix.lower(), f"{prefix.lower()}s", f"{prefix.lower()}es")
                            or target_tbl.lower().endswith(prefix.lower())
                        ):
                            target_cols = [c.get("name") for c in other.get("columns", [])]
                            target_pk = other.get("primary_keys", [])
                            matched_col = None
                            if cname in target_cols:
                                matched_col = cname
                            elif "id" in target_cols:
                                matched_col = "id"
                            elif target_pk:
                                matched_col = target_pk[0]
                            if matched_col:
                                all_relationships.append({
                                    "source_table": src_table,
                                    "from_table": src_table,
                                    "target_table": target_tbl,
                                    "to_table": target_tbl,
                                    "from_columns": [cname],
                                    "to_columns": [matched_col],
                                    "join_condition": f"{src_table}.{cname} = {target_tbl}.{matched_col}",
                                    "type": "many_to_one",
                                    "inferred": True,
                                })
                                t_data.setdefault("foreign_keys", []).append({
                                    "constrained_columns": [cname],
                                    "referred_table": target_tbl,
                                    "referred_columns": [matched_col],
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


def reindex_database_schema(
    user_id: str,
    database_id: str,
    schema_name: Optional[str] = None,
    enrich: bool = False,
    config: Optional[RAGConfig] = None,
    vector_store: Optional[QdrantVectorStore] = None,
    embeddings: Optional[CohereEmbeddings] = None,
    safe_swap: bool = True,
) -> Dict[str, Any]:
    """Execute failure-safe versioned index-and-swap schema re-indexing.

    Workflow:
        1. Acquire per-(user_id, database_id) mutex to safely handle concurrent requests.
        2. Determine active version and generate new_version = current_version + 1.
        3. Extract verified database schema via MCP tools (test_connection, get_database_info,
           list_tables, get_table_schema, get_foreign_keys, get_table_relationships).
           -> If extraction fails, existing index remains 100% active and searchable.
        4. Construct structured schema documents (one per table) with index_version = new_version.
        5. Generate dense vectors using Cohere embed API.
           -> If embedding fails, existing index remains 100% active and searchable.
        6. Upload new documents to Qdrant tagged with index_version = new_version.
        7. Verify that the new documents were successfully uploaded and indexed.
           -> If verification fails, safely purge only the incomplete new_version documents,
              keeping the previous active version intact.
        8. Atomically switch the active indexing version to new_version.
        9. Delete previous version documents only after new version is verified and active.

    Args:
        user_id: Authenticated user ID.
        database_id: Connected database identifier.
        schema_name: Optional database schema filter.
        enrich: If True, captures sample records and table statistics.
        config: Optional RAG configuration override.
        vector_store: Optional vector store instance.
        embeddings: Optional Cohere embeddings service.
        safe_swap: If True (default), uses versioned index-and-swap. If False, deletes prior to indexing.

    Returns:
        Dict[str, Any]: Re-indexing outcome with version and point statistics.
    """
    u_key = (str(user_id), str(database_id))
    with _LOCKS_MUTEX:
        if u_key not in _REINDEX_LOCKS:
            _REINDEX_LOCKS[u_key] = threading.Lock()
        reindex_lock = _REINDEX_LOCKS[u_key]

    with reindex_lock:
        resolved_config = config or get_rag_config()
        store = vector_store or QdrantVectorStore(config=resolved_config)
        embeddings_service = embeddings or CohereEmbeddings(config=resolved_config)

        current_ver = get_active_version(user_id, database_id, store)
        new_ver = current_ver + 1 if safe_swap else 1

        # Direct deletion if safe_swap is explicitly disabled
        if not safe_swap:
            try:
                store.delete_by_connection(connection_id=database_id, user_id=user_id)
            except Exception as del_err:
                logger.warning(f"Pre-indexing deletion warning: {del_err}")

        # Step 1: MCP-based schema extraction
        try:
            extracted = extract_schema_with_mcp(
                user_id=user_id,
                database_id=database_id,
                schema_name=schema_name,
                enrich=enrich,
            )
        except Exception as exc:
            logger.error(f"Re-indexing MCP schema extraction failed for {database_id}: {exc}")
            return {
                "success": False,
                "database_id": database_id,
                "user_id": user_id,
                "error": f"Schema extraction failed: {exc}",
                "active_version": current_ver,
            }

        if not extracted.get("success"):
            return {
                **extracted,
                "active_version": current_ver,
            }

        tables_data = extracted.get("tables_data", [])
        if not tables_data:
            return {
                "success": True,
                "database_id": database_id,
                "user_id": user_id,
                "indexed_count": 0,
                "active_version": current_ver,
                "message": extracted.get("message", "No tables to index."),
            }

        # Step 2: Schema Document Construction via SchemaChunker
        chunker = SchemaChunker()
        schema_documents: List[Document] = chunker.chunk_database_schema(
            tables_data=tables_data,
            relationships_data=extracted.get("relationships", []),
            database_id=database_id,
            user_id=user_id,
            database_type=extracted.get("database_type"),
            database_name=extracted.get("database_name"),
            index_version=new_ver,
        )

        # Step 3: Dense Vector Generation via Cohere
        texts = [doc.page_content for doc in schema_documents]
        try:
            dense_embeddings = embeddings_service.embed_documents(texts)
        except Exception as emb_exc:
            logger.error(f"Re-indexing dense vector generation failed for {database_id}: {emb_exc}")
            # Previous active version remains untouched and searchable
            return {
                "success": False,
                "database_id": database_id,
                "user_id": user_id,
                "error": f"Dense embedding generation failed: {emb_exc}",
                "active_version": current_ver,
            }

        # Step 4: Upload new version documents into Qdrant
        try:
            point_ids = store.upsert_documents(schema_documents, dense_embeddings)
        except Exception as up_exc:
            logger.error(f"Re-indexing Qdrant upsert failed for {database_id}: {up_exc}")
            # Clean up any partial new version points if attempted
            try:
                store.delete_by_connection(connection_id=database_id, user_id=user_id, index_version=new_ver)
            except Exception:
                pass
            return {
                "success": False,
                "database_id": database_id,
                "user_id": user_id,
                "error": f"Qdrant document upload failed: {up_exc}",
                "active_version": current_ver,
            }

        # Step 5: Verify new documents were successfully indexed in Qdrant
        try:
            pts, _ = store.client.scroll(
                collection_name=store.collection_name,
                scroll_filter=models.Filter(
                    must=[
                        models.FieldCondition(key="user_id", match=models.MatchValue(value=user_id)),
                        models.FieldCondition(key="connection_id", match=models.MatchValue(value=database_id)),
                        models.FieldCondition(key="index_version", match=models.MatchValue(value=new_ver)),
                    ]
                ),
                limit=len(schema_documents) + 5,
            )
            verified_count = len(pts)
        except Exception as v_exc:
            logger.warning(f"Scroll verification notice: {v_exc}")
            verified_count = len(point_ids)

        if verified_count != len(schema_documents):
            # Verification failed! Safely clean up new_ver points only
            try:
                store.delete_by_connection(connection_id=database_id, user_id=user_id, index_version=new_ver)
            except Exception:
                pass
            return {
                "success": False,
                "database_id": database_id,
                "user_id": user_id,
                "error": f"Verification mismatch: expected {len(schema_documents)} points, found {verified_count}",
                "active_version": current_ver,
            }

        # Step 6: Safely switch active indexing version
        set_active_version(user_id, database_id, new_ver)

        # Step 7: Delete previous version's documents only after new version becomes active
        try:
            store.delete_connection_old_versions(
                connection_id=database_id,
                user_id=user_id,
                keep_version=new_ver,
            )
        except Exception as del_exc:
            logger.debug(f"Old version cleanup notice for {database_id}: {del_exc}")

        return {
            "success": True,
            "database_id": database_id,
            "user_id": user_id,
            "database_type": extracted.get("database_type"),
            "database_name": extracted.get("database_name"),
            "tables_indexed": [t["table_name"] for t in tables_data],
            "indexed_count": len(schema_documents),
            "point_ids": point_ids,
            "active_version": new_ver,
            "previous_version": current_ver,
            "message": f"Successfully indexed version {new_ver} ({len(schema_documents)} tables) for database '{database_id}' into Qdrant.",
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
    """Execute automated schema ingestion via versioned index-and-swap."""
    return reindex_database_schema(
        user_id=user_id,
        database_id=database_id,
        schema_name=schema_name,
        enrich=enrich,
        config=config,
        vector_store=vector_store,
        embeddings=embeddings,
    )
