"""LangGraph ReAct Agent Node Implementations for AskDB.

Executes all nodes in the ReAct loop:
- Question & Intent Analysis (Nodes A & B)
- Schema Context Retrieval via RAG (Node C)
- ReAct Reason & Decide (Node D / E)
- MCP Tool Execution & Observation (Nodes F, G, H, I)
- Ambiguity Clarification (Node K)
- SQL Generation (Node J)
- SQLGlot AST Validation & Security Checks (Nodes L & M)
- Error Capture & Self-Correction (Nodes N, O, P, S)
- Safe Read-Only SQL Execution via MCP (Nodes Q & R)
- Result Analysis & Natural Language Synthesis (Nodes T & V)
- Visualization Configuration (Node W)
- Output Guardrail Sanitization (G5)
"""

import json
import logging
import os
import re
from typing import Any, Dict, List, Optional
from pydantic import SecretStr

from dotenv import load_dotenv

# Ensure environment variables are loaded
load_dotenv(os.path.join(os.path.dirname(os.path.dirname(os.path.dirname(__file__))), ".env"))

logger = logging.getLogger("AskDBAgent")

from guardrails.output_guard import OutputGuard
from guardrails.sql_guard import SQLGuard
from mcp.tools.connection import _resolve_engine, get_database_info
from mcp.tools.query import execute_readonly_query
from mcp.tools.schema import (
    get_distinct_values,
    get_foreign_keys,
    get_table_relationships,
    get_table_sample,
    get_table_schema,
    list_tables,
)
from mcp.tools.statistics import get_table_stats
from rag.retriever import retrieve_schema

from .prompts import (
    INTENT_ANALYSIS_SYSTEM_PROMPT,
    REACT_DECISION_SYSTEM_PROMPT,
    RESULT_ANALYSIS_SYSTEM_PROMPT,
    SELF_CORRECTION_SYSTEM_PROMPT,
    SQL_GENERATION_SYSTEM_PROMPT,
    VISUALIZATION_SYSTEM_PROMPT,
)
from .state import AgentState


# ---------------------------------------------------------------------------
# LLM Initialization with multi-model fallback
# ---------------------------------------------------------------------------
def _content_to_str(content: Any) -> str:
    """Safely convert LangChain message content (str | list) into a string."""
    if isinstance(content, str):
        return content
    if isinstance(content, list):
        parts: List[str] = []
        for item in content:
            if isinstance(item, str):
                parts.append(item)
            elif isinstance(item, dict):
                parts.append(item.get("text", "") or json.dumps(item))
            else:
                parts.append(str(item))
        return "".join(parts)
    return str(content or "")


def _get_llm(model: Optional[str] = None) -> Any:
    """Instantiate ChatGroq with API key and robust fallback options."""
    api_key = os.environ.get("GROQ_API_KEY")
    if not api_key:
        raise ValueError("GROQ_API_KEY environment variable is required.")

    from langchain_groq import ChatGroq

    chosen_model = model or "openai/gpt-oss-120b"
    return ChatGroq(
        model=chosen_model,
        api_key=SecretStr(api_key),
        temperature=0.1,
        max_retries=2,
    )


def _safe_json_parse(text: Any) -> Dict[str, Any]:
    """Extract and parse JSON object from LLM response cleanly."""
    str_val = _content_to_str(text)
    if not str_val:
        return {}
    cleaned = str_val.strip()
    # Strip markdown code blocks if present
    if cleaned.startswith("```"):
        cleaned = re.sub(r"^```(?:json)?\s*", "", cleaned)
        cleaned = re.sub(r"\s*```$", "", cleaned)
    try:
        return json.loads(cleaned)
    except Exception:
        # Search for first JSON object
        match = re.search(r"\{.*\}", cleaned, re.DOTALL)
        if match:
            try:
                return json.loads(match.group(0))
            except Exception:
                pass
    return {}


