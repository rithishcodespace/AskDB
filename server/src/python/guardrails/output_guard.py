"""AskDB Output Guardrail.

Protects data returned from the LLM, RAG pipeline, and database executions:
- Redacts/masks sensitive PII (Credit cards preserving last 4 digits, Social Security Numbers)
- Redacts secrets (API keys, JWTs, Bearer tokens, private keys, database connection credentials)
- Supports structured outputs (dictionaries, lists, nested objects, result sets) with sensitive field redaction
- Provides specialized error-message sanitization to prevent leaking stack traces, filesystem paths, and internal IPs

Defense-in-depth notice:
Output sanitization provides automated post-processing protection against accidental secret leakage.
It does not guarantee mathematical absence of all semantic data leakage.
"""

import re
from typing import Any, Dict, List, Optional, Set, Tuple

from .input_guard import is_valid_luhn


class OutputGuardResult:
    """Result of output guardrail validation and sanitization.

    Note:
        `is_safe=True` indicates that the output sanitization pipeline completed
        successfully and all detected sensitive patterns were masked. It does not
        guarantee mathematical certainty or prevent all forms of semantic data leakage.
    """

    def __init__(
        self,
        content: Any,
        is_safe: bool = True,
        has_redactions: bool = False,
        redactions_count: int = 0,
        redacted_types: Optional[List[str]] = None,
    ):
        self.content = content
        self.is_safe = is_safe
        self.has_redactions = has_redactions
        self.redactions_count = redactions_count
        self.redacted_types = redacted_types or []

    def to_dict(self) -> Dict[str, Any]:
        return {
            "content": self.content,
            "is_safe": self.is_safe,
            "has_redactions": self.has_redactions,
            "redactions_count": self.redactions_count,
            "redacted_types": self.redacted_types,
        }

    def __getitem__(self, item: str) -> Any:
        return getattr(self, item)

    def __repr__(self) -> str:
        return (
            f"OutputGuardResult(is_safe={self.is_safe}, "
            f"has_redactions={self.has_redactions}, "
            f"redactions_count={self.redactions_count}, "
            f"redacted_types={self.redacted_types})"
        )


