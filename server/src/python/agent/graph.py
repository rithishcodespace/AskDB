"""AskDB LangGraph ReAct Agent Workflow.

Assembles and compiles the full LangGraph state graph connecting:
1. Question Analysis & Intent Detection
2. RAG Hybrid Schema Retrieval
3. ReAct Tool Invocation & Observation Loop (MCP)
4. SQL Generation & Dialect Targeting
5. SQLGlot AST Validation & Security Check
6. Self-Correction Retry Budgeting
7. Read-Only Query Execution via MCP
8. Result Analysis, Natural Language Answer & Visualization Configuration
9. Output Guardrail Sanitization
"""

import logging
from datetime import datetime, timezone
from typing import Any, Callable, Dict, Optional, cast

from langgraph.graph import END, START, StateGraph

from .cancellation import cancellation_registry
from .nodes import (
    analyze_question,
    analyze_query_results,
    capture_database_error,
    capture_validation_errors,
    execute_readonly_sql,
    execute_tool_node,
    generate_natural_language_answer,
    generate_sql_query,
    generate_visualization_config,
    observe_and_update,
    react_reason_and_decide,
    request_user_clarification,
    retrieve_schema_context,
    return_error_response,
    sanitize_final_response,
    self_correction,
    understand_intent,
    validate_sql_security,
)
from .state import AgentState

logger = logging.getLogger("AskDBGraph")


# ---------------------------------------------------------------------------
# Routing Functions (Conditional Edges)
# ---------------------------------------------------------------------------
def route_react_decision(state: AgentState) -> str:
    """Route from ReAct reasoning: need tool, clarify, or generate SQL."""
    action = state.get("next_action")
    if action == "need_tool":
        return "execute_tool"
    elif action == "clarify":
        return "request_clarification"
    return "generate_sql"


def route_validation_passed(state: AgentState) -> str:
    """Route based on SQLGlot AST validation result."""
    if state.get("validation_passed"):
        return "execute_sql"
    return "capture_val_error"


def route_execution_passed(state: AgentState) -> str:
    """Route based on database execution outcome."""
    if state.get("execution_passed"):
        return "analyze_results"
    return "capture_db_error"


def route_retry_budget(state: AgentState) -> str:
    """Route based on remaining self-correction retry attempts."""
    retries = state.get("retry_count", 0)
    max_retries = state.get("max_retries", 3)
    if retries < max_retries:
        return "self_correct"
    return "return_error"


# ---------------------------------------------------------------------------
# StateGraph Assembly
# ---------------------------------------------------------------------------
def build_askdb_graph() -> Any:
    """Construct and compile the AskDB ReAct agent workflow."""
    workflow = StateGraph(cast(Any, AgentState))

    # 1. Add All Nodes
    workflow.add_node("analyze_question", analyze_question)
    workflow.add_node("understand_intent", understand_intent)
    workflow.add_node("retrieve_schema", retrieve_schema_context)
    workflow.add_node("react_decide", react_reason_and_decide)
    workflow.add_node("execute_tool", execute_tool_node)
    workflow.add_node("observe_tool", observe_and_update)
    workflow.add_node("request_clarification", request_user_clarification)
    workflow.add_node("generate_sql", generate_sql_query)
    workflow.add_node("validate_sql", validate_sql_security)
    workflow.add_node("capture_val_error", capture_validation_errors)
    workflow.add_node("self_correct", self_correction)
    workflow.add_node("execute_sql", execute_readonly_sql)
    workflow.add_node("capture_db_error", capture_database_error)
    workflow.add_node("analyze_results", analyze_query_results)
    workflow.add_node("generate_answer", generate_natural_language_answer)
    workflow.add_node("generate_viz", generate_visualization_config)
    workflow.add_node("return_error", return_error_response)
    workflow.add_node("sanitize_output", sanitize_final_response)

    # 2. Add Fixed Edges
    workflow.add_edge(START, "analyze_question")
    workflow.add_edge("analyze_question", "understand_intent")
    workflow.add_edge("understand_intent", "retrieve_schema")
    workflow.add_edge("retrieve_schema", "react_decide")

    # 3. ReAct Decision Conditional Edge
    workflow.add_conditional_edges(
        "react_decide",
        route_react_decision,
        {
            "execute_tool": "execute_tool",
            "request_clarification": "request_clarification",
            "generate_sql": "generate_sql",
        },
    )

    # ReAct Tool Loop
    workflow.add_edge("execute_tool", "observe_tool")
    workflow.add_edge("observe_tool", "react_decide")

    # Ambiguity clarification terminates via output sanitizer
    workflow.add_edge("request_clarification", "sanitize_output")

    # 4. SQL Generation & Validation
    workflow.add_edge("generate_sql", "validate_sql")

    # 5. Validation Passed Conditional Edge
    workflow.add_conditional_edges(
        "validate_sql",
        route_validation_passed,
        {
            "execute_sql": "execute_sql",
            "capture_val_error": "capture_val_error",
        },
    )

    # 6. Retry Budget Conditional Edge (Validation Failures)
    workflow.add_conditional_edges(
        "capture_val_error",
        route_retry_budget,
        {
            "self_correct": "self_correct",
            "return_error": "return_error",
        },
    )

    # Self-Correction loops back to SQL Generation
    workflow.add_edge("self_correct", "generate_sql")

    # 7. Database Execution Passed Conditional Edge
    workflow.add_conditional_edges(
        "execute_sql",
        route_execution_passed,
        {
            "analyze_results": "analyze_results",
            "capture_db_error": "capture_db_error",
        },
    )

    # Retry Budget Conditional Edge (Database Execution Failures)
    workflow.add_conditional_edges(
        "capture_db_error",
        route_retry_budget,
        {
            "self_correct": "self_correct",
            "return_error": "return_error",
        },
    )

    # 8. Result Synthesis & Visualization Flow
    workflow.add_edge("analyze_results", "generate_answer")
    workflow.add_edge("generate_answer", "generate_viz")
    workflow.add_edge("generate_viz", "sanitize_output")

    # 9. Error Response Flow
    workflow.add_edge("return_error", "sanitize_output")

    # 10. Final Sanitized Output to End
    workflow.add_edge("sanitize_output", END)

    return workflow