# ---------------------------------------------------------------------------
# Node A: Analyze User Question
# ---------------------------------------------------------------------------
def analyze_question(state: AgentState) -> Dict[str, Any]:
    """Extract basic entities, filters, and metrics from the question."""
    question = state.get("question", "")
    analysis = f"Analyzing question: '{question}' for targeted entity and metric extraction."
    return {"analysis": analysis}


# ---------------------------------------------------------------------------
# Node B: Understand Intent & Query Requirements
# ---------------------------------------------------------------------------
def understand_intent(state: AgentState) -> Dict[str, Any]:
    """Determine query intent, ambiguity score, and target database dialect."""
    question = state.get("question", "")
    user_id = state.get("user_id", "default_user")
    connection_id = state.get("connection_id")

    dialect = "postgres"
    if connection_id:
        try:
            engine = _resolve_engine(user_id, str(connection_id))
            d_name = engine.dialect.name
            dialect = "postgres" if d_name in ("postgresql", "pgsql") else d_name
        except Exception:
            dialect = "postgres"

    # Fast heuristic check for empty or obviously vague questions
    q_lower = question.strip().lower()
    if len(q_lower) < 4 or q_lower in ("what", "show", "data", "select", "query", "run"):
        return {
            "dialect": dialect,
            "is_ambiguous": True,
            "clarification_message": "Could you please specify which table or information you would like to query?",
            "intent": {"is_ambiguous": True, "intent_summary": "Too brief or vague"},
        }

    try:
        llm = _get_llm()
        resp = llm.invoke([
            {"role": "system", "content": INTENT_ANALYSIS_SYSTEM_PROMPT},
            {"role": "user", "content": question},
        ])
        raw_content = _content_to_str(resp.content)
        intent_data = _safe_json_parse(raw_content)
        is_ambiguous = bool(intent_data.get("is_ambiguous", False))
        clarification_msg = intent_data.get("clarification_question")

        return {
            "dialect": dialect,
            "intent": intent_data,
            "is_ambiguous": is_ambiguous,
            "clarification_message": clarification_msg,
        }
    except Exception as exc:
        logger.warning(f"Intent analysis LLM fallback: {exc}")
        return {
            "dialect": dialect,
            "intent": {"is_ambiguous": False, "intent_summary": question},
            "is_ambiguous": False,
            "clarification_message": None,
        }


# ---------------------------------------------------------------------------
# Node C: Retrieve Relevant Schema Context (RAG Module)
# ---------------------------------------------------------------------------
def retrieve_schema_context(state: AgentState) -> Dict[str, Any]:
    """Fetch relevant schema documentation from Qdrant vector store via AskDBHybridRetriever."""
    question = state.get("question", "")
    user_id = state.get("user_id")
    connection_id = state.get("connection_id")

    try:
        rag_res = retrieve_schema(
            query=question,
            user_id=user_id,
            connection_id=connection_id,
            top_k=5,
        )
        docs = rag_res.get("documents", [])
        context_str = rag_res.get("schema_context", "")

        # If RAG returned empty but database connection is available, fetch live table list
        if not docs and connection_id:
            try:
                table_list_res = list_tables(str(user_id), str(connection_id))
                tbls = table_list_res.get("tables", [])
                if tbls:
                    context_str = f"Connected Database Tables:\n" + "\n".join(f"- {t}" for t in tbls[:15])
            except Exception:
                pass

        return {
            "schema_context": context_str or "No specific database schema documentation found for this query.",
            "retrieved_documents": docs,
        }
    except Exception as exc:
        logger.warning(f"RAG retrieval notice: {exc}")
        return {
            "schema_context": "Schema retrieval in progress.",
            "retrieved_documents": [],
        }


