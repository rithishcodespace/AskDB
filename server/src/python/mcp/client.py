
"""AskDB MCP Client.

Integrates FastMCP Streamable HTTP tools into LangChain and LangGraph
using langchain-mcp-adapters.

Provides secure user-specific connection binding for ReAct agents.
"""

from copy import deepcopy
from typing import Any, Dict, List, Optional, Type

from pydantic import BaseModel, Field, create_model
from langchain_core.tools import BaseTool, StructuredTool
from langchain_mcp_adapters.client import MultiServerMCPClient


DEFAULT_MCP_SERVER_URL = "http://127.0.0.1:8001/mcp"

CONNECTION_FIELDS = {"user_id", "connection_id"}


# ---------------------------------------------------------
# 1. MCP Client Initialization
# ---------------------------------------------------------

def create_mcp_client(
    url: str = DEFAULT_MCP_SERVER_URL,
) -> MultiServerMCPClient:
    """Create a client configured for Streamable HTTP."""

    return MultiServerMCPClient(
        {
            "askdb": {
                "transport": "streamable_http",
                "url": url,
            }
        }
    )


# ---------------------------------------------------------
# 2. MCP Tool Discovery
# ---------------------------------------------------------

async def get_mcp_tools(
    url: str = DEFAULT_MCP_SERVER_URL,
    client: Optional[MultiServerMCPClient] = None,
) -> List[BaseTool]:
    """Discover MCP tools and convert them into LangChain tools."""

    mcp_client = client or create_mcp_client(url)

    try:
        tools = await mcp_client.get_tools()

        if not tools:
            raise RuntimeError("No MCP tools discovered.")

        return tools

    except Exception as exc:
        raise ConnectionError(
            f"Failed to discover MCP tools from '{url}'. "
            "Ensure the FastMCP server is running."
        ) from exc


# ---------------------------------------------------------
# 3. Create Filtered Tool Schema
# ---------------------------------------------------------

def create_filtered_schema(tool: BaseTool) -> Type[BaseModel]:
    """Create a schema that hides internal connection identifiers.

    The LLM should only see functional tool arguments such as:
    table_name, column_name, sql, limit, etc. (not user_id or connection_id)
    """

    original_schema = tool.args_schema

    # Case 1: Pydantic schema
    if (
        isinstance(original_schema, type)
        and issubclass(original_schema, BaseModel)
    ):
        field_definitions = {
            name: (
                field.annotation,
                deepcopy(field),
            )
            for name, field in original_schema.model_fields.items()
            if name not in CONNECTION_FIELDS
        }

        build_model: Any = create_model
        return build_model(
            f"{tool.name}Input",
            **field_definitions,
        )

    # Case 2: JSON Schema dictionary
    if isinstance(original_schema, dict):

        properties = original_schema.get("properties", {})
        required = set(original_schema.get("required", []))

        type_mapping = {
            "string": str,
            "integer": int,
            "number": float,
            "boolean": bool,
            "object": dict,
            "array": list,
        }

        field_definitions = {}

        for name, metadata in properties.items():

            if name in CONNECTION_FIELDS:
                continue

            json_type = metadata.get("type", "string")

            if isinstance(json_type, list):
                json_type = next(
                    (t for t in json_type if t != "null"),
                    "string",
                )

            python_type = type_mapping.get(json_type, Any)

            description = metadata.get("description", "")

            if name in required:
                field_definitions[name] = (
                    python_type,
                    Field(description=description),
                )
            else:
                field_definitions[name] = (
                    Optional[python_type],
                    Field(default=None, description=description),
                )

        build_model: Any = create_model
        return build_model(
            f"{tool.name}Input",
            **field_definitions,
        )

    raise TypeError(
        f"Unsupported argument schema for MCP tool: {tool.name}"
    )


# ---------------------------------------------------------
# 4. Bind Authenticated User Context
# ---------------------------------------------------------

def bind_user_context( # Automatically inject authenticated user and connection information whenever the LLM invokes a tool.
    tools: List[BaseTool],
    user_id: str,
    connection_id: str,
) -> List[BaseTool]:
    """Bind authenticated database context to MCP tools.

    Connection identifiers are injected by the application
    and hidden from the LLM.

    Tools that do not require database connection context
    (e.g. validate_sql) are invoked without these arguments.
    """

    bound_tools: List[BaseTool] = []

    authenticated_user_id = user_id
    authenticated_connection_id = connection_id

    for tool in tools:

        original_schema = tool.args_schema

        # Determine which arguments the original MCP tool accepts.
        if (
            isinstance(original_schema, type)
            and issubclass(original_schema, BaseModel)
        ):
            original_fields = set(
                original_schema.model_fields.keys()
            )

        elif isinstance(original_schema, dict):
            original_fields = set(
                original_schema.get("properties", {}).keys()
            )

        else:
            raise TypeError(
                f"Unsupported schema for tool: {tool.name}"
            )

        # Only inject identifiers accepted by this tool.
        requires_user_id = "user_id" in original_fields
        requires_connection_id = "connection_id" in original_fields

        # Create a filtered schema for the LLM.
        clean_schema = create_filtered_schema(tool)

        # Factory prevents closure variable capture issues.
        def create_bound_coroutine(
            original_tool: BaseTool,
            inject_user: bool,
            inject_connection: bool,
        ):

            async def invoke(**kwargs: Any) -> Any:
                call_kwargs = dict(kwargs)

                # Inject trusted application context.
                if inject_user:
                    call_kwargs["user_id"] = authenticated_user_id

                if inject_connection:
                    call_kwargs["connection_id"] = (
                        authenticated_connection_id
                    )

                return await original_tool.ainvoke(call_kwargs)

            return invoke

        bound_coroutine = create_bound_coroutine(
            tool,
            requires_user_id,
            requires_connection_id,
        )

        # Create LangChain-compatible tool with filtered schema.
        bound_tool = StructuredTool.from_function(
            coroutine=bound_coroutine,
            name=tool.name,
            description=tool.description,
            args_schema=clean_schema,
        )

        bound_tools.append(bound_tool)

    return bound_tools
