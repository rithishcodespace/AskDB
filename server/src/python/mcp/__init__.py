"""AskDB FastMCP Package.

Exposes the FastMCP server, LangChain client integration, and 12 database tools
across Connection, Schema, Statistics, and Query domains for LangGraph agents.
Safely integrates with the official Python 'mcp' SDK so both coexist seamlessly.
"""

import os
import sys
import pkgutil
from typing import Any

# Ensure official site-packages mcp symbols (LoggingLevel, ServerSession, etc.)
# are preserved so FastMCP and standard MCP clients work without circular conflict.
_current_dir = os.path.dirname(os.path.abspath(__file__))
_parent_dir = os.path.dirname(_current_dir)

_removed = False
if _parent_dir in sys.path:
    sys.path.remove(_parent_dir)
    _removed = True

_local_mod = sys.modules.pop("mcp", None)
try:
    import mcp as _official_mcp
    if _current_dir not in _official_mcp.__path__:
        _official_mcp.__path__.append(_current_dir)
    __path__ = _official_mcp.__path__
except Exception:
    __path__ = pkgutil.extend_path(__path__, __name__)
finally:
    if _removed and _parent_dir not in sys.path:
        sys.path.insert(0, _parent_dir)

# Expose AskDB MCP database tools
from .tools.connection import get_database_info, test_connection
from .tools.query import execute_readonly_query, explain_query, validate_sql
from .tools.schema import (
    get_distinct_values,
    get_foreign_keys,
    get_table_relationships,
    get_table_sample,
    get_table_schema,
    list_tables,
)
from .tools.statistics import get_table_stats


def __getattr__(name: str) -> Any:
    """Lazy-load server and client to avoid eager circular dependencies."""
    if name in ("mcp", "run_server"):
        from .server import mcp, run_server
        return locals()[name]
    if name in ("create_mcp_client", "get_mcp_tools", "bind_user_context"):
        from .client import create_mcp_client, get_mcp_tools, bind_user_context
        return locals()[name]
    # Check if attribute exists on official mcp module
    try:
        import mcp as _off
        if hasattr(_off, name):
            return getattr(_off, name)
    except Exception:
        pass
    raise AttributeError(f"module '{__name__}' has no attribute '{name}'")


__all__ = [
    "mcp",
    "run_server",
    "create_mcp_client",
    "get_mcp_tools",
    "bind_user_context",
    # 12 Database Tools
    "get_database_info",
    "test_connection",
    "list_tables",
    "get_table_schema",
    "get_foreign_keys",
    "get_table_relationships",
    "get_table_sample",
    "get_distinct_values",
    "get_table_stats",
    "validate_sql",
    "explain_query",
    "execute_readonly_query",
]