# ---------------------------------------------------------------------------
# Node D / E: ReAct Agent: Reason & Decide
# ---------------------------------------------------------------------------
def react_reason_and_decide(state: AgentState) -> Dict[str, Any]:
    """ReAct decision brain: determines whether to call an MCP tool, generate SQL, or clarify."""
    if state.get("is_ambiguous"):
        return {"next_action": "clarify"}

    step_count = state.get("react_step_count", 0)
    max_steps = state.get("max_react_steps", 3)

    # Cut off tool loop if step limit reached
    if step_count >= max_steps:
        return {"next_action": "generate_sql"}

    question = state.get("question", "")
    schema_context = state.get("schema_context", "")
    messages = state.get("messages", [])

    history_str = "\n".join([f"- {m.get('role')}: {m.get('content')}" for m in messages[-4:]]) if messages else "None"

    user_prompt = f"""Question: {question}

Current Schema Context:
{schema_context}

Prior Tool Observations:
{history_str}

Choose your next action (generate_sql, need_tool, or clarify):"""

    try:
        llm = _get_llm("openai/gpt-oss-20b")
        resp = llm.invoke([
            {"role": "system", "content": REACT_DECISION_SYSTEM_PROMPT},
            {"role": "user", "content": user_prompt},
        ])
        raw_content = _content_to_str(resp.content)
        decision = _safe_json_parse(raw_content)
        action = decision.get("action", "generate_sql")
        tool_name = decision.get("tool_name")
        tool_args = decision.get("tool_args") or {}

        if action == "need_tool" and tool_name:
            return {
                "next_action": "need_tool",
                "selected_tool": tool_name,
                "tool_args": tool_args,
            }
        elif action == "clarify":
            return {"next_action": "clarify"}
        else:
            return {"next_action": "generate_sql"}
    except Exception as exc:
        logger.warning(f"ReAct reasoning fallback: {exc}")
        return {"next_action": "generate_sql"}


# ---------------------------------------------------------------------------
# Node F & G: Select & Invoke Tool (MCP Module)
# ---------------------------------------------------------------------------
def execute_tool_node(state: AgentState) -> Dict[str, Any]:
    """Execute selected MCP database tool with authenticated user & connection."""
    tool_name = state.get("selected_tool")
    tool_args = state.get("tool_args") or {}
    user_id = str(state.get("user_id", "default_user"))
    connection_id = str(state.get("connection_id", "1"))

    observation = None
    try:
        if tool_name == "list_tables":
            observation = list_tables(user_id=user_id, connection_id=connection_id)
        elif tool_name == "get_table_schema":
            t_name = tool_args.get("table_name") or tool_args.get("table", "")
            observation = get_table_schema(user_id=user_id, connection_id=connection_id, table_name=t_name)
        elif tool_name == "get_foreign_keys":
            t_name = tool_args.get("table_name") or tool_args.get("table", "")
            observation = get_foreign_keys(user_id=user_id, connection_id=connection_id, table_name=t_name)
        elif tool_name == "get_table_sample":
            t_name = tool_args.get("table_name") or tool_args.get("table", "")
            lim = int(tool_args.get("limit", 5))
            observation = get_table_sample(user_id=user_id, connection_id=connection_id, table_name=t_name, limit=lim)
        elif tool_name == "get_distinct_values":
            t_name = tool_args.get("table_name") or tool_args.get("table", "")
            c_name = tool_args.get("column_name") or tool_args.get("column", "")
            lim = int(tool_args.get("limit", 10))
            observation = get_distinct_values(user_id=user_id, connection_id=connection_id, table_name=t_name, column_name=c_name, limit=lim)
        elif tool_name == "get_table_stats":
            t_name = tool_args.get("table_name") or tool_args.get("table", "")
            observation = get_table_stats(user_id=user_id, connection_id=connection_id, table_name=t_name)
        else:
            observation = {"error": f"Unknown tool: {tool_name}"}
    except Exception as exc:
        observation = {"error": f"Tool execution failed: {str(exc)}"}

    return {"tool_observation": observation}


