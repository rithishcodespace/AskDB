"""Persistent Python Worker for SQLAlchemy Database Operations.

Communicates with Express.js via JSON-Lines IPC over stdin/stdout.
Processes requests concurrently without restarting.
Logs exclusively to stderr.
"""

import json
import os
import signal
import sys
from typing import Any, Dict, Optional

# Ensure current directory (src/python) is in sys.path
CURRENT_DIR = os.path.dirname(os.path.abspath(__file__))
if CURRENT_DIR not in sys.path:
    sys.path.insert(0, CURRENT_DIR)

from database_engine.connection_tester import ConnectionTester
from database_engine.engine_manager import engine_manager


def log(msg: str) -> None:
    """Write diagnostic logs exclusively to stderr."""
    sys.stderr.write(f"[python-worker] {msg}\n")
    sys.stderr.flush()


def send_response(response: Dict[str, Any]) -> None:
    """Send JSON response to stdout as a single line, followed by flush."""
    try:
        serialized = json.dumps(response, separators=(",", ":"))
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
        if action in ("ingest_schema", "sync_schema"):
            user_id = payload.get("user_id")
            database_id = payload.get("database_id") or payload.get("connection_id")
            schema_name = payload.get("schema_name")
            enrich = bool(payload.get("enrich", False))

            if user_id is None or database_id is None:
                send_response({
                    "id": req_id,
                    "success": False,
                    "error": "Both 'user_id' and 'database_id' are required for schema ingestion",
                })
                return

            from rag.schema_ingestion import ingest_database_schema
            result = ingest_database_schema(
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
    """Main loop for persistent worker."""
    def on_exit(signum, frame):
        log(f"Worker shutting down on signal {signum}...")
        try:
            count = engine_manager.dispose_all()
            log(f"Disposed {count} engines cleanly.")
        except Exception as e:
            log(f"Error disposing engines on exit: {e}")
        sys.exit(0)

    signal.signal(signal.SIGINT, on_exit)
    signal.signal(signal.SIGTERM, on_exit)

    log(f"Python SQLAlchemy worker started (PID {os.getpid()})")

    # Read lines continuously from stdin
    try:
        for line in sys.stdin:
            handle_request(line)
    except KeyboardInterrupt:
        pass
    except Exception as e:
        log(f"Worker stdin loop fatal exception: {e}")
    finally:
        engine_manager.dispose_all()
        log("Worker terminated.")


if __name__ == "__main__":
    main()
