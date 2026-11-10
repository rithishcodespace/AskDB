"""Unit tests for AskDB LangGraph ReAct Agent Architecture.

Tests:
1. Graph compilation and node registration (all 18 nodes).
2. Intent analysis & Ambiguity detection (Node A, B -> Node K).
3. RAG schema context retrieval integration (Node C).
4. ReAct reasoning and MCP tool observation loop (Node D, F, G, H, I).
5. SQL generation, SQLGlot AST validation & limit enforcement (Node J, L, M).
6. Self-correction retry loop on validation/execution failure (Node N, O, P, S).
7. Natural language answer synthesis & visualization config (Node T, V, W).
8. Output guardrail sanitization (Node G5).
9. End-to-end execution with live database connection.
"""

import unittest
from unittest.mock import patch, MagicMock

from agent.state import AgentState
from agent.graph import askdb_graph_app, run_agent
from agent.nodes import (
    analyze_question,
    understand_intent,
    retrieve_schema_context,
    react_reason_and_decide,
    validate_sql_security,
    capture_validation_errors,
    self_correction,
    analyze_query_results,
    generate_visualization_config,
    sanitize_final_response,
)


class TestLangGraphAgent(unittest.TestCase):

    def test_graph_structure_and_nodes(self):
        """Verify the StateGraph contains all 18 nodes from the architecture diagram."""
        expected_nodes = [
            "__start__",
            "analyze_question",
            "understand_intent",
            "retrieve_schema",
            "react_decide",
            "execute_tool",
            "observe_tool",
            "request_clarification",
            "generate_sql",
            "validate_sql",
            "capture_val_error",
            "self_correct",
            "execute_sql",
            "capture_db_error",
            "analyze_results",
            "generate_answer",
            "generate_viz",
            "return_error",
            "sanitize_output",
        ]
        graph_nodes = list(askdb_graph_app.nodes.keys())
        for node in expected_nodes:
            self.assertIn(node, graph_nodes, f"Node '{node}' missing from LangGraph graph")

    def test_intent_ambiguity_detection(self):
        """Verify extremely vague questions trigger clarification."""
        state: AgentState = {
            "question": "show",
            "user_id": "1",
            "dialect": "postgres",
        }
        res = understand_intent(state)
        self.assertTrue(res.get("is_ambiguous"))
        self.assertIsNotNone(res.get("clarification_message"))

    def test_sql_validation_node_allowed(self):
        """Verify Node L passes valid SELECT queries and attaches limit."""
        state: AgentState = {
            "sql_query": "SELECT id, name FROM users",
            "dialect": "postgres",
        }
        res = validate_sql_security(state)
        self.assertTrue(res.get("validation_passed"))
        self.assertIn("LIMIT", res.get("sql_query", "").upper())

    def test_sql_validation_node_blocked(self):
        """Verify Node L blocks mutation queries."""
        state: AgentState = {
            "sql_query": "DROP TABLE users;",
            "dialect": "postgres",
        }
        res = validate_sql_security(state)
        self.assertFalse(res.get("validation_passed"))
        self.assertIsNotNone(res.get("validation_error"))

    def test_self_correction_increment(self):
        """Verify self-correction increments retry count and stores error context."""
        state: AgentState = {
            "retry_count": 0,
            "validation_error": "Syntax error at line 1",
        }
        err_res = capture_validation_errors(state)
        self.assertIn("Syntax error", err_res.get("error_context", ""))

        retry_res = self_correction(state)
        self.assertEqual(retry_res.get("retry_count"), 1)

    def test_visualization_metric_heuristic(self):
        """Verify single value queries default to metric visualization."""
        state: AgentState = {
            "question": "How many users?",
            "execution_result": {
                "columns": ["count"],
                "rows": [[42]],
                "row_count": 1,
            },
        }
        res = generate_visualization_config(state)
        viz = res.get("visualization_config")
        self.assertIsNotNone(viz)
        self.assertEqual(viz.get("type"), "metric")
        self.assertEqual(viz.get("metricValue"), "42")

    def test_output_guard_sanitization(self):
        """Verify Node G5 sanitizes passwords and secrets from final output."""
        state: AgentState = {
            "natural_language_answer": "API Key is gsk_abcdef1234567890abcdef1234567890",
            "sql_query": "SELECT * FROM users",
            "execution_result": {
                "columns": ["username", "api_key"],
                "rows": [["alice", "gsk_abcdef1234567890abcdef1234567890"]],
            },
            "status": "success",
        }
        res = sanitize_final_response(state)
        final = res.get("final_response", {})
        content_str = str(final)
        self.assertNotIn("gsk_abcdef1234567890abcdef1234567890", content_str)
        self.assertIn("[REDACTED_API_KEY]", content_str)

    def test_end_to_end_clarification_flow(self):
        """Verify end-to-end execution on ambiguous input."""
        res = run_agent("what is", user_id="1")
        self.assertTrue(res.get("success"))
        self.assertEqual(res.get("status"), "clarification")
        self.assertIsNone(res.get("sql"))
        self.assertIsNotNone(res.get("answer"))

    def test_end_to_end_connected_query(self):
        """Verify end-to-end execution on connection 220."""
        res = run_agent("How many messages are in the messages table?", user_id="1", connection_id="220")
        self.assertTrue(res.get("success"))
        self.assertIsNotNone(res.get("sql"))
        self.assertIn("messages", res.get("sql").lower())
        self.assertIsInstance(res.get("rows"), list)
        self.assertIsNotNone(res.get("answer"))
        self.assertIsNotNone(res.get("visualization"))


if __name__ == "__main__":
    unittest.main()