class OutputGuard:
    """Sanitizes outgoing text and structured responses to prevent PII and credential leakage."""

    # 1. Private keys (PEM format)
    PRIVATE_KEY_PATTERN = re.compile(
        r"-----BEGIN\s+(?:[A-Z0-9_-]+\s+)*PRIVATE\s+KEY-----[\s\S]*?-----END\s+(?:[A-Z0-9_-]+\s+)*PRIVATE\s+KEY-----"
    )

    # 2. Database connection URLs (PostgreSQL, MySQL, SQLite, SQLAlchemy-style)
    # Supports URL-encoded credentials (e.g., %21, %40) and preserves host/database.
    DB_DSN_PATTERN = re.compile(
        r"(?P<prefix>(?:postgresql(?:\+[a-zA-Z0-9_-]+)?|postgres(?:\+[a-zA-Z0-9_-]+)?|mysql(?:\+[a-zA-Z0-9_-]+)?|sqlite|mssql(?:\+[a-zA-Z0-9_-]+)?|oracle(?:\+[a-zA-Z0-9_-]+)?):\/\/)"
        r"(?:(?P<user>[^:\s\/@]+)(?::(?P<pass>[^@\s]+))?@)"
        r"(?P<rest>[^\s?#]+(?:\/[^\s]*)?)",
        re.IGNORECASE,
    )

    # 3. JWTs (Three base64url segments separated by dots)
    JWT_PATTERN = re.compile(r"\beyJ[A-Za-z0-9\-_]{10,}\.[A-Za-z0-9\-_]{10,}\.[A-Za-z0-9\-_]+\b")

    # 4. Bearer tokens (skips if already masked as [REDACTED...])
    BEARER_PATTERN = re.compile(r"\b(Bearer\s+)(?!\[REDACTED)[A-Za-z0-9\-_.]{12,}\b", re.IGNORECASE)

    # 5. API keys (OpenAI sk-..., Anthropic sk-ant-..., Groq gsk_..., GitHub ghp_..., AWS AKIA...)
    API_KEY_PATTERN = re.compile(
        r"\b(?:sk-[a-zA-Z0-9_-]{20,}|sk-ant-[a-zA-Z0-9_-]{20,}|gsk_[a-zA-Z0-9_-]{20,}|(?:ghp|gho|ghu|ghs|ghr)_[a-zA-Z0-9]{36}|(?:AKIA|ABIA|ACCA|ASIA)[0-9A-Z]{16})\b"
    )

    # 6. Social Security Numbers (SSN: XXX-XX-XXXX)
    SSN_PATTERN = re.compile(r"\b\d{3}-\d{2}-\d{4}\b")

    # 7. Credit Card candidates (13-19 digits with optional separators)
    CC_CANDIDATE_PATTERN = re.compile(r"\b(?:\d[ -]*?){13,19}\b")

    # 8. Error-specific patterns (internal paths and private IP ranges)
    ERROR_IP_PATTERN = re.compile(
        r"\b(?:127\.\d{1,3}\.\d{1,3}\.\d{1,3}|10\.\d{1,3}\.\d{1,3}\.\d{1,3}|172\.(?:1[6-9]|2\d|3[0-1])\.\d{1,3}\.\d{1,3}|192\.168\.\d{1,3}\.\d{1,3})\b"
    )
    ERROR_PATH_PATTERN = re.compile(
        r"(?:[a-zA-Z]:\\[^\s:\"\'\)]+|/(?:[a-zA-Z0-9_.-]+/)+[a-zA-Z0-9_.-]+)"
    )

    # Sensitive field names for dictionary / structured object keys (exact match after normalization)
    SENSITIVE_FIELD_NAMES: Set[str] = {
        "password",
        "passwd",
        "password_hash",
        "password_hash_sha256",
        "api_key",
        "apikey",
        "secret",
        "secret_key",
        "access_token",
        "accesstoken",
        "refresh_token",
        "refreshtoken",
        "private_key",
        "privatekey",
        "authorization",
        "credentials",
        "client_secret",
        "auth_token",
    }

    def sanitize_text(self, text: str) -> Tuple[str, int, List[str]]:
        """Sanitize plain text, redacting credentials and PII.

        Returns:
            Tuple of (sanitized_text, total_redactions_count, list_of_redacted_types).
        """
        if not text:
            return text, 0, []

        result = text
        redacted_types: List[str] = []
        redactions_count = 0

        def _record_redaction(r_type: str, count: int):
            nonlocal redactions_count
            if count > 0:
                redactions_count += count
                if r_type not in redacted_types:
                    redacted_types.append(r_type)

        # 1. Private keys
        result, count = self.PRIVATE_KEY_PATTERN.subn("[REDACTED_PRIVATE_KEY]", result)
        _record_redaction("private_key", count)

        # 2. Database connection URLs (preserves host/db, masks credentials)
        def _replace_dsn(m: re.Match) -> str:
            user = m.group("user")
            pwd = m.group("pass")
            if pwd in ("[REDACTED_PASSWORD]", "[REDACTED]") or user == "[REDACTED_USER]":
                return m.group(0)  # already sanitized
            prefix = m.group("prefix")
            rest = m.group("rest")
            u_repl = "[REDACTED_USER]" if user else ""
            p_repl = ":[REDACTED_PASSWORD]" if pwd else ""
            return f"{prefix}{u_repl}{p_repl}@{rest}"

        dsn_matches = [
            m
            for m in self.DB_DSN_PATTERN.finditer(result)
            if m.group("pass") not in ("[REDACTED_PASSWORD]", "[REDACTED]")
            and m.group("user") != "[REDACTED_USER]"
        ]
        if dsn_matches:
            result = self.DB_DSN_PATTERN.sub(_replace_dsn, result)
            _record_redaction("database_dsn", len(dsn_matches))

        # 3. JWTs
        result, count = self.JWT_PATTERN.subn("[REDACTED_JWT]", result)
        _record_redaction("token", count)

        # 4. Bearer tokens
        result, count = self.BEARER_PATTERN.subn(r"\1[REDACTED_TOKEN]", result)
        _record_redaction("token", count)

        # 5. API keys
        result, count = self.API_KEY_PATTERN.subn("[REDACTED_API_KEY]", result)
        _record_redaction("api_key", count)

        # 6. SSNs
        result, count = self.SSN_PATTERN.subn("[REDACTED_SSN]", result)
        _record_redaction("ssn", count)

        # 7. Credit Cards with Luhn validation (preserving last 4 digits)
        cc_matches = list(self.CC_CANDIDATE_PATTERN.finditer(result))
        valid_cc_replacements = []
        for m in cc_matches:
            cand = m.group(0)
            clean_digits = re.sub(r"\D", "", cand)
            if 13 <= len(clean_digits) <= 19 and is_valid_luhn(clean_digits):
                masked = f"****-****-****-{clean_digits[-4:]}"
                valid_cc_replacements.append((m.start(), m.end(), masked))

        if valid_cc_replacements:
            # Replace backwards to preserve index offsets
            for start, end, masked in reversed(valid_cc_replacements):
                result = result[:start] + masked + result[end:]
            _record_redaction("credit_card", len(valid_cc_replacements))

        return result, redactions_count, redacted_types

    def sanitize_structured(self, data: Any) -> Tuple[Any, int, List[str]]:
        """Recursively sanitize structured data (dicts, lists, and nested objects)."""
        redactions_count = 0
        redacted_types: List[str] = []

        def _add_types(types: List[str]):
            for t in types:
                if t not in redacted_types:
                    redacted_types.append(t)

        def _traverse(node: Any) -> Any:
            nonlocal redactions_count
            if node is None or isinstance(node, (int, float, bool)):
                return node

            if isinstance(node, str):
                cleaned, count, types = self.sanitize_text(node)
                redactions_count += count
                _add_types(types)
                return cleaned

            if isinstance(node, dict):
                clean_dict = {}
                for k, v in node.items():
                    key_str = str(k).lower().replace("-", "_").strip()
                    if key_str in self.SENSITIVE_FIELD_NAMES:
                        # Redact sensitive field value
                        if v in ("[REDACTED]", "[REDACTED_PASSWORD]", "[REDACTED_API_KEY]"):
                            clean_dict[k] = v
                        else:
                            clean_dict[k] = "[REDACTED]"
                            redactions_count += 1
                            if "sensitive_field" not in redacted_types:
                                redacted_types.append("sensitive_field")
                    else:
                        clean_dict[k] = _traverse(v)
                return clean_dict

            if isinstance(node, list):
                return [_traverse(item) for item in node]

            if isinstance(node, tuple):
                return tuple(_traverse(item) for item in node)

            return node

        sanitized_data = _traverse(data)
        return sanitized_data, redactions_count, redacted_types

    def sanitize(self, content: Any) -> OutputGuardResult:
        """Sanitize output content (text, dictionary, list, or primitive)."""
        if content is None:
            return OutputGuardResult(content=None, is_safe=True)

        if isinstance(content, str):
            cleaned, count, types = self.sanitize_text(content)
            return OutputGuardResult(
                content=cleaned,
                is_safe=True,
                has_redactions=count > 0,
                redactions_count=count,
                redacted_types=types,
            )

        if isinstance(content, (dict, list, tuple)):
            cleaned, count, types = self.sanitize_structured(content)
            return OutputGuardResult(
                content=cleaned,
                is_safe=True,
                has_redactions=count > 0,
                redactions_count=count,
                redacted_types=types,
            )

        return OutputGuardResult(content=content, is_safe=True)

    def sanitize_error(self, error: Any) -> str:
        """Sanitize database and system error messages.

        Strips stack traces, filesystem paths, internal IP addresses, and database credentials
        before errors are presented to users.
        """
        if error is None:
            return ""

        err_str = str(error).strip()
        if not err_str:
            return ""

        # 1. If stack trace is present, isolate the core exception message to prevent leaking internal code structure
        if "Traceback (most recent call last):" in err_str:
            lines = [line.strip() for line in err_str.splitlines() if line.strip()]
            final_line = lines[-1] if lines else "Internal error occurred"
            err_str = f"Database operation failed: {final_line}"

        # 2. Sanitize credentials, DSNs, and tokens using standard text sanitizer
        err_str, _, _ = self.sanitize_text(err_str)

        # 3. Mask filesystem paths (Windows and Unix paths)
        err_str = self.ERROR_PATH_PATTERN.sub("[PATH]", err_str)

        # 4. Mask internal IP addresses
        err_str = self.ERROR_IP_PATTERN.sub("[INTERNAL_IP]", err_str)

        return err_str


# Singleton instance for high-throughput reuse without repeated object instantiations
_DEFAULT_OUTPUT_GUARD = OutputGuard()


def sanitize_output(content: Any) -> Any:
    """Convenience helper to sanitize output text or structured data."""
    return _DEFAULT_OUTPUT_GUARD.sanitize(content).content


def validate_output(content: Any) -> Dict[str, Any]:
    """Validate and sanitize output content, returning structured dictionary."""
    return _DEFAULT_OUTPUT_GUARD.sanitize(content).to_dict()


def sanitize_error_message(error: Any) -> str:
    """Sanitize database error messages and stack traces to prevent topology leakage."""
    return _DEFAULT_OUTPUT_GUARD.sanitize_error(error)
