"""Persistent Python Worker for SQLAlchemy Database Operations.

Communicates with Express.js via JSON-Lines IPC over stdin/stdout.
Processes requests concurrently without restarting.
Logs exclusively to stderr.
"""

import json
import os
import signal
import sys
import threading
from concurrent.futures import ThreadPoolExecutor
from typing import Any, Dict, Optional

# Ensure current directory (src/python) is in sys.path
CURRENT_DIR = os.path.dirname(os.path.abspath(__file__))
if CURRENT_DIR not in sys.path:
    sys.path.insert(0, CURRENT_DIR)

from database_engine.connection_tester import ConnectionTester
from database_engine.engine_manager import engine_manager

_STDOUT_LOCK = threading.Lock()


def log(msg: str) -> None:
    """Write diagnostic logs exclusively to stderr."""
    sys.stderr.write(f"[python-worker] {msg}\n")
    sys.stderr.flush()


def send_response(response: Dict[str, Any]) -> None:
    """Send JSON response to stdout as a single line, protected by lock."""
    try:
        serialized = json.dumps(response, separators=(",", ":"))
        with _STDOUT_LOCK:
            sys.stdout.write(serialized + "\n")
            sys.stdout.flush()
    except Exception as e:
        log(f"Failed to serialize response: {e}")


