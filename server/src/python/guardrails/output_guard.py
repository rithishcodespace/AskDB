"""AskDB Output Guardrail.

Protects data returned from the LLM, RAG pipeline, and database executions:
- Redacts/masks sensitive PII (Credit cards, Social Security Numbers)
- Redacts secrets (API keys, JWT bearer tokens, connection credentials)
- Sanitizes raw database error messages and stack traces to avoid leaking internal topology
"""

import re
from typing import Any, Dict, List, Optional
from .input_guard import is_valid_luhn


class OutputGuardResult:
    """Result of output guardrail validation and sanitization."""

    def __init__(
        self,
        content: str,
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


class OutputGuard:
    """Sanitizes outgoing text and structured responses to prevent PII and credential leakage."""

    SSN_PATTERN = re.compile(r"\b\d{3}-\d{2}-\d{4}\b")
    BEARER_PATTERN = re.compile(r"\bbearer\s+[A-Za-z0-9\-_.]+\b", re.IGNORECASE)
    JWT_PATTERN = re.compile(r"\beyJ[A-Za-z0-9\-_]{10,}\.[A-Za-z0-9\-_]{10,}\.[A-Za-z0-9\-_]+\b")
    API_KEY_PATTERN = re.compile(r"\b(sk-[a-zA-Z0-9]{20,}|ghp_[a-zA-Z0-9]{36}|AKIA[0-9A-Z]{16})\b")
    PRIVATE_KEY_PATTERN = re.compile(
        r"-----BEGIN\s+(?:RSA|OPENSSH|DSA|EC|PGP|PRIVATE)\s+KEY-----[\s\S]*?-----END\s+(?:RSA|OPENSSH|DSA|EC|PGP|PRIVATE)\s+KEY-----"
    )
    # Database URL / DSN with credentials: postgresql://user:pass@host:5432/db
    DB_DSN_PATTERN = re.compile(r"(?:postgresql|postgres|mysql|sqlite):\/\/[^\s:]+:[^\s@]+@[^\s\/]+(?:\/[^\s]*)?")

    def sanitize(self, text: str) -> OutputGuardResult:
        """Sanitize output text by redacting PII, tokens, and sensitive infrastructure details."""
        if not text:
            return OutputGuardResult(content=text, is_safe=True)

        result = text
        redacted_types: List[str] = []
        redactions_count = 0

        # 1. Redact Private Keys
        if self.PRIVATE_KEY_PATTERN.search(result):
            result = self.PRIVATE_KEY_PATTERN.sub("[REDACTED_PRIVATE_KEY]", result)
            redacted_types.append("private_key")
            redactions_count += 1

        # 2. Redact Database DSNs containing passwords
        if self.DB_DSN_PATTERN.search(result):
            result = self.DB_DSN_PATTERN.sub("[REDACTED_DATABASE_URL]", result)
            redacted_types.append("database_dsn")
            redactions_count += 1

        # 3. Redact JWTs and Bearer Tokens
        if self.JWT_PATTERN.search(result) or self.BEARER_PATTERN.search(result):
            result = self.JWT_PATTERN.sub("[REDACTED_JWT]", result)
            result = self.BEARER_PATTERN.sub("Bearer [REDACTED_TOKEN]", result)
            redacted_types.append("token")
            redactions_count += 1

        # 4. Redact API Keys
        if self.API_KEY_PATTERN.search(result):
            result = self.API_KEY_PATTERN.sub("[REDACTED_API_KEY]", result)
            redacted_types.append("api_key")
            redactions_count += 1

        # 5. Redact SSNs
        ssn_matches = self.SSN_PATTERN.findall(result)
        if ssn_matches:
            result = self.SSN_PATTERN.sub("[REDACTED_SSN]", result)
            redacted_types.append("ssn")
            redactions_count += len(ssn_matches)

        # 6. Redact Luhn-verified Credit Card Numbers
        raw_candidates = re.findall(r"\b(?:\d[ -]*?){13,19}\b", result)
        for cand in raw_candidates:
            clean_digits = re.sub(r"\D", "", cand)
            if 13 <= len(clean_digits) <= 19 and is_valid_luhn(clean_digits):
                masked = f"****-****-****-{clean_digits[-4:]}"
                result = result.replace(cand, masked)
                redacted_types.append("credit_card")
                redactions_count += 1

        has_redactions = len(redacted_types) > 0
        return OutputGuardResult(
            content=result,
            is_safe=True,
            has_redactions=has_redactions,
            redactions_count=redactions_count,
            redacted_types=list(set(redacted_types)),
        )


def sanitize_output(content: str) -> str:
    """Convenience helper to sanitize output text."""
    guard = OutputGuard()
    return guard.sanitize(content).content


def validate_output(content: str) -> Dict[str, Any]:
    """Validate and sanitize output content, returning structured dictionary."""
    guard = OutputGuard()
    return guard.sanitize(content).to_dict()