# ---------------------------------------------------------------------------
# Node H & I: Observe Tool Output & Update Agent State
# ---------------------------------------------------------------------------
def observe_and_update(state: AgentState) -> Dict[str, Any]:
    """Capture tool observation and update state for the next ReAct iteration."""
    step = state.get("react_step_count", 0) + 1
    tool_name = state.get("selected_tool", "unknown_tool")
    observation = state.get("tool_observation")

    messages = list(state.get("messages", []))
    obs_summary = json.dumps(observation, default=str)[:600]
    messages.append({
        "role": "tool",
        "name": tool_name,
        "content": obs_summary,
    })

    # Append observation into schema_context
    schema_context = state.get("schema_context", "")
    updated_context = f"{schema_context}\n\n[MCP Observation - {tool_name}]: {obs_summary}"

    return {
        "react_step_count": step,
        "messages": messages,
        "schema_context": updated_context,
        "selected_tool": None,
        "tool_args": None,
        "tool_observation": None,
    }


# ---------------------------------------------------------------------------
# Node K: Request User Clarification
# ---------------------------------------------------------------------------
def request_user_clarification(state: AgentState) -> Dict[str, Any]:
    """Generate helpful clarification response when user question is ambiguous."""
    msg = state.get("clarification_message") or "Could you clarify which specific database tables or fields you would like to inspect?"
    return {
        "status": "clarification",
        "natural_language_answer": msg,
        "final_response": {
            "answer": msg,
            "status": "clarification",
            "sql": None,
            "columns": [],
            "rows": [],
            "visualization": None,
        },
    }


# ---------------------------------------------------------------------------
# Node J: Generate SQL Query
# ---------------------------------------------------------------------------
def generate_sql_query(state: AgentState) -> Dict[str, Any]:
    """Generate syntactically correct read-only SQL query in the target dialect."""
    question = state.get("question", "")
    dialect = state.get("dialect", "postgresql")
    schema_context = state.get("schema_context", "")
    error_context = state.get("error_context")

    system_prompt = SQL_GENERATION_SYSTEM_PROMPT.format(dialect=dialect)
    user_prompt = f"Question: {question}\n\nSchema Context:\n{schema_context}"

    if error_context:
        system_prompt = SELF_CORRECTION_SYSTEM_PROMPT.format(
            previous_sql=state.get("sql_query", ""),
            error_stage=state.get("validation_error") or "execution_error",
            error_message=error_context,
            schema_context=schema_context,
            dialect=dialect,
        )
        user_prompt = f"Please generate the corrected SQL query to answer: {question}"

    try:
        llm = _get_llm("openai/gpt-oss-120b")
        resp = llm.invoke([
            {"role": "system", "content": system_prompt},
            {"role": "user", "content": user_prompt},
        ])
        raw_content = _content_to_str(resp.content)
        parsed = _safe_json_parse(raw_content)
        raw_sql = parsed.get("sql") or ""

        # Fallback regex extraction if json parsing was partial
        if not raw_sql:
            match = re.search(r"SELECT\s+.*?(?:;|\n\n|$)", raw_content, re.IGNORECASE | re.DOTALL)
            if match:
                raw_sql = match.group(0).strip()

        clean_sql = raw_sql.strip().rstrip(";")
        return {"sql_query": clean_sql}
    except Exception as exc:
        logger.error(f"SQL generation failed: {exc}")
        return {"sql_query": f"SELECT 1 /* Error generating SQL: {str(exc)} */"}


# ---------------------------------------------------------------------------
# Node L: SQL Validation & Security Checks (Guardrails)
# ---------------------------------------------------------------------------
def validate_sql_security(state: AgentState) -> Dict[str, Any]:
    """Analyze SQL using SQLGlot AST parsing: verify strictly read-only SELECT and safe limit."""
    sql = str(state.get("sql_query") or "").strip()
    dialect = str(state.get("dialect") or "postgres")

    guard = SQLGuard(default_dialect=dialect)
    res = guard.validate(sql, dialect=dialect)

    if res.allowed:
        # Enforce safe upper limit
        try:
            limited_sql = guard.enforce_limit(sql, max_limit=100, dialect=dialect)
            return {
                "sql_query": limited_sql,
                "sql_validation": res.to_dict(),
                "validation_passed": True,
                "validation_error": None,
            }
        except Exception:
            return {
                "sql_validation": res.to_dict(),
                "validation_passed": True,
                "validation_error": None,
            }
    else:
        return {
            "sql_validation": res.to_dict(),
            "validation_passed": False,
            "validation_error": res.message,
        }