# Pre-compile the app instance
askdb_graph_app = build_askdb_graph().compile()


def _iso_now() -> str:
    return datetime.now(timezone.utc).isoformat()


# Map LangGraph internal node names to user-facing progress stages
_STAGE_SEQUENCE = [
    "Retrieving Schema",
    "Generating SQL",
    "Validating AST",
    "Executing SQL",
    "Building Chart",
]

_NODE_TO_STAGE = {
    "analyze_question": "Retrieving Schema",
    "understand_intent": "Retrieving Schema",
    "retrieve_schema": "Retrieving Schema",
    "react_decide": "Generating SQL",
    "execute_tool": "Generating SQL",
    "observe_tool": "Generating SQL",
    "generate_sql": "Generating SQL",
    "self_correct": "Generating SQL",
    "request_clarification": "Generating SQL",
    "validate_sql": "Validating AST",
    "capture_val_error": "Validating AST",
    "execute_sql": "Executing SQL",
    "capture_db_error": "Executing SQL",
    "analyze_results": "Building Chart",
    "generate_answer": "Building Chart",
    "generate_viz": "Building Chart",
    "sanitize_output": "Building Chart",
    "return_error": "Building Chart",
}

_STAGE_MESSAGES = {
    "Retrieving Schema": {
        "started": "Retrieving relevant database schema and relationships...",
        "completed": "Database schema context loaded.",
    },
    "Generating SQL": {
        "started": "Generating dialect-specific SQL query...",
        "completed": "SQL query generated.",
    },
    "Validating AST": {
        "started": "Validating SQL syntax and read-only guardrails...",
        "completed": "SQL AST validation passed.",
        "failed": "SQL validation failed; attempting self-correction.",
    },
    "Executing SQL": {
        "started": "Executing read-only SQL query via MCP...",
        "completed": "Query executed successfully.",
        "failed": "Database execution failed.",
    },
    "Building Chart": {
        "started": "Synthesizing answer and visualization specification...",
        "completed": "Response and chart ready.",
    },
}


