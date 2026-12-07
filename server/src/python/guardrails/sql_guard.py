"""AskDB SQL Guardrail.

Provides comprehensive SQL AST analysis and safety validation using SQLGlot:
- Syntax parsing and dialect validation (PostgreSQL, MySQL, SQLite, etc.)
- Multi-statement injection prevention (strictly single statement)
- Strict read-only enforcement (disallows DDL, DML mutations, administrative commands)
- Dangerous function and system call blocking (xp_cmdshell, load_file, into outfile, etc.)
- AST inspection: table extraction, column extraction, and LIMIT verification/enforcement
"""

import os
import re
from typing import Any, Dict, List, Optional, Set, Tuple
import sqlglot
from sqlglot import exp
from sqlglot.errors import ParseError, TokenError

# Configurable query complexity limits
MAX_SQL_JOINS = int(os.getenv("MAX_SQL_JOINS", "6"))
MAX_SQL_SUBQUERIES = int(os.getenv("MAX_SQL_SUBQUERIES", "4"))
MAX_SQL_AST_NODES = int(os.getenv("MAX_SQL_AST_NODES", "180"))

# Mutation AST classes strictly prohibited in read-only analysis
FORBIDDEN_MUTATION_NODES = (
    exp.Insert,
    exp.Update,
    exp.Delete,
    exp.Drop,
    exp.Alter,
    exp.Create,
    exp.TruncateTable,
    exp.Command,
    exp.Undrop,
    exp.Merge,
    exp.Replace,
)

# Dangerous database functions and system procedures
DANGEROUS_FUNCTIONS: Set[str] = {
    "xp_cmdshell",
    "sys_eval",
    "sys_exec",
    "load_file",
    "pg_read_file",
    "pg_write_file",
    "pg_read_binary_file",
    "benchmark",
    "pg_sleep",
    "sleep",
}


class SQLValidationResult:
    """Structured result of SQL validation."""

    def __init__(
        self,
        is_valid: bool,
        allowed: bool,
        statement_type: Optional[str] = None,
        dialect: Optional[str] = None,
        tables: Optional[List[str]] = None,
        columns: Optional[List[str]] = None,
        has_limit: bool = False,
        limit_value: Optional[int] = None,
        reason: Optional[str] = None,
        message: Optional[str] = None,
        error: Optional[str] = None,
    ):
        self.is_valid = is_valid
        self.allowed = allowed
        self.statement_type = statement_type
        self.dialect = dialect
        self.tables = tables or []
        self.columns = columns or []
        self.has_limit = has_limit
        self.limit_value = limit_value
        self.reason = reason
        self.message = message or ("Valid read-only SQL query." if allowed else (error or "SQL query blocked."))
        self.error = error

    def to_dict(self) -> Dict[str, Any]:
        return {
            "success": self.allowed,
            "valid": self.is_valid,
            "allowed": self.allowed,
            "is_readonly": self.allowed,
            "statement_type": self.statement_type,
            "dialect": self.dialect,
            "tables": self.tables,
            "columns": self.columns,
            "has_limit": self.has_limit,
            "limit_value": self.limit_value,
            "reason": self.reason,
            "message": self.message,
            "error": self.error,
        }

    def __getitem__(self, item: str) -> Any:
        return getattr(self, item)

    def __repr__(self) -> str:
        return f"SQLValidationResult(valid={self.is_valid}, allowed={self.allowed}, type={self.statement_type})"