# ---------------------------------------------------------------------------
# Node N: Capture Validation Errors
# ---------------------------------------------------------------------------
def capture_validation_errors(state: AgentState) -> Dict[str, Any]:
    """Capture SQLGlot AST validation failure details."""
    err = state.get("validation_error") or "SQL validation security check failed."
    return {"error_context": f"AST Validation Error: {err}"}


# ---------------------------------------------------------------------------
# Node P: Self-Correction with Error Context
# ---------------------------------------------------------------------------
def self_correction(state: AgentState) -> Dict[str, Any]:
    """Increment retry budget and prepare state for self-correcting query generation."""
    retry = state.get("retry_count", 0) + 1
    return {"retry_count": retry}


# ---------------------------------------------------------------------------
# Node Q: Execute Read-Only SQL (MCP Module)
# ---------------------------------------------------------------------------
def execute_readonly_sql(state: AgentState) -> Dict[str, Any]:
    """Execute verified SELECT query against the connected database via MCP query tool."""
    sql = str(state.get("sql_query") or "").strip()
    user_id = str(state.get("user_id", "default_user"))
    connection_id = state.get("connection_id")

    if not connection_id:
        return {
            "execution_passed": False,
            "database_error": "No database connection is currently active. Please connect to a database.",
            "execution_result": None,
        }

    res = execute_readonly_query(
        user_id=user_id,
        connection_id=str(connection_id),
        sql=sql,
        max_rows=100,
        timeout_seconds=15.0,
    )

    if res.get("success"):
        return {
            "execution_passed": True,
            "execution_result": res,
            "database_error": None,
        }
    else:
        return {
            "execution_passed": False,
            "database_error": res.get("error", "Database execution error"),
            "execution_result": None,
        }


# ---------------------------------------------------------------------------
# Node S: Capture Database Error
# ---------------------------------------------------------------------------
def capture_database_error(state: AgentState) -> Dict[str, Any]:
    """Capture raw database execution error for self-correction."""
    err = state.get("database_error") or "Unknown database execution error"
    return {"error_context": f"Database Execution Error: {err}"}


# ---------------------------------------------------------------------------
# Node T: Analyze Query Results
# ---------------------------------------------------------------------------
def analyze_query_results(state: AgentState) -> Dict[str, Any]:
    """Analyze query rows and calculate summary statistics."""
    res = state.get("execution_result") or {}
    rows = res.get("rows", [])
    cols = res.get("columns", [])
    row_count = res.get("row_count", len(rows))
    analysis = f"Returned {row_count} rows across {len(cols)} columns: {', '.join(cols)}."
    return {"results_analysis": analysis}


# ---------------------------------------------------------------------------
# Node V: Generate Natural Language Answer
# ---------------------------------------------------------------------------
def generate_natural_language_answer(state: AgentState) -> Dict[str, Any]:
    """Synthesize clear, professional natural language answer answering the user's question."""
    question = state.get("question", "")
    sql = state.get("sql_query", "")
    res = state.get("execution_result") or {}
    rows = res.get("rows", [])
    cols = res.get("columns", [])
    row_count = res.get("row_count", len(rows))

    sample_rows = rows[:20] if rows else []

    system_prompt = RESULT_ANALYSIS_SYSTEM_PROMPT.format(
        question=question,
        sql=sql,
        row_count=row_count,
        columns=", ".join(cols),
        sample_rows=json.dumps(sample_rows, default=str),
    )

    try:
        llm = _get_llm("openai/gpt-oss-120b")
        resp = llm.invoke([
            {"role": "system", "content": system_prompt},
            {"role": "user", "content": "Please synthesize the natural language answer."},
        ])
        answer = _content_to_str(resp.content).strip()
    except Exception as exc:
        logger.warning(f"Result synthesis fallback: {exc}")
        if row_count == 0:
            answer = "No matching records were found in the database."
        else:
            answer = f"The query executed successfully and returned {row_count} rows."

    return {"natural_language_answer": answer}