def run_agent(
    question: str,
    user_id: str = "default_user",
    connection_id: Optional[str] = None,
    max_retries: int = 3,
    max_react_steps: int = 3,
    on_progress: Optional[Callable[[Dict[str, Any]], None]] = None,
    correlation_id: Optional[str] = None,
) -> Dict[str, Any]:
    """Execute the AskDB LangGraph ReAct agent workflow on a user question."""
    cancel_event = cancellation_registry.register(correlation_id)
    initial_state: AgentState = {
        "question": question,
        "user_id": str(user_id),
        "connection_id": str(connection_id) if connection_id is not None else None,
        "correlation_id": str(correlation_id) if correlation_id is not None else None,
        "dialect": "postgresql",
        "react_step_count": 0,
        "max_react_steps": max_react_steps,
        "retry_count": 0,
        "max_retries": max_retries,
        "messages": [],
    }

    def _cancelled_response() -> Dict[str, Any]:
        return {
            "success": False,
            "cancelled": True,
            "status": "cancelled",
            "answer": "Query cancelled by user.",
            "textResult": "Query cancelled by user.",
            "sql": None,
            "columns": [],
            "rows": [],
            "visualization": None,
            "error": "Query cancelled by user.",
        }

    run_config: Dict[str, Any] = {
        "run_name": "askdb_nl2sql",
        "tags": ["askdb", "nl2sql"],
        "metadata": {
            "correlation_id": str(correlation_id) if correlation_id is not None else None,
            "connection_id": str(connection_id) if connection_id is not None else None,
            "user_id": str(user_id),
        },
    }

    try:
        if on_progress is None:
            final_state = askdb_graph_app.invoke(initial_state, config=run_config)
            if cancel_event.is_set():
                return _cancelled_response()
            return final_state.get("final_response") or {}

        active_stage: Optional[str] = "Retrieving Schema"
        completed_stages = set()
        final_response: Dict[str, Any] = {}

        def _emit(stage: str, status: str, message: Optional[str] = None) -> None:
            msg = message or _STAGE_MESSAGES.get(stage, {}).get(status, f"{stage} {status}")
            on_progress({
                "node": stage,
                "status": status,
                "message": msg,
                "timestamp": _iso_now(),
            })

        _emit("Retrieving Schema", "started")

        for update in askdb_graph_app.stream(initial_state, config=run_config, stream_mode="updates"):
            if cancel_event.is_set():
                _emit(active_stage or "Executing SQL", "failed", "Query cancelled by user.")
                return _cancelled_response()
            if not isinstance(update, dict):
                continue

            for node_name, node_output in update.items():
                if isinstance(node_output, dict) and node_output.get("final_response"):
                    final_response = node_output["final_response"]

                stage = _NODE_TO_STAGE.get(node_name)
                if not stage:
                    continue

                if stage != active_stage:
                    if active_stage and active_stage not in completed_stages:
                        _emit(active_stage, "completed")
                        completed_stages.add(active_stage)
                    active_stage = stage
                    if stage not in completed_stages:
                        _emit(stage, "started")

                # Emit stage completion/failure on terminal node of each stage
                if node_name == "retrieve_schema" and stage not in completed_stages:
                    _emit(stage, "completed")
                    completed_stages.add(stage)
                    active_stage = "Generating SQL"
                    _emit("Generating SQL", "started")
                elif node_name == "generate_sql" and stage not in completed_stages:
                    _emit(stage, "completed")
                    completed_stages.add(stage)
                    active_stage = "Validating AST"
                    _emit("Validating AST", "started")
                elif node_name == "validate_sql":
                    if isinstance(node_output, dict) and node_output.get("validation_passed") is False:
                        _emit("Validating AST", "failed")
                    elif "Validating AST" not in completed_stages:
                        _emit("Validating AST", "completed")
                        completed_stages.add("Validating AST")
                        active_stage = "Executing SQL"
                        _emit("Executing SQL", "started")
                elif node_name == "execute_sql":
                    if isinstance(node_output, dict) and node_output.get("execution_passed") is False:
                        _emit("Executing SQL", "failed")
                    elif "Executing SQL" not in completed_stages:
                        _emit("Executing SQL", "completed")
                        completed_stages.add("Executing SQL")
                        active_stage = "Building Chart"
                        _emit("Building Chart", "started")
                elif node_name == "sanitize_output" and "Building Chart" not in completed_stages:
                    _emit("Building Chart", "completed")
                    completed_stages.add("Building Chart")

        if cancel_event.is_set():
            return _cancelled_response()

        if active_stage and active_stage not in completed_stages and active_stage in _STAGE_SEQUENCE:
            _emit(active_stage, "completed")

        return final_response
    except Exception as exc:
        if cancel_event.is_set():
            if on_progress is not None:
                on_progress({
                    "node": "Executing SQL",
                    "status": "failed",
                    "message": "Query cancelled by user.",
                    "timestamp": _iso_now(),
                })
            return _cancelled_response()
        logger.error(f"Error during LangGraph agent execution: {exc}")
        if on_progress is not None:
            on_progress({
                "node": "Building Chart",
                "status": "failed",
                "message": "Agent encountered an error while processing the query.",
                "timestamp": _iso_now(),
            })
        return {
            "success": False,
            "status": "error",
            "answer": f"Agent encountered an error while processing query: {str(exc)}",
            "textResult": f"Agent encountered an error while processing query: {str(exc)}",
            "sql": None,
            "columns": [],
            "rows": [],
            "visualization": None,
            "error": str(exc),
        }
    finally:
        cancellation_registry.unregister(correlation_id)

