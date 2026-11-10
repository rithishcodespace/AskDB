"""Unit tests for AskDB Apache ECharts Visualization Planner Node."""

import unittest
from agent.visualization_node import (
    ALLOWED_CHART_TYPES,
    classify_columns,
    determine_heuristic_spec,
    generate_visualization_node,
    is_numeric_value,
    is_date_value,
    validate_spec,
)
from agent.state import AgentState


class TestVisualizationNode(unittest.TestCase):
    """Test suite for visualization planning, column classification, and specification generation."""

    def test_numeric_value_detection(self):
        """Verify numeric cell value detection across formats."""
        self.assertTrue(is_numeric_value(42))
        self.assertTrue(is_numeric_value(3.14159))
        self.assertTrue(is_numeric_value("128000"))
        self.assertTrue(is_numeric_value("$128,450.50"))
        self.assertTrue(is_numeric_value("€94,200"))
        self.assertTrue(is_numeric_value("15.5%"))
        self.assertTrue(is_numeric_value("-450.25"))

        self.assertFalse(is_numeric_value(None))
        self.assertFalse(is_numeric_value(""))
        self.assertFalse(is_numeric_value("Engineering"))
        self.assertFalse(is_numeric_value("2024-05-12"))

    def test_date_value_detection(self):
        """Verify temporal cell value detection."""
        self.assertTrue(is_date_value("2024-05-12"))
        self.assertTrue(is_date_value("2024-05"))
        self.assertTrue(is_date_value("2024-05-12T14:30:00Z"))
        self.assertTrue(is_date_value("January"))
        self.assertTrue(is_date_value("sep"))

        self.assertFalse(is_date_value(None))
        self.assertFalse(is_date_value("Engineering"))
        self.assertFalse(is_date_value("128450"))

    def test_column_classification(self):
        """Verify classification of columns into categorical, temporal, and numeric."""
        cols = ["month", "department", "salary", "headcount", "created_at"]
        rows = [
            ["2024-01", "Engineering", 125000, 42, "2024-01-01 10:00:00"],
            ["2024-02", "Sales", 95000, 28, "2024-02-01 10:00:00"],
            ["2024-03", "Product", 115000, 18, "2024-03-01 10:00:00"],
        ]
        types = classify_columns(cols, rows)
        self.assertEqual(types["month"], "temporal")
        self.assertEqual(types["department"], "categorical")
        self.assertEqual(types["salary"], "numeric")
        self.assertEqual(types["headcount"], "numeric")
        self.assertEqual(types["created_at"], "temporal")

    def test_line_chart_for_temporal_data(self):
        """Temporal data with numeric metric produces a line chart."""
        cols = ["month", "revenue"]
        rows = [
            ["2024-01", 10000],
            ["2024-02", 15000],
            ["2024-03", 22000],
            ["2024-04", 18000],
        ]
        col_types = classify_columns(cols, rows)
        spec = determine_heuristic_spec(
            question="Show monthly revenue as a line chart.",
            sql="SELECT month, revenue FROM monthly_stats",
            columns=cols,
            rows=rows,
            col_types=col_types,
        )
        self.assertTrue(spec["enabled"])
        self.assertEqual(spec["chart_type"], "line")
        self.assertEqual(spec["x_axis"], "month")
        self.assertEqual(spec["y_axis"], ["revenue"])

    def test_bar_chart_for_categorical_comparison(self):
        """Categorical comparisons produce a bar chart."""
        cols = ["category", "sales"]
        rows = [
            ["Electronics", 45000],
            ["Clothing", 28000],
            ["Home Goods", 19500],
            ["Groceries", 34000],
        ]
        col_types = classify_columns(cols, rows)
        spec = determine_heuristic_spec(
            question="Compare sales across different categories.",
            sql="SELECT category, sales FROM sales_by_category",
            columns=cols,
            rows=rows,
            col_types=col_types,
        )
        self.assertTrue(spec["enabled"])
        self.assertEqual(spec["chart_type"], "bar")
        self.assertEqual(spec["x_axis"], "category")
        self.assertEqual(spec["y_axis"], ["sales"])

    def test_pie_chart_for_distribution(self):
        """Distribution requests with small category count produce a pie chart."""
        cols = ["country", "customers"]
        rows = [
            ["United States", 500],
            ["Germany", 220],
            ["Canada", 150],
            ["United Kingdom", 110],
        ]
        col_types = classify_columns(cols, rows)
        spec = determine_heuristic_spec(
            question="Show the distribution of customers by country as a pie chart.",
            sql="SELECT country, COUNT(*) as customers FROM customers GROUP BY country",
            columns=cols,
            rows=rows,
            col_types=col_types,
        )
        self.assertTrue(spec["enabled"])
        self.assertEqual(spec["chart_type"], "pie")
        self.assertEqual(spec["x_axis"], "country")
        self.assertEqual(spec["y_axis"], ["customers"])
        self.assertTrue(spec["legend"])

    def test_scatter_chart_for_correlation(self):
        """Relationship between two numerical metrics produces a scatter chart."""
        cols = ["price", "sales"]
        rows = [
            [19.99, 1200],
            [49.99, 650],
            [99.99, 280],
            [149.99, 110],
        ]
        col_types = classify_columns(cols, rows)
        spec = determine_heuristic_spec(
            question="Visualize the relationship between product price and sales as a scatter plot.",
            sql="SELECT price, sales FROM products",
            columns=cols,
            rows=rows,
            col_types=col_types,
        )
        self.assertTrue(spec["enabled"])
        self.assertEqual(spec["chart_type"], "scatter")
        self.assertEqual(spec["x_axis"], "price")
        self.assertEqual(spec["y_axis"], ["sales"])

    def test_multi_series_bar_chart(self):
        """Multiple numeric metrics produce a multi-series chart with legend."""
        cols = ["department", "headcount", "avg_salary"]
        rows = [
            ["Engineering", 52, 128000],
            ["Sales", 38, 95000],
            ["Marketing", 19, 92000],
        ]
        col_types = classify_columns(cols, rows)
        spec = determine_heuristic_spec(
            question="Compare headcount and salary across departments.",
            sql="SELECT department, headcount, avg_salary FROM departments",
            columns=cols,
            rows=rows,
            col_types=col_types,
        )
        self.assertTrue(spec["enabled"])
        self.assertEqual(spec["chart_type"], "bar")
        self.assertEqual(spec["x_axis"], "department")
        self.assertEqual(spec["y_axis"], ["headcount", "avg_salary"])
        self.assertTrue(spec["legend"])

    def test_empty_results_disabled(self):
        """Empty query result disables visualization gracefully."""
        spec = determine_heuristic_spec(
            question="Show sales",
            sql="SELECT * FROM sales WHERE 1=0",
            columns=["id", "amount"],
            rows=[],
            col_types={"id": "numeric", "amount": "numeric"},
        )
        self.assertFalse(spec["enabled"])
        self.assertEqual(spec["reason"], "empty_result")

    def test_single_scalar_disabled(self):
        """Single scalar value disables visualization."""
        spec = determine_heuristic_spec(
            question="What is total revenue?",
            sql="SELECT SUM(amount) AS total FROM sales",
            columns=["total"],
            rows=[[450000]],
            col_types={"total": "numeric"},
        )
        self.assertFalse(spec["enabled"])
        self.assertEqual(spec["reason"], "scalar_metric")

    def test_no_numeric_columns_disabled(self):
        """Tables with purely categorical columns are disabled for charting."""
        cols = ["first_name", "last_name", "email"]
        rows = [
            ["Alice", "Smith", "alice@example.com"],
            ["Bob", "Jones", "bob@example.com"],
        ]
        col_types = classify_columns(cols, rows)
        spec = determine_heuristic_spec(
            question="Show user names",
            sql="SELECT first_name, last_name, email FROM users",
            columns=cols,
            rows=rows,
            col_types=col_types,
        )
        self.assertFalse(spec["enabled"])
        self.assertEqual(spec["reason"], "no_numeric_columns")

    def test_spec_validation_rejects_hallucinated_columns(self):
        """Candidate specification referencing non-existent columns is rejected."""
        valid_cols = ["month", "revenue"]
        col_types = {"month": "temporal", "revenue": "numeric"}
        bad_spec = {
            "enabled": True,
            "chart_type": "line",
            "title": "Revenue",
            "x_axis": "quarter",  # does not exist
            "y_axis": ["revenue"],
        }
        res = validate_spec(bad_spec, valid_cols, col_types, row_count=4)
        self.assertIsNone(res)

    def test_spec_validation_rejects_invalid_chart_type(self):
        """Unsupported chart types are rejected."""
        valid_cols = ["month", "revenue"]
        col_types = {"month": "temporal", "revenue": "numeric"}
        bad_spec = {
            "enabled": True,
            "chart_type": "radar",  # not in ALLOWED_CHART_TYPES
            "title": "Revenue",
            "x_axis": "month",
            "y_axis": ["revenue"],
        }
        res = validate_spec(bad_spec, valid_cols, col_types, row_count=4)
        self.assertIsNone(res)

    def test_generate_visualization_node_execution(self):
        """LangGraph node execution returns visualization_config in state."""
        state: AgentState = {
            "question": "Show monthly revenue trend",
            "sql_query": "SELECT month, revenue FROM monthly_stats",
            "execution_result": {
                "columns": ["month", "revenue"],
                "rows": [
                    ["2024-01", 10000],
                    ["2024-02", 15000],
                    ["2024-03", 22000],
                ],
                "row_count": 3,
            },
        }
        output = generate_visualization_node(state)
        self.assertIn("visualization_config", output)
        viz = output["visualization_config"]
        self.assertTrue(viz["enabled"])
        self.assertIn(viz["chart_type"], ALLOWED_CHART_TYPES)
        self.assertEqual(viz["x_axis"], "month")
        self.assertEqual(viz["y_axis"], ["revenue"])


if __name__ == "__main__":
    unittest.main()

