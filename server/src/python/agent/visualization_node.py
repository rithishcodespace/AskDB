"""Visualization Planner Node for AskDB LangGraph Agent.

Determines the optimal Apache ECharts specification based on user question,
executed SQL query, actual query results, and column data types.

Operates strictly as a read-only post-processor on query results:
- Never executes SQL or modifies database records.
- Does not generate executable JavaScript, HTML, or raw code.
- Produces a validated, structured JSON chart specification.
- Falls back deterministically if data is unsuitable or LLM is unavailable.
"""

from __future__ import annotations

import json
import logging
import re
from typing import Any, Dict, List, Optional, Set

from agent.prompts import VISUALIZATION_SYSTEM_PROMPT
from agent.state import AgentState

logger = logging.getLogger("askdb.visualization_node")

ALLOWED_CHART_TYPES: Set[str] = {"line", "bar", "pie", "scatter", "area"}

DATE_NAME_PATTERNS = re.compile(
    r"(?:date|month|year|day|time|created_at|updated_at|period|quarter|week|hour|timestamp)",
    re.IGNORECASE,
)
NUMERIC_CLEAN_RE = re.compile(r"^[$\u20ac\u00a3\u00a5]?\s*[-+]?[0-9,]*\.?[0-9]+%?$")


def _content_to_str(content: Any) -> str:
    """Normalize LangChain / ChatGroq response content into a clean string."""
    if isinstance(content, str):
        return content
    if isinstance(content, list):
        parts: List[str] = []
        for item in content:
            if isinstance(item, str):
                parts.append(item)
            elif isinstance(item, dict) and "text" in item:
                parts.append(str(item["text"]))
            else:
                parts.append(str(item))
        return " ".join(parts)
    return str(content or "")


def _safe_json_parse(text: Any) -> Optional[Dict[str, Any]]:
    """Robustly parse JSON object from markdown fences or text."""
    clean = _content_to_str(text).strip()
    match = re.search(r"```(?:json)?\s*([\s\S]*?)\s*```", clean)
    if match:
        clean = match.group(1).strip()
    try:
        data = json.loads(clean)
        return data if isinstance(data, dict) else None
    except Exception:
        # Fallback regex search for JSON object
        obj_match = re.search(r"\{[\s\S]*\}", clean)
        if obj_match:
            try:
                data = json.loads(obj_match.group(0))
                return data if isinstance(data, dict) else None
            except Exception:
                return None
        return None


def is_numeric_value(val: Any) -> bool:
    """Check if an individual cell value is or can be safely coerced to a float."""
    if val is None or val == "":
        return False
    if isinstance(val, (int, float)) and not isinstance(val, bool):
        return True
    s = str(val).strip()
    if NUMERIC_CLEAN_RE.match(s):
        try:
            cleaned = s.replace("$", "").replace("\u20ac", "").replace("\u00a3", "").replace(",", "").replace("%", "").strip()
            float(cleaned)
            return True
        except ValueError:
            return False
    return False


def is_date_value(val: Any) -> bool:
    """Check if an individual cell value looks like an ISO date or timestamp."""
    if val is None:
        return False
    s = str(val).strip()
    # YYYY-MM-DD or YYYY-MM or YYYY
    if re.match(r"^\d{4}(?:-\d{1,2}(?:-\d{1,2})?)?$", s):
        return True
    # ISO timestamps YYYY-MM-DDTHH:MM:SS
    if re.match(r"^\d{4}-\d{2}-\d{2}[ T]\d{2}:\d{2}", s):
        return True
    # Month names (Jan, February, etc.)
    month_names = {
        "january", "february", "march", "april", "may", "june",
        "july", "august", "september", "october", "november", "december",
        "jan", "feb", "mar", "apr", "may", "jun", "jul", "aug", "sep", "oct", "nov", "dec",
    }
    if s.lower() in month_names:
        return True
    return False


def classify_columns(columns: List[str], rows: List[List[Any]]) -> Dict[str, str]:
    """Classify each column into 'numeric', 'temporal', or 'categorical'."""
    classification: Dict[str, str] = {}
    sample_size = min(len(rows), 50)
    samples = rows[:sample_size] if rows else []

    for col_idx, col_name in enumerate(columns):
        col_name_lower = str(col_name).lower()
        values = [row[col_idx] for row in samples if col_idx < len(row) and row[col_idx] is not None]

        if not values:
            if DATE_NAME_PATTERNS.search(col_name_lower):
                classification[col_name] = "temporal"
            else:
                classification[col_name] = "categorical"
            continue

        num_count = sum(1 for v in values if is_numeric_value(v))
        date_count = sum(1 for v in values if is_date_value(v))
        total_valid = len(values)

        # If column name clearly indicates date/time and values look like dates or numbers
        if DATE_NAME_PATTERNS.search(col_name_lower) and (date_count / total_valid >= 0.5 or not num_count):
            classification[col_name] = "temporal"
        elif num_count / total_valid >= 0.7:
            # Check if it's an ID column (e.g. user_id, order_id) which should be categorical
            if col_name_lower.endswith("_id") or col_name_lower == "id":
                classification[col_name] = "categorical"
            elif DATE_NAME_PATTERNS.search(col_name_lower) and ("year" in col_name_lower or "month" in col_name_lower):
                classification[col_name] = "temporal"
            else:
                classification[col_name] = "numeric"
        elif date_count / total_valid >= 0.5:
            classification[col_name] = "temporal"
        else:
            classification[col_name] = "categorical"

    return classification


