"""AskDB FastMCP Package.

Exposes the FastMCP server, LangChain client integration, and 12 database tools
across Connection, Schema, Statistics, and Query domains for LangGraph agents.
"""

from pkgutil import extend_path
__path__ = extend_path(__path__, __name__)

from .server import mcp, run_server
from .client import create_mcp_client, get_mcp_tools, bind_user_context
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

