"""Thread-safe query cancellation registry for AskDB Python worker.

Propagates cancellation from Express IPC into the LangGraph agent loop
and directly to active SQLAlchemy / DBAPI database queries.
"""

import threading
from typing import Callable, Dict, Optional


class QueryCancellationRegistry:
    """Tracks in-flight queries by correlation_id and their active DB cancel callbacks."""

    def __init__(self) -> None:
        self._lock = threading.Lock()
        self._events: Dict[str, threading.Event] = {}
        self._db_cancellers: Dict[str, Callable[[], None]] = {}

    def register(self, correlation_id: Optional[str]) -> threading.Event:
        """Register a query correlation ID and return its cancellation Event."""
        event = threading.Event()
        if not correlation_id:
            return event
        with self._lock:
            self._events[str(correlation_id)] = event
        return event

    def get_event(self, correlation_id: Optional[str]) -> Optional[threading.Event]:
        if not correlation_id:
            return None
        with self._lock:
            return self._events.get(str(correlation_id))

    def set_db_canceller(
        self, correlation_id: Optional[str], callback: Optional[Callable[[], None]]
    ) -> None:
        """Attach a callback that cancels the currently executing DBAPI query."""
        if not correlation_id or callback is None:
            return
        key = str(correlation_id)
        should_invoke_immediately = False
        with self._lock:
            self._db_cancellers[key] = callback
            ev = self._events.get(key)
            if ev is not None and ev.is_set():
                should_invoke_immediately = True
        if should_invoke_immediately:
            try:
                callback()
            except Exception:
                pass

    def clear_db_canceller(self, correlation_id: Optional[str]) -> None:
        if not correlation_id:
            return
        with self._lock:
            self._db_cancellers.pop(str(correlation_id), None)

    def cancel(self, correlation_id: Optional[str]) -> bool:
        """Signal cancellation for the given query and invoke its DB cancel callback."""
        if not correlation_id:
            return False
        key = str(correlation_id)
        cb: Optional[Callable[[], None]] = None
        found = False
        with self._lock:
            ev = self._events.get(key)
            if ev is not None:
                ev.set()
                found = True
            cb = self._db_cancellers.get(key)
        if cb is not None:
            try:
                cb()
                found = True
            except Exception:
                pass
        return found

    def unregister(self, correlation_id: Optional[str]) -> None:
        if not correlation_id:
            return
        key = str(correlation_id)
        with self._lock:
            self._events.pop(key, None)
            self._db_cancellers.pop(key, None)


cancellation_registry = QueryCancellationRegistry()