def determine_heuristic_spec(
    question: str,
    sql: str,
    columns: List[str],
    rows: List[List[Any]],
    col_types: Dict[str, str],
) -> Dict[str, Any]:
    """Deterministic rule-based generator for Apache ECharts specification."""
    row_count = len(rows)
    q_lower = (question or "").lower()

    # Edge cases where visualization is not suitable
    if row_count == 0:
        return {
            "enabled": False,
            "reason": "empty_result",
            "chart_type": None,
            "title": "No Data",
            "description": "The query returned no rows.",
            "x_axis": None,
            "y_axis": [],
            "legend": False,
        }

    if len(columns) <= 1 and row_count <= 1:
        val = rows[0][0] if rows and rows[0] else ""
        col_name = columns[0] if columns else "Metric"
        return {
            "enabled": False,
            "type": "metric",
            "metricLabel": col_name,
            "metricValue": str(val),
            "reason": "scalar_metric",
            "chart_type": None,
            "title": col_name.replace("_", " ").title(),
            "description": f"Computed {col_name}",
            "x_axis": None,
            "y_axis": [],
            "legend": False,
        }

    numeric_cols = [c for c in columns if col_types.get(c) == "numeric"]
    temporal_cols = [c for c in columns if col_types.get(c) == "temporal"]
    categorical_cols = [c for c in columns if col_types.get(c) == "categorical"]

    if not numeric_cols:
        return {
            "enabled": False,
            "reason": "no_numeric_columns",
            "chart_type": None,
            "title": "Tabular Data",
            "description": "Result contains no numerical columns for charting.",
            "x_axis": None,
            "y_axis": [],
            "legend": False,
        }

    # Too many unaggregated rows
    if row_count > 1000 and not temporal_cols:
        return {
            "enabled": False,
            "reason": "too_many_unaggregated_rows",
            "chart_type": None,
            "title": "Raw Data",
            "description": f"Query returned {row_count} detailed rows without aggregation.",
            "x_axis": None,
            "y_axis": [],
            "legend": False,
        }

    # 1. Determine Chart Type
    chart_type = "bar"
    x_axis = None
    y_axis: List[str] = []

    # Check for explicit user request in natural language query
    wants_line = any(w in q_lower for w in ["line chart", "line graph", "over time", "trend", "monthly", "daily", "annual"])
    wants_pie = any(w in q_lower for w in ["pie chart", "pie", "share", "proportion", "breakdown of", "distribution"])
    wants_scatter = any(w in q_lower for w in ["scatter", "correlation", "relationship", " vs ", " versus "])
    wants_area = any(w in q_lower for w in ["area chart", "area graph", "cumulative", "volume"])
    wants_bar = any(w in q_lower for w in ["bar chart", "bar graph", "compare", "comparison", "highest", "top ", "bottom "])

    # Scatter Chart
    if (wants_scatter or "scatter" in q_lower) and len(numeric_cols) >= 2:
        chart_type = "scatter"
        x_axis = numeric_cols[0]
        y_axis = [numeric_cols[1]]
    # Area Chart
    elif (wants_area or ("area" in q_lower and "chart" in q_lower)) and (temporal_cols or categorical_cols):
        chart_type = "area"
        x_axis = temporal_cols[0] if temporal_cols else categorical_cols[0]
        y_axis = numeric_cols
    # Line Chart
    elif (wants_line or temporal_cols) and not wants_bar and not wants_pie:
        chart_type = "line"
        x_axis = temporal_cols[0] if temporal_cols else (categorical_cols[0] if categorical_cols else columns[0])
        y_axis = numeric_cols
    # Pie Chart (only suitable for 2 to 10 rows and 1 numeric column)
    elif wants_pie and (categorical_cols or temporal_cols) and 2 <= row_count <= 12 and len(numeric_cols) >= 1:
        chart_type = "pie"
        x_axis = categorical_cols[0] if categorical_cols else temporal_cols[0]
        y_axis = [numeric_cols[0]]
    # Default to Bar Chart
    else:
        chart_type = "bar"
        if categorical_cols:
            x_axis = categorical_cols[0]
        elif temporal_cols:
            x_axis = temporal_cols[0]
        else:
            x_axis = columns[0]
        y_axis = numeric_cols

    # Prevent using same column for x_axis and y_axis
    if x_axis in y_axis and chart_type != "scatter":
        y_axis = [c for c in y_axis if c != x_axis]
        if not y_axis and len(numeric_cols) > 0:
            y_axis = [numeric_cols[0]]

    # Generate friendly title and description
    title = ""
    if len(y_axis) == 1:
        metric_name = y_axis[0].replace("_", " ").title()
        axis_name = (x_axis or "Category").replace("_", " ").title()
        title = f"{metric_name} by {axis_name}"
    elif len(y_axis) > 1:
        axis_name = (x_axis or "Category").replace("_", " ").title()
        title = f"Metrics Comparison across {axis_name}"
    else:
        title = "Query Result Visualization"

    description = f"{chart_type.title()} chart displaying {row_count} records"

    return {
        "enabled": True,
        "chart_type": chart_type,
        "title": title,
        "description": description,
        "x_axis": x_axis,
        "y_axis": y_axis,
        "legend": len(y_axis) > 1 or chart_type == "pie",
    }