def handle_request(raw_line: str) -> None:
    """Parse and dispatch a single JSON-lines IPC request."""
    line = raw_line.strip()
    if not line:
        return

    req_id: Optional[str] = None
    action: Optional[str] = None
    try:
        try:
            req = json.loads(line)
        except Exception as json_err:
            log(f"Malformed JSON received: {json_err}")
            send_response({
                "id": None,
                "success": False,
                "error": f"Malformed JSON request: {str(json_err)}",
            })
            return

        if not isinstance(req, dict):
            send_response({
                "id": None,
                "success": False,
                "error": "Request must be a JSON object",
            })
            return

        req_id = req.get("id")
        action = req.get("action")
        payload = req.get("payload") or {}

        if not action:
            send_response({
                "id": req_id,
                "success": False,
                "error": "Missing 'action' in request",
            })
            return

        # 1. PING / HEALTH CHECK
        if action == "ping":
            send_response({
                "id": req_id,
                "success": True,
                "data": {"status": "ok", "message": "pong", "pid": os.getpid()},
            })
            return

        # 2. TEST CONNECTION (temporary engine, immediately disposed)
        if action == "test_connection":
            config = payload.get("config") or payload
            result = ConnectionTester.test_connection(config)
            send_response({
                "id": req_id,
                "success": result.get("success", False),
                "data": result,
                "error": result.get("error"),
            })
            return

        # 3. CREATE & REGISTER ENGINE
        if action in ("create_engine", "connect"):
            user_id = payload.get("user_id")
            connection_id = payload.get("connection_id")
            config = payload.get("config") or {}

            if user_id is None or connection_id is None:
                send_response({
                    "id": req_id,
                    "success": False,
                    "error": "Both 'user_id' and 'connection_id' are required",
                })
                return

            result = engine_manager.create_engine(user_id, connection_id, config)
            send_response({
                "id": req_id,
                "success": True,
                "data": result,
            })
            return

        # 4. GET CONNECTION STATUS
        if action == "get_connection_status":
            user_id = payload.get("user_id")
            connection_id = payload.get("connection_id")

            if user_id is None or connection_id is None:
                send_response({
                    "id": req_id,
                    "success": False,
                    "error": "Both 'user_id' and 'connection_id' are required",
                })
                return

            status = engine_manager.get_connection_status(user_id, connection_id)
            send_response({
                "id": req_id,
                "success": True,
                "data": status,
            })
            return

        # 5. REMOVE / DISPOSE ENGINE
        if action in ("remove_engine", "dispose_engine", "disconnect"):
            user_id = payload.get("user_id")
            connection_id = payload.get("connection_id")

            if user_id is None or connection_id is None:
                send_response({
                    "id": req_id,
                    "success": False,
                    "error": "Both 'user_id' and 'connection_id' are required",
                })
                return

            removed = engine_manager.remove_engine(user_id, connection_id)
            send_response({
                "id": req_id,
                "success": True,
                "data": {"removed": removed},
            })
            return

        # 6. AUTOMATED MCP-BASED SCHEMA EXTRACTION & RAG INGESTION
        if action in ("ingest_schema", "sync_schema", "reindex_schema", "reindex_connection"):
            user_id = payload.get("user_id")
            database_id = payload.get("database_id") or payload.get("connection_id")
            schema_name = payload.get("schema_name")
            enrich = bool(payload.get("enrich", False))
            safe_swap = bool(payload.get("safe_swap", True))

            if user_id is None or database_id is None:
                send_response({
                    "id": req_id,
                    "success": False,
                    "error": "Both 'user_id' and 'database_id' are required for schema ingestion",
                })
                return

            from rag.schema_ingestion import reindex_database_schema
            result = reindex_database_schema(
                user_id=str(user_id),
                database_id=str(database_id),
                schema_name=schema_name,
                enrich=enrich,
                safe_swap=safe_swap,
            )
            send_response({
                "id": req_id,
                "success": result.get("success", False),
                "data": result,
                "error": result.get("error"),
            })
            return

        # 6b. LIVE MCP-BASED SCHEMA EXTRACTION (Inspection via MCP tools)
        if action in ("extract_schema", "fetch_schema", "get_schema", "get_live_schema"):
            user_id = payload.get("user_id")
            database_id = payload.get("database_id") or payload.get("connection_id")
            schema_name = payload.get("schema_name")
            enrich = bool(payload.get("enrich", False))

            if user_id is None or database_id is None:
                send_response({
                    "id": req_id,
                    "success": False,
                    "error": "Both 'user_id' and 'database_id' are required for schema extraction",
                })
                return

            from rag.schema_ingestion import extract_schema_with_mcp
            result = extract_schema_with_mcp(
                user_id=str(user_id),
                database_id=str(database_id),
                schema_name=schema_name,
                enrich=enrich,
            )
            send_response({
                "id": req_id,
                "success": result.get("success", False),
                "data": result,
                "error": result.get("error"),
            })
            return

        # 7. DELETE USER QDRANT DOCUMENTS (JWT Expiration Lifecycle)
        if action in ("delete_user_documents", "cleanup_user_documents"):
            user_id = payload.get("user_id")
            if not user_id:
                send_response({
                    "id": req_id,
                    "success": False,
                    "error": "'user_id' is required to delete user documents",
                })
                return

            from rag.vector_store import get_vector_store
            vstore = get_vector_store()
            vstore.delete_by_user(str(user_id))
            send_response({
                "id": req_id,
                "success": True,
                "data": {"user_id": str(user_id), "deleted": True},
            })
            return

        # 8. DISPOSE USER ENGINES (Session Expiration Lifecycle)
        if action in ("remove_user_engines", "dispose_user"):
            user_id = payload.get("user_id")
            if not user_id:
                send_response({
                    "id": req_id,
                    "success": False,
                    "error": "'user_id' is required to dispose user engines",
                })
                return

            disposed_count = engine_manager.remove_user_engines(str(user_id))
            send_response({
                "id": req_id,
                "success": True,
                "data": {"user_id": str(user_id), "disposed_count": disposed_count},
            })
            return

        # 9. DELETE CONNECTION DOCUMENTS (Connection Deletion / Reset)
        if action == "delete_connection_documents":
            user_id = payload.get("user_id")
            connection_id = payload.get("connection_id") or payload.get("database_id")
            if not user_id or not connection_id:
                send_response({
                    "id": req_id,
                    "success": False,
                    "error": "Both 'user_id' and 'connection_id' are required to delete connection documents",
                })
                return

            from rag.vector_store import get_vector_store
            vstore = get_vector_store()
            vstore.delete_by_connection(connection_id=str(connection_id), user_id=str(user_id))
            send_response({
                "id": req_id,
                "success": True,
                "data": {"user_id": str(user_id), "connection_id": str(connection_id), "deleted": True},
            })
            return

        # 10. COUNT QDRANT DOCUMENTS (Verification / Isolation Testing)
        if action == "count_documents":
            from rag.vector_store import get_vector_store
            vstore = get_vector_store()
            u_id = payload.get("user_id")
            c_id = payload.get("connection_id") or payload.get("database_id")
            ver = payload.get("index_version")
            cnt = vstore.count_documents(
                user_id=str(u_id) if u_id is not None else None,
                connection_id=str(c_id) if c_id is not None else None,
                index_version=int(ver) if ver is not None else None,
            )
            send_response({
                "id": req_id,
                "success": True,
                "data": {"count": cnt},
            })
            return

        # 11. GET ACTIVE INDEX VERSION
        if action == "get_active_version":
            user_id = payload.get("user_id")
            database_id = payload.get("database_id") or payload.get("connection_id")
            if not user_id or not database_id:
                send_response({
                    "id": req_id,
                    "success": False,
                    "error": "Both 'user_id' and 'database_id' are required",
                })
                return

            from rag.schema_ingestion import get_active_version
            ver = get_active_version(str(user_id), str(database_id))
            send_response({
                "id": req_id,
                "success": True,
                "data": {"active_version": ver, "user_id": str(user_id), "database_id": str(database_id)},
            })
            return

        # 12. UPSERT TEST DOCUMENTS (Fast seeding without Cohere API calls)
        if action == "upsert_test_documents":
            from rag.vector_store import get_vector_store
            from langchain_core.documents import Document
            vstore = get_vector_store()
            raw_docs = payload.get("documents", [])
            docs = []
            dummy_emb = []
            for d in raw_docs:
                content = d.get("content") or f"CREATE TABLE {d.get('table_name', 'test')};"
                ver = int(d.get("index_version", 1))
                doc = Document(
                    page_content=content,
                    metadata={
                        "user_id": str(d.get("user_id")),
                        "connection_id": str(d.get("connection_id")),
                        "database_id": str(d.get("connection_id")),
                        "table_name": d.get("table_name", "test"),
                        "document_type": d.get("document_type", "table_schema"),
                        "content": content,
                        "index_version": ver,
                    },
                )
                docs.append(doc)
                dummy_emb.append([0.05] * 1024)
            point_ids = vstore.upsert_documents(docs, dummy_emb)
            send_response({
                "id": req_id,
                "success": True,
                "data": {"count": len(point_ids), "point_ids": point_ids},
            })
            return

        # 13. RETRIEVE SCHEMA (RAG hybrid search via retriever.py)
        if action in ("retrieve_schema", "retrieve", "query_schema", "get_schema_context"):
            query = payload.get("query") or payload.get("prompt") or payload.get("question") or ""
            user_id = payload.get("user_id")
            connection_id = payload.get("connection_id") or payload.get("database_id")
            index_version = payload.get("index_version")
            top_k = payload.get("top_k", 5)

            from rag.retriever import retrieve_schema
            result = retrieve_schema(
                query=query,
                user_id=user_id,
                connection_id=connection_id,
                database_id=connection_id,
                index_version=index_version,
                top_k=int(top_k),
            )
            send_response({
                "id": req_id,
                "success": True,
                "data": result,
            })
            return

        # 14. INPUT GUARDRAIL VALIDATION (Input Validation -> Prompt Injection -> Topic & Intent -> Sensitive Data / PII)
        if action in ("validate_input", "check_guardrails", "guardrail_check"):
            query = payload.get("query") or payload.get("prompt") or payload.get("question") or ""
            from guardrails.input_guard import validate_input
            result = validate_input(str(query))
            send_response({
                "id": req_id,
                "success": True,
                "data": result,
            })
            return

        # 15. SQL GUARDRAIL VALIDATION (SQLGlot AST validation & Read-Only Check)
        if action in ("validate_sql", "check_sql", "sql_guard"):
            sql = payload.get("sql") or payload.get("query") or ""
            dialect = payload.get("dialect")
            from guardrails.sql_guard import validate_sql
            result = validate_sql(str(sql), dialect=dialect)
            send_response({
                "id": req_id,
                "success": True,
                "data": result,
            })
            return

        # 16. LANGGRAPH REACT AGENT EXECUTION
        if action in ("chat", "query", "run_agent", "chat_query", "agent_chat"):
            prompt = payload.get("prompt") or payload.get("query") or payload.get("question") or ""
            user_id = payload.get("user_id") or payload.get("userId") or "default_user"
            connection_id = payload.get("connection_id") or payload.get("connectionId") or payload.get("database_id")
            correlation_id = payload.get("correlation_id") or req_id
            max_retries = int(payload.get("max_retries", 3))
            max_react_steps = int(payload.get("max_react_steps", 3))
            stream_progress = bool(payload.get("stream", False))

            def _progress_callback(evt: Dict[str, Any]) -> None:
                send_response({
                    "id": req_id,
                    "type": "progress",
                    "event": evt,
                })

            from agent.graph import run_agent
            result = run_agent(
                question=str(prompt),
                user_id=str(user_id),
                connection_id=str(connection_id) if connection_id else None,
                max_retries=max_retries,
                max_react_steps=max_react_steps,
                on_progress=_progress_callback if stream_progress else None,
                correlation_id=str(correlation_id) if correlation_id else None,
            )
            is_ok = bool(result.get("success", True))
            err_msg = None if is_ok else (result.get("error") or result.get("answer") or "Agent execution failed")
            send_response({
                "id": req_id,
                "success": is_ok,
                "data": result,
                **({"error": err_msg} if err_msg else {}),
            })
            return

        # 17. CANCEL IN-FLIGHT QUERY (Agent + SQLAlchemy + Database)
        if action in ("cancel_query", "cancel"):
            target_correlation_id = (
                payload.get("correlation_id")
                or payload.get("request_id")
                or payload.get("target_id")
            )
            from agent.cancellation import cancellation_registry
            cancelled = cancellation_registry.cancel(
                str(target_correlation_id) if target_correlation_id else None
            )
            send_response({
                "id": req_id,
                "success": True,
                "data": {"cancelled": cancelled, "correlation_id": target_correlation_id},
            })
            return

        # UNRECOGNIZED ACTION
        send_response({
            "id": req_id,
            "success": False,
            "error": f"Unknown action: '{action}'",
        })

    except Exception as e:
        log(f"Error handling action '{action or 'unknown'}': {e}")
        send_response({
            "id": req_id,
            "success": False,
            "error": str(e),
        })


def main() -> None:
    """Main loop for persistent worker with thread pool concurrency."""
    executor = ThreadPoolExecutor(max_workers=16, thread_name_prefix="AskDBWorker")

    def on_exit(signum, frame):
        log(f"Worker shutting down on signal {signum}...")
        try:
            executor.shutdown(wait=False, cancel_futures=True)
            count = engine_manager.dispose_all()
            log(f"Disposed {count} engines cleanly.")
        except Exception as e:
            log(f"Error disposing engines on exit: {e}")
        sys.exit(0)

    signal.signal(signal.SIGINT, on_exit)
    signal.signal(signal.SIGTERM, on_exit)

    log(f"Python SQLAlchemy worker started (PID {os.getpid()}) with concurrent ThreadPool")

    # Read lines continuously from stdin and process concurrently
    try:
        for line in sys.stdin:
            if not line:
                break
            executor.submit(handle_request, line)
    except KeyboardInterrupt:
        pass
    except Exception as e:
        log(f"Worker stdin loop fatal exception: {e}")
    finally:
        try:
            executor.shutdown(wait=False, cancel_futures=True)
        except Exception:
            pass
        engine_manager.dispose_all()
        log("Worker terminated.")


if __name__ == "__main__":
    main()
