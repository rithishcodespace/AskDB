"""LangGraph ReAct Agent State Definitions for AskDB.

Defines the complete state schema tracking conversation flow, intent analysis,
schema context retrieval (RAG), tool selection and observation loops (MCP),
SQL generation with AST validation, self-correction retry budgeting,
database query execution, result analysis, and visualization generation.
"""

from typing import Any, Dict, List, Optional, TypedDict


class AgentState(TypedDict, total=False):
    """Unified state dictionary passed through all nodes in the LangGraph workflow."""

    # 1. User & Session Context
    user_id: str
    connection_id: Optional[str]
    correlation_id: Optional[str]
    dialect: str
    question: str

    # 2. Nodes A & B: Question Analysis & Intent
    analysis: str
    intent: Dict[str, Any]
    is_ambiguous: bool
    clarification_message: Optional[str]

    # 3. Node C: RAG Schema Context
    schema_context: str
    retrieved_documents: List[Dict[str, Any]]

    # 4. ReAct Agent Loop: Tool invocation & observations
    messages: List[Dict[str, Any]]
    react_step_count: int
    max_react_steps: int
    next_action: str  # "need_tool" | "generate_sql" | "clarify"
    selected_tool: Optional[str]
    tool_args: Optional[Dict[str, Any]]
    tool_observation: Optional[Any]

    # 5. Nodes J, L, M, N, O, P: SQL Generation, AST Validation & Self-Correction
    sql_query: Optional[str]
    sql_validation: Optional[Dict[str, Any]]
    validation_passed: bool
    validation_error: Optional[str]
    retry_count: int
    max_retries: int
    error_context: Optional[str]

    # 6. Nodes Q, R, S: Query Execution & Error Capture
    execution_result: Optional[Dict[str, Any]]
    execution_passed: bool
    database_error: Optional[str]

    # 7. Nodes T, V, W: Result Analysis, Natural Language Answer & Visualization
    results_analysis: Optional[str]
    natural_language_answer: Optional[str]
    visualization_config: Optional[Dict[str, Any]]

    # 8. Final Output & Status
    error_response: Optional[str]
    status: str  # "success" | "clarification" | "error"
    final_response: Dict[str, Any]