def validate_spec(
    spec: Any,
    columns: List[str],
    col_types: Dict[str, str],
    row_count: int,
) -> Optional[Dict[str, Any]]:
    """Validate a candidate specification against available columns and data types."""
    if not isinstance(spec, dict):
        return None

    if not spec.get("enabled", True):
        return {
            "enabled": False,
            "reason": str(spec.get("reason", "disabled_by_planner")),
            "chart_type": None,
            "title": str(spec.get("title", "Visualization Disabled")),
            "description": str(spec.get("description", "Visualization was not suitable for this query.")),
            "x_axis": None,
            "y_axis": [],
            "legend": False,
        }

    chart_type = str(spec.get("chart_type") or spec.get("type") or "").strip().lower()
    if chart_type not in ALLOWED_CHART_TYPES:
        return None

    x_axis = spec.get("x_axis") or spec.get("xKey")
    if not x_axis or str(x_axis) not in columns:
        return None
    x_axis = str(x_axis)

    raw_y = spec.get("y_axis") or spec.get("yKeys") or []
    if isinstance(raw_y, str):
        raw_y = [raw_y]
    if not isinstance(raw_y, list) or not raw_y:
        return None

    validated_y: List[str] = []
    for y_col in raw_y:
        s_col = str(y_col)
        if s_col in columns and s_col not in validated_y:
            validated_y.append(s_col)

    if not validated_y:
        return None

    # Scatter chart must have numeric X
    if chart_type == "scatter" and col_types.get(x_axis) != "numeric":
        return None

    # Pie chart should use first numeric column
    if chart_type == "pie":
        validated_y = [validated_y[0]]

    title = str(spec.get("title") or "Query Visualization").strip()[:100]
    description = str(spec.get("description") or f"{chart_type.title()} visualization").strip()[:200]
    legend = bool(spec.get("legend", len(validated_y) > 1 or chart_type == "pie"))

    return {
        "enabled": True,
        "chart_type": chart_type,
        "title": title,
        "description": description,
        "x_axis": x_axis,
        "y_axis": validated_y,
        "legend": legend,
    }


def generate_visualization_node(state: AgentState) -> Dict[str, Any]:
    """LangGraph node: Determines, refines, and validates chart specification for Apache ECharts."""
    question = state.get("question", "")
    sql = state.get("sql_query") or ""
    res = state.get("execution_result") or {}
    rows: List[List[Any]] = res.get("rows") or []
    cols: List[str] = res.get("columns") or []
    row_count = res.get("row_count", len(rows))

    # Fast column classification
    col_types = classify_columns(cols, rows)

    # Compute deterministic baseline spec
    heuristic_spec = determine_heuristic_spec(question, sql, cols, rows, col_types)

    # If data is completely unsuitable, return disabled spec immediately without LLM invocation
    if not heuristic_spec.get("enabled", False):
        return {"visualization_config": heuristic_spec}

    # Attempt LLM refinement for rich title, contextual description, and optimal chart type
    final_spec = heuristic_spec
    try:
        from pydantic import SecretStr
        from langchain_groq import ChatGroq
        import os

        groq_api_key = os.getenv("GROQ_API_KEY", "")
        if groq_api_key:
            system_prompt = VISUALIZATION_SYSTEM_PROMPT.format(
                columns=", ".join(cols),
                column_types=json.dumps(col_types),
                row_count=row_count,
                question=question,
                sql=sql,
                sample_rows=json.dumps(rows[:10], default=str),
            )
            llm = ChatGroq(
                model="openai/gpt-oss-20b",
                temperature=0.0,
                api_key=SecretStr(groq_api_key),
            )
            resp = llm.invoke([
                {"role": "system", "content": system_prompt},
                {"role": "user", "content": "Please output the structured chart specification JSON."},
            ])
            parsed = _safe_json_parse(resp.content)
            if parsed:
                validated = validate_spec(parsed, cols, col_types, row_count)
                if validated:
                    final_spec = validated
    except Exception as exc:
        logger.warning(f"Visualization LLM refinement notice: {exc}. Using deterministic baseline.")
        final_spec = heuristic_spec

    return {"visualization_config": final_spec}
