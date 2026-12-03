"""In-memory Engine Manager for SQLAlchemy database connections.

Maintains an in-memory dictionary of SQLAlchemy Engine objects identified by
(user_id, connection_id). Provides thread-safe management, prevents duplicate
engines, guarantees user isolation, and cleans up connection pools on removal.
"""

import threading
from typing import Any, Dict, Optional, Tuple
from sqlalchemy.engine import Engine
from .connection_factory import ConnectionFactory
from .connection_tester import ConnectionTester, sanitize_error_message


class EngineManager:
    """Manages active SQLAlchemy engines with per-user, per-connection isolation."""

    def __init__(self) -> None:
        self._engines: Dict[Tuple[str, str], Engine] = {}
        self._configs: Dict[Tuple[str, str], Dict[str, Any]] = {}
        self._lock = threading.RLock()

    @staticmethod
    def _make_key(user_id: Any, connection_id: Any) -> Tuple[str, str]:
        if user_id is None or connection_id is None:
            raise ValueError("user_id and connection_id must both be provided")
        return (str(user_id), str(connection_id))

    def create_engine(self, user_id: Any, connection_id: Any, config: Dict[str, Any]) -> Dict[str, Any]:
        """Create, test, and register a SQLAlchemy engine for a user and connection.

        If an engine already exists for (user_id, connection_id), it will be cleanly
        disposed and replaced with the newly validated engine.

        If the connection test fails, the newly created engine is immediately disposed
        and NOT registered in memory.

        Args:
            user_id: Identity of the user/guest session.
            connection_id: Identifier of the connection.
            config: Database connection configuration dictionary.

        Returns:
            Dict[str, Any]: Status information for the created engine.
        """
        key = self._make_key(user_id, connection_id)

        # 1. Instantiate the Engine without holding the lock for network I/O
        new_engine: Optional[Engine] = None
        try:
            new_engine = ConnectionFactory.create_engine(config, is_temporary=False)
            
            # 2. Test connectivity with a SELECT 1 ping before registering
            test_res = ConnectionTester.test_existing_engine(new_engine)
            if not test_res.get("success"):
                # Clean up immediately and do not leave unused engine in memory
                if new_engine is not None:
                    try:
                        new_engine.dispose()
                    except Exception:
                        pass
                err_msg = test_res.get("error") or "Failed to connect to database"
                raise ConnectionError(err_msg)

        except Exception as e:
            if new_engine is not None:
                try:
                    new_engine.dispose()
                except Exception:
                    pass
            # Ensure failed connections never leave a stale engine marked active
            with self._lock:
                stale = self._engines.pop(key, None)
                self._configs.pop(key, None)
            if stale is not None:
                try:
                    stale.dispose()
                except Exception:
                    pass
            sanitized = sanitize_error_message(e, config)
            raise ConnectionError(sanitized)

        # 3. Register under thread safety, disposing any existing engine for the same key
        with self._lock:
            existing = self._engines.pop(key, None)
            if existing is not None:
                try:
                    existing.dispose()
                except Exception:
                    pass

            self._engines[key] = new_engine
            # Store sanitized metadata (strip password)
            safe_config = {k: v for k, v in config.items() if k.lower() != "password"}
            self._configs[key] = safe_config

        return {
            "success": True,
            "status": "Active",
            "user_id": str(user_id),
            "connection_id": str(connection_id),
            "latency_ms": test_res.get("latency_ms", 0),
            "driver": new_engine.driver,
        }

    def get_engine(self, user_id: Any, connection_id: Any) -> Optional[Engine]:
        """Retrieve an Engine for a specific user and connection ID.

        Enforces isolation: one user cannot retrieve another user's engine.
        """
        key = self._make_key(user_id, connection_id)
        with self._lock:
            return self._engines.get(key)

    def remove_engine(self, user_id: Any, connection_id: Any) -> bool:
        """Dispose of and remove an Engine for (user_id, connection_id).

        Returns True if an engine was removed and disposed, False if not found.
        """
        key = self._make_key(user_id, connection_id)
        with self._lock:
            engine = self._engines.pop(key, None)
            self._configs.pop(key, None)

        if engine is not None:
            try:
                engine.dispose()
            except Exception:
                pass
            return True
        return False

    def dispose_engine(self, user_id: Any, connection_id: Any) -> bool:
        """Alias for remove_engine."""
        return self.remove_engine(user_id, connection_id)

    def get_connection_status(self, user_id: Any, connection_id: Any) -> Dict[str, Any]:
        """Check status of an engine in memory and verify connectivity with a ping."""
        key = self._make_key(user_id, connection_id)
        with self._lock:
            engine = self._engines.get(key)
            config = self._configs.get(key, {})

        if engine is None:
            return {
                "active": False,
                "status": "Disconnected",
                "user_id": str(user_id),
                "connection_id": str(connection_id),
            }

        # Probe the active engine
        test_res = ConnectionTester.test_existing_engine(engine)
        pool = engine.pool
        pool_info: Dict[str, Any] = {}
        try:
            pool_info = {
                "size": getattr(pool, "size", lambda: 0)(),
                "checkedin": getattr(pool, "checkedin", lambda: 0)(),
                "checkedout": getattr(pool, "checkedout", lambda: 0)(),
                "overflow": getattr(pool, "overflow", lambda: 0)(),
            }
        except Exception:
            pass

        return {
            "active": test_res.get("success", False),
            "status": "Active" if test_res.get("success") else "Error",
            "user_id": str(user_id),
            "connection_id": str(connection_id),
            "latency_ms": test_res.get("latency_ms", 0),
            "driver": engine.driver,
            "pool": pool_info,
            "error": test_res.get("error") if not test_res.get("success") else None,
        }

    def remove_user_engines(self, user_id: Any) -> int:
        """Dispose of and remove all engines registered for a specific user.

        Args:
            user_id: Identity of the user whose engines should be disposed.

        Returns:
            int: Number of engines cleanly disposed.
        """
        u_str = str(user_id)
        engines_to_dispose = []
        with self._lock:
            keys_to_remove = [k for k in self._engines.keys() if k[0] == u_str]
            for k in keys_to_remove:
                engines_to_dispose.append(self._engines.pop(k))
                self._configs.pop(k, None)

        count = 0
        for eng in engines_to_dispose:
            try:
                eng.dispose()
                count += 1
            except Exception:
                pass
        return count

    def dispose_all(self) -> int:
        """Dispose of all registered engines on shutdown. Returns count of disposed engines."""
        with self._lock:
            to_dispose = list(self._engines.values())
            self._engines.clear()
            self._configs.clear()

        count = 0
        for eng in to_dispose:
            try:
                eng.dispose()
                count += 1
            except Exception:
                pass
        return count


# Singleton instance for process-level reuse
engine_manager = EngineManager()