class SQLGuard:
    """SQLGlot-powered SQL security and validation guardrail."""

    def __init__(self, default_dialect: Optional[str] = None):
        self.default_dialect = default_dialect

    def validate(self, sql: str, dialect: Optional[str] = None) -> SQLValidationResult:
        """Parse and validate SQL query using SQLGlot AST analysis.

        Args:
            sql: SQL statement to validate.
            dialect: Optional target dialect (postgresql, mysql, sqlite, etc.).

        Returns:
            SQLValidationResult containing validation status, extracted AST metadata, or errors.
        """
        target_dialect = dialect or self.default_dialect
        if target_dialect:
            d_lower = str(target_dialect).strip().lower()
            if d_lower in ("postgresql", "pgsql"):
                target_dialect = "postgres"

        # 1. Empty query check
        if not sql or not sql.strip():
            return SQLValidationResult(
                is_valid=False,
                allowed=False,
                dialect=target_dialect,
                reason="empty_query",
                message="SQL query cannot be empty.",
                error="Query is empty.",
            )

        clean_sql = sql.strip().rstrip(";")

        # 2. Syntax parsing via SQLGlot
        try:
            parsed = sqlglot.parse(clean_sql, read=target_dialect)
        except (ParseError, TokenError) as pe:
            return SQLValidationResult(
                is_valid=False,
                allowed=False,
                dialect=target_dialect,
                reason="syntax_error",
                message=f"SQL syntax error: {str(pe)}",
                error=str(pe),
            )
        except Exception as exc:
            return SQLValidationResult(
                is_valid=False,
                allowed=False,
                dialect=target_dialect,
                reason="parse_error",
                message=f"Failed to parse SQL: {str(exc)}",
                error=str(exc),
            )

        # 3. Single statement validation (Prevent stacked query injection)
        if not parsed or len(parsed) == 0:
            return SQLValidationResult(
                is_valid=False,
                allowed=False,
                dialect=target_dialect,
                reason="empty_query",
                message="SQL query yielded no statements.",
                error="Query contains no statements.",
            )

        if len(parsed) > 1:
            return SQLValidationResult(
                is_valid=False,
                allowed=False,
                dialect=target_dialect,
                reason="multiple_statements",
                message="Multiple SQL statements detected. Only single queries are permitted.",
                error="Query must be exactly one single statement.",
            )

        stmt = parsed[0]
        if stmt is None:
            return SQLValidationResult(
                is_valid=False,
                allowed=False,
                dialect=target_dialect,
                reason="invalid_statement",
                message="Parsed statement is empty.",
                error="Invalid statement.",
            )

        statement_type = type(stmt).__name__

        # 4. AST Traversal: Check for mutation statements anywhere in the tree (including CTEs and subqueries)
        for node in stmt.walk():
            if isinstance(node, FORBIDDEN_MUTATION_NODES):
                mutation_name = type(node).__name__.upper()
                return SQLValidationResult(
                    is_valid=True,
                    allowed=False,
                    statement_type=statement_type,
                    dialect=target_dialect,
                    reason="mutation_prohibited",
                    message=f"Mutation statement '{mutation_name}' is strictly prohibited in read-only mode.",
                    error=f"Prohibited mutation node: {mutation_name}",
                )

        # 5. Root node type verification (Only SELECT, UNION, or SELECTABLE)
        if not isinstance(stmt, (exp.Select, exp.Union, exp.Selectable)):
            return SQLValidationResult(
                is_valid=True,
                allowed=False,
                statement_type=statement_type,
                dialect=target_dialect,
                reason="non_select_statement",
                message=f"Only SELECT queries are permitted. Received '{statement_type}'.",
                error=f"Non-SELECT statement type: {statement_type}",
            )

        # 6. Check for dangerous functions and system calls
        for func in stmt.find_all(exp.Func, exp.Anonymous):
            func_name = str(func.name).lower() if func.name else ""
            if func_name in DANGEROUS_FUNCTIONS:
                return SQLValidationResult(
                    is_valid=True,
                    allowed=False,
                    statement_type=statement_type,
                    dialect=target_dialect,
                    reason="dangerous_function",
                    message=f"Dangerous SQL function '{func_name}' is forbidden.",
                    error=f"Forbidden function: {func_name}",
                )

        # Check for file export patterns (INTO OUTFILE / DUMPFILE)
        sql_upper = clean_sql.upper()
        if "INTO OUTFILE" in sql_upper or "INTO DUMPFILE" in sql_upper:
            return SQLValidationResult(
                is_valid=True,
                allowed=False,
                statement_type=statement_type,
                dialect=target_dialect,
                reason="file_write_prohibited",
                message="File export operations (INTO OUTFILE/DUMPFILE) are prohibited.",
                error="File export detected.",
            )

        # 6b. Query complexity checks (JOINs, CROSS JOIN, subqueries, AST size)
        joins = list(stmt.find_all(exp.Join))
        for join in joins:
            join_kind = str(join.kind or "").upper()
            if join_kind == "CROSS":
                return SQLValidationResult(
                    is_valid=True,
                    allowed=False,
                    statement_type=statement_type,
                    dialect=target_dialect,
                    reason="cross_join_prohibited",
                    message="CROSS JOIN queries are prohibited to prevent expensive Cartesian products.",
                    error="CROSS JOIN is not allowed.",
                )

        if len(joins) > MAX_SQL_JOINS:
            return SQLValidationResult(
                is_valid=True,
                allowed=False,
                statement_type=statement_type,
                dialect=target_dialect,
                reason="query_too_complex",
                message=f"Query exceeds maximum allowed JOINs ({len(joins)} > {MAX_SQL_JOINS}).",
                error=f"Too many JOINs: {len(joins)} (max {MAX_SQL_JOINS}).",
            )

        subqueries = list(stmt.find_all(exp.Subquery))
        if len(subqueries) > MAX_SQL_SUBQUERIES:
            return SQLValidationResult(
                is_valid=True,
                allowed=False,
                statement_type=statement_type,
                dialect=target_dialect,
                reason="query_too_complex",
                message=f"Query exceeds maximum allowed subqueries ({len(subqueries)} > {MAX_SQL_SUBQUERIES}).",
                error=f"Too many subqueries: {len(subqueries)} (max {MAX_SQL_SUBQUERIES}).",
            )

        ast_node_count = sum(1 for _ in stmt.walk())
        if ast_node_count > MAX_SQL_AST_NODES:
            return SQLValidationResult(
                is_valid=True,
                allowed=False,
                statement_type=statement_type,
                dialect=target_dialect,
                reason="query_too_complex",
                message=f"Query AST complexity ({ast_node_count} nodes) exceeds maximum limit ({MAX_SQL_AST_NODES}).",
                error=f"Query too complex: {ast_node_count} AST nodes (max {MAX_SQL_AST_NODES}).",
            )

        # 7. Extract metadata: tables, columns, and LIMIT
        tables = []
        for t in stmt.find_all(exp.Table):
            if t.name and t.name not in tables:
                tables.append(t.name)

        columns = []
        for c in stmt.find_all(exp.Column):
            if c.name and c.name not in columns:
                columns.append(c.name)

        limit_node = stmt.find(exp.Limit)
        fetch_node = stmt.find(exp.Fetch)
        has_limit = limit_node is not None or fetch_node is not None
        limit_value: Optional[int] = None
        if limit_node and limit_node.expression:
            try:
                limit_val_str = str(limit_node.expression)
                limit_value = int(limit_val_str)
            except Exception:
                pass

        return SQLValidationResult(
            is_valid=True,
            allowed=True,
            statement_type=statement_type,
            dialect=target_dialect,
            tables=tables,
            columns=columns,
            has_limit=has_limit,
            limit_value=limit_value,
            message="Valid read-only SQL query.",
            error=None,
        )

    def enforce_limit(
        self,
        sql: str,
        max_limit: int = 100,
        dialect: Optional[str] = None,
    ) -> str:
        """Ensure the query has a LIMIT clause, capping it to max_limit using SQLGlot.

        Args:
            sql: Valid SELECT query.
            max_limit: Upper limit on returned rows.
            dialect: Optional dialect for generation.

        Returns:
            Transpiled SQL string with appropriate LIMIT attached.
        """
        target_dialect = dialect or self.default_dialect
        if target_dialect:
            d_lower = str(target_dialect).strip().lower()
            if d_lower in ("postgresql", "pgsql"):
                target_dialect = "postgres"

        validation = self.validate(sql, target_dialect)
        if not validation.allowed:
            raise ValueError(f"Cannot enforce limit on invalid SQL: {validation.message}")

        parsed = sqlglot.parse_one(sql.strip().rstrip(";"), read=target_dialect)
        if not parsed:
            raise ValueError("Cannot enforce limit on empty or unparseable SQL.")

        limit_node = parsed.find(exp.Limit)
        if limit_node and limit_node.expression:
            try:
                existing_limit = int(str(limit_node.expression))
                if existing_limit > max_limit:
                    limit_node.set("expression", exp.Literal.number(max_limit))
            except Exception:
                limit_node.set("expression", exp.Literal.number(max_limit))
        elif isinstance(parsed, exp.Query):
            parsed = parsed.limit(max_limit)
        else:
            parsed.set("limit", exp.Limit(expression=exp.Literal.number(max_limit)))

        return parsed.sql(dialect=dialect or self.default_dialect)


def validate_sql(sql: str, dialect: Optional[str] = None) -> Dict[str, Any]:
    """Convenience function to validate SQL syntax and read-only safety with SQLGlot."""
    guard = SQLGuard(default_dialect=dialect)
    return guard.validate(sql, dialect=dialect).to_dict()

