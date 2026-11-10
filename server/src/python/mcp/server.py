"""AskDB FastMCP Server.

Initializes the official FastMCP server named 'AskDB', registers all 12 database tools
from the four tool modules, and exposes them via Streamable HTTP transport at /mcp.
"""

import os
import sys

# Ensure src/python directory is in sys.path and avoid local 'mcp' shadowing official 'mcp'
_CURRENT_DIR = os.path.dirname(os.path.abspath(__file__))
_PYTHON_ROOT = os.path.dirname(_CURRENT_DIR)

if sys.path and os.path.abspath(sys.path[0]) == _CURRENT_DIR:
    sys.path.pop(0)

if _PYTHON_ROOT not in sys.path:
    sys.path.insert(0, _PYTHON_ROOT)

import mcp as _official_mcp
if _CURRENT_DIR not in _official_mcp.__path__:
    _official_mcp.__path__.insert(0, _CURRENT_DIR)

from fastmcp import FastMCP

if __name__ == "__main__" and (__package__ is None or __package__ == ""):
    __package__ = "mcp"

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

# 1. Initialize FastMCP Server named 'AskDB'
mcp = FastMCP("AskDB")

# 2. Register all 12 tools using official FastMCP tool registration
_ALL_TOOLS = [
    # Connection Tools
    get_database_info,
    test_connection,
    # Schema Tools
    list_tables,
    get_table_schema,
    get_foreign_keys,
    get_table_relationships,
    get_table_sample,
    get_distinct_values,
    # Statistics Tools
    get_table_stats,
    # Query Tools
    validate_sql,
    explain_query,
    execute_readonly_query,
]

for tool_fn in _ALL_TOOLS:
    mcp.add_tool(tool_fn) # instead of @mcp.tool()


def run_server(
    host: str = "127.0.0.1",
    port: int = 8001,
    path: str = "/mcp",
) -> None:
    """Run FastMCP server using Streamable HTTP transport.

    Args:
        host: Host address to bind (default: 127.0.0.1).
        port: Port number (default: 8001).
        path: Streamable HTTP endpoint path (default: /mcp).
    """
    mcp.run(
        transport="streamable-http",
        host=host,
        port=port,
        path=path,
    )


if __name__ == "__main__":
    run_server()