# ---------------------------------------------------------------------------
# Node W: Generate Visualization Configuration
# ---------------------------------------------------------------------------
def generate_visualization_config(state: AgentState) -> Dict[str, Any]:
    """Determine best visualization type (bar, line, pie, metric, table) and configuration."""
    question = state.get("question", "")
    res = state.get("execution_result") or {}
    rows = res.get("rows", [])
    cols = res.get("columns", [])
    row_count = res.get("row_count", len(rows))

    # Fast heuristics
    viz_config = None
    if row_count == 1 and len(cols) == 1:
        val = rows[0][0] if rows and rows[0] else ""
        viz_config = {
            "type": "metric",
            "title": cols[0].replace("_", " ").title(),
            "description": f"Computed {cols[0]}",
            "metricLabel": cols[0],
            "metricValue": str(val),
        }
    elif row_count > 0 and len(cols) >= 2:
        system_prompt = VISUALIZATION_SYSTEM_PROMPT.format(
            question=question,
            columns=", ".join(cols),
            row_count=row_count,
            sample_rows=json.dumps(rows[:10], default=str),
        )
        try:
            llm = _get_llm("openai/gpt-oss-20b")
            resp = llm.invoke([
                {"role": "system", "content": system_prompt},
                {"role": "user", "content": "Generate the visualization configuration JSON."},
            ])
            raw_content = _content_to_str(resp.content)
            parsed = _safe_json_parse(raw_content)
            if parsed and "type" in parsed:
                viz_config = parsed
        except Exception:
            pass

    if not viz_config:
        viz_config = {
            "type": "table",
            "title": "Query Results",
            "description": f"{row_count} rows returned",
        }

    return {"visualization_config": viz_config}


# ---------------------------------------------------------------------------
# Node FAIL: Return Error Response
# ---------------------------------------------------------------------------
def return_error_response(state: AgentState) -> Dict[str, Any]:
    """Construct safe, informative error response when all self-correction retries are exhausted."""
    err = state.get("database_error") or state.get("validation_error") or "Query could not be executed."
    msg = f"Unable to complete query after multiple attempts. Reason: {err}"
    return {
        "status": "error",
        "error_response": msg,
        "natural_language_answer": msg,
        "final_response": {
            "answer": msg,
            "status": "error",
            "sql": state.get("sql_query"),
            "columns": [],
            "rows": [],
            "visualization": None,
            "error": err,
        },
    }


# ---------------------------------------------------------------------------
# Node G5: Output Validation & Safety Sanitization (Guardrail Layer)
# ---------------------------------------------------------------------------
def sanitize_final_response(state: AgentState) -> Dict[str, Any]:
    """Sanitize the final answer, SQL, rows, and metadata through OutputGuard (G5)."""
    res = state.get("execution_result") or {}
    answer = state.get("natural_language_answer") or ""
    sql = state.get("sql_query")
    cols = res.get("columns", [])
    rows = res.get("rows", [])
    viz = state.get("visualization_config")
    status = state.get("status", "success")

    raw_response = {
        "success": status != "error",
        "status": status,
        "answer": answer,
        "textResult": answer,
        "sql": sql,
        "columns": cols,
        "rows": rows,
        "row_count": len(rows),
        "visualization": viz,
        "schema_context": state.get("schema_context"),
        "retrieved_documents": state.get("retrieved_documents", []),
    }

    # Pass through OutputGuard to redact any accidentally leaked passwords, JWTs, or SSNs
    output_guard = OutputGuard()
    guard_res = output_guard.sanitize(raw_response)
    sanitized = guard_res.content if hasattr(guard_res, "content") else raw_response
    return {"final_response": sanitized}
