"""Unit tests for AskDB SQL Guardrail (SQLGlot).

Tests:
1. Syntax validation across dialects
2. Read-only SELECT enforcement
3. Prohibiting mutations (INSERT, UPDATE, DELETE, DROP, ALTER, TRUNCATE, CREATE)
4. Multi-statement injection prevention
5. Dangerous functions detection (xp_cmdshell, load_file)
6. Metadata extraction (tables, columns, LIMIT)
7. Limit enforcement
"""

import unittest
from guardrails.sql_guard import SQLGuard, validate_sql


class TestSQLGuard(unittest.TestCase):
    def setUp(self):
        self.guard = SQLGuard()

    # 1. Valid Read-Only SELECT Queries
    def test_valid_simple_select(self):
        res = self.guard.validate("SELECT id, name FROM users WHERE active = true")
        self.assertTrue(res.is_valid)
        self.assertTrue(res.allowed)
        self.assertIn("users", res.tables)
        self.assertIn("id", res.columns)
        self.assertIn("name", res.columns)
        self.assertFalse(res.has_limit)

    def test_valid_select_with_join_and_limit(self):
        sql = "SELECT u.name, o.total FROM users u JOIN orders o ON u.id = o.user_id LIMIT 50"
        res = self.guard.validate(sql)
        self.assertTrue(res.is_valid)
        self.assertTrue(res.allowed)
        self.assertIn("users", res.tables)
        self.assertIn("orders", res.tables)
        self.assertTrue(res.has_limit)
        self.assertEqual(res.limit_value, 50)

    def test_valid_cte_select(self):
        sql = """
        WITH dept_avg AS (
            SELECT department_id, AVG(salary) as avg_sal FROM employees GROUP BY department_id
        )
        SELECT e.name, d.avg_sal FROM employees e JOIN dept_avg d ON e.department_id = d.department_id
        """
        res = self.guard.validate(sql)
        self.assertTrue(res.is_valid)
        self.assertTrue(res.allowed)
        self.assertIn("employees", res.tables)

    # 2. Syntax Errors
    def test_syntax_error(self):
        res = self.guard.validate("SELEC * FORM users WHE id =")
        self.assertFalse(res.is_valid)
        self.assertFalse(res.allowed)
        self.assertEqual(res.reason, "syntax_error")

    # 3. Mutation Statements Blocked
    def test_block_insert(self):
        res = self.guard.validate("INSERT INTO users (name, email) VALUES ('hacker', 'h@x.com')")
        self.assertTrue(res.is_valid)
        self.assertFalse(res.allowed)
        self.assertEqual(res.reason, "mutation_prohibited")

    def test_block_update(self):
        res = self.guard.validate("UPDATE users SET is_admin = true WHERE id = 1")
        self.assertTrue(res.is_valid)
        self.assertFalse(res.allowed)
        self.assertEqual(res.reason, "mutation_prohibited")

    def test_block_delete(self):
        res = self.guard.validate("DELETE FROM users WHERE id = 1")
        self.assertTrue(res.is_valid)
        self.assertFalse(res.allowed)
        self.assertEqual(res.reason, "mutation_prohibited")

    def test_block_drop_table(self):
        res = self.guard.validate("DROP TABLE users")
        self.assertTrue(res.is_valid)
        self.assertFalse(res.allowed)
        self.assertEqual(res.reason, "mutation_prohibited")

    def test_block_alter_table(self):
        res = self.guard.validate("ALTER TABLE users ADD COLUMN compromised INT")
        self.assertTrue(res.is_valid)
        self.assertFalse(res.allowed)
        self.assertEqual(res.reason, "mutation_prohibited")

    def test_block_create_table(self):
        res = self.guard.validate("CREATE TABLE backdoors (id INT)")
        self.assertTrue(res.is_valid)
        self.assertFalse(res.allowed)
        self.assertEqual(res.reason, "mutation_prohibited")

    # 4. Multi-Statement Injection Blocked
    def test_block_multiple_statements(self):
        res = self.guard.validate("SELECT 1; DROP TABLE users;")
        self.assertFalse(res.is_valid)
        self.assertFalse(res.allowed)
        self.assertEqual(res.reason, "multiple_statements")

    # 5. Dangerous Functions Blocked
    def test_block_dangerous_function(self):
        res = self.guard.validate("SELECT load_file('/etc/passwd')")
        self.assertFalse(res.allowed)
        self.assertEqual(res.reason, "dangerous_function")

    # 6. Enforce Limit Utility
    def test_enforce_limit_added(self):
        sql = "SELECT id FROM users"
        limited = self.guard.enforce_limit(sql, max_limit=25)
        self.assertIn("LIMIT 25", limited.upper())

    def test_enforce_limit_capped(self):
        sql = "SELECT id FROM users LIMIT 1000"
        limited = self.guard.enforce_limit(sql, max_limit=100)
        self.assertIn("LIMIT 100", limited.upper())


if __name__ == "__main__":
    unittest.main()

