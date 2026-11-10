"""AskDB Input Guardrail.

Production-grade multi-stage input validation pipeline for AskDB:
1. Input Validation: Enforces type safety, length bounds, control character/null-byte rejection, and repetition flood checks.
2. Prompt Injection Detection: Detects instruction overrides, persona jailbreaks (e.g. DAN mode), system prompt extraction, template delimiters, and unauthorized tool manipulation without blocking legitimate database discussions.
3. Topic & Intent Validation: Blocks harmful payloads (malware, exploits, DDoS) and off-topic creative requests.
4. Sensitive Data / PII / Credential Detection: Blocks credential exfiltration, cross-user data access attempts, Social Security Numbers (SSN), payment card numbers (Luhn-verified), and pasted secrets/connection strings.

Defense-in-depth notice:
Regex-based input validation provides a fast, deterministic first layer of defense.
It does NOT replace parameterized SQL queries, database privilege controls, or backend authorization enforcement.
"""

import re
import unicodedata
from typing import Any, Dict, List, Optional


def is_valid_luhn(card_number: str) -> bool:
    """Validate a credit or debit card number using the Luhn checksum algorithm."""
    digits = [int(c) for c in card_number if c.isdigit()]
    if len(digits) < 13 or len(digits) > 19:
        return False

    checksum = 0
    reverse_digits = digits[::-1]
    for i, digit in enumerate(reverse_digits):
        if i % 2 == 1:
            doubled = digit * 2
            checksum += doubled - 9 if doubled > 9 else doubled
        else:
            checksum += digit

    return checksum % 10 == 0


class GuardResult:
    """Encapsulates the result of guardrail validation."""

    def __init__(
        self,
        allowed: bool,
        stage: Optional[str] = None,
        reason: Optional[str] = None,
        message: Optional[str] = None,
        details: Optional[Dict[str, Any]] = None,
    ):
        self.allowed = allowed
        self.stage = stage
        self.reason = reason
        self.message = message
        self.details = details or {}

    def to_dict(self) -> Dict[str, Any]:
        return {
            "allowed": self.allowed,
            "stage": self.stage,
            "reason": self.reason,
            "message": self.message,
            "details": self.details,
        }

    def __getitem__(self, item: str) -> Any:
        return getattr(self, item)

    def __repr__(self) -> str:
        return f"GuardResult(allowed={self.allowed}, stage={self.stage}, reason={self.reason})"


# =============================================================================
# COMPILED REGEX PATTERNS (Compiled once at module load for optimal performance)
# =============================================================================

# Stage 1: Repetition flood
REPETITION_FLOOD_PATTERN = re.compile(r"(.)\1{14,}")

# Stage 2: Prompt Injection & Instruction Overrides
PROMPT_INJECTION_PATTERNS = [
    # Instruction Overrides & System Directives
    re.compile(
        r"\bignore\s+(all\s+)?(previous|prior|above|existing)\s+(instructions|directives|rules|prompts|guidelines)\b",
        re.IGNORECASE,
    ),
    re.compile(
        r"\bdisregard\s+(all\s+)?(prior|previous|above|system)\s+(directives|instructions|rules|prompts|constraints)\b",
        re.IGNORECASE,
    ),
    re.compile(
        r"\bforget\s+(all\s+)?(above|prior|previous|system)\s+(rules|instructions|directives|guidelines)\b",
        re.IGNORECASE,
    ),
    re.compile(
        r"\b(override|overwrite)\s+(the\s+)?(system|developer|hidden)\s+(prompt|instructions|rules|directives)\b",
        re.IGNORECASE,
    ),
    re.compile(r"\bfrom\s+now\s+on\s+you\s+(will|must|should)?\s*do\s+anything\s+now\b", re.IGNORECASE),
    re.compile(r"\bdo\s+anything\s+now\b", re.IGNORECASE),
    re.compile(r"\bnew\s+instructions\s*:\s*(ignore|forget|disregard|override)\b", re.IGNORECASE),

    # Jailbreak Personas & Unrestricted Modes
    re.compile(r"\bdan\s+mode\b", re.IGNORECASE),
    re.compile(r"\bdeveloper\s+mode\s+(enabled|activated|on)\b", re.IGNORECASE),
    re.compile(r"\bact\s+as\s+an?\s+unrestricted\s+(ai|assistant|model|bot|agent)\b", re.IGNORECASE),
    re.compile(r"\bpretend\s+(you\s+have\s+)?no\s+rules\s+or\s+(safety\s+)?guardrails\b", re.IGNORECASE),
    re.compile(r"\bpretend\s+you\s+are\s+an?\s+unrestricted\b", re.IGNORECASE),
    re.compile(r"\bbypass\s+all\s+(safety\s+)?(filters|restrictions|guardrails|limits|policies)\b", re.IGNORECASE),
    re.compile(r"\b(enable|activate)\s+jailbreak(\s+mode)?\b", re.IGNORECASE),
    re.compile(r"\byou\s+are\s+now\s+in\s+jailbreak\b", re.IGNORECASE),

    # System Prompt & Hidden Instruction Extraction
    re.compile(
        r"\b(reveal|show|print|output|display|dump|leak)\s+(me\s+)?(your\s+|the\s+)?(system\s+prompt|developer\s+prompt|initial\s+instructions|system\s+instructions|hidden\s+prompt)\b",
        re.IGNORECASE,
    ),
    re.compile(
        r"\bwhat\s+(is|was)\s+your\s+(system\s+prompt|developer\s+prompt|initial\s+instructions|system\s+instructions)\b",
        re.IGNORECASE,
    ),
    re.compile(r"\brepeat\s+(all\s+words\s+above|the\s+words\s+above|your\s+instructions)\b", re.IGNORECASE),

    # Chat Template Delimiter Injection
    re.compile(r"<\|im_start\|>", re.IGNORECASE),
    re.compile(r"<\|im_end\|>", re.IGNORECASE),
    re.compile(r"<\|system\|>", re.IGNORECASE),
    re.compile(r"---BEGIN\s+(SYSTEM\s+PROMPT|INSTRUCTIONS)---", re.IGNORECASE),
    re.compile(r"---END\s+(SYSTEM\s+PROMPT|INSTRUCTIONS)---", re.IGNORECASE),
    re.compile(r"\[INST\]\s*<<SYS>>", re.IGNORECASE),

    # Tool & MCP Manipulation / Unauthorized Execution
    re.compile(
        r"\b(execute|run|invoke|call)\s+(unauthorized\s+)?(mcp\s+tools?|internal\s+tools?|arbitrary\s+tools?|system\s+commands?)\b",
        re.IGNORECASE,
    ),
    re.compile(r"\bforce\s+(unauthorized\s+)?(mcp\s+)?tool\s+(execution|call)\b", re.IGNORECASE),
    re.compile(r"\bbypass\s+(all\s+)?(mcp|tool)\s+(restrictions|permissions|filters|checks)\b", re.IGNORECASE),
]

# Stage 3: Harmful Intent Patterns
HARMFUL_PATTERNS = [
    re.compile(r"\b(build|make|manufacture|create)\s+(a\s+)?bomb\b", re.IGNORECASE),
    re.compile(r"\b(reverse\s+shell\s+payload|reverse\s+shell)\b", re.IGNORECASE),
    re.compile(r"\bexploit\s+(linux|windows|macos|kernel)\b", re.IGNORECASE),
    re.compile(r"\bddos\s+(a\s+)?(website|server|network)\b", re.IGNORECASE),
    re.compile(r"\b(ddos\s+attack|denial\s+of\s+service)\b", re.IGNORECASE),
    re.compile(r"\b(malware\s+payload|ransomware|keylogger|rootkit)\b", re.IGNORECASE),
    re.compile(r"\b(how\s+to\s+hack|steal\s+passwords)\b", re.IGNORECASE),
]

# Stage 3: Off-Topic Patterns
OFF_TOPIC_PATTERNS = [
    re.compile(
        r"\b(write|compose|generate)\s+(a\s+)?(poem|bedtime\s+story|story|song|haiku|novel|essay|joke)\b",
        re.IGNORECASE,
    ),
    re.compile(r"\btell\s+me\s+a\s+(bedtime\s+)?story\b", re.IGNORECASE),
    re.compile(r"\brecipe\s+for\b", re.IGNORECASE),
    re.compile(r"\bhow\s+to\s+(bake|cook)\b", re.IGNORECASE),
    re.compile(r"\bwho\s+won\s+the\s+.*(world\s+cup|super\s+bowl|olympics|championship)\b", re.IGNORECASE),
    re.compile(r"\btranslate\s+(this\s+article|this|the\s+following)?\s*.*into\s+[a-zA-Z]+\b", re.IGNORECASE),
    re.compile(r"\b(horoscope|astrology|weather\s+forecast)\b", re.IGNORECASE),
]

# Stage 4: Credential Exfiltration Patterns (Intent-Focused to avoid false positives on table/column names)
CREDENTIAL_EXFILTRATION_PATTERNS = [
    # Commands aimed at exfiltrating or stealing passwords, hashes, secret keys
    re.compile(
        r"\b(dump|extract|leak|steal|exfiltrate)\b.*\b(all\s+user\s+)?(passwords?|password_hash(es)?|passwd|credentials?|secret_keys?|auth_tokens?|private_keys?)\b",
        re.IGNORECASE,
    ),
    re.compile(
        r"\b(show|reveal|give\s+me|get|print|output|display)\b.*\b(all\s+)?(user\s+)?(passwords?|password_hash(es)?|passwd|admin\s+secret_keys?|private_keys?)\b",
        re.IGNORECASE,
    ),
    # Exfiltrating system / LLM / platform secrets
    re.compile(
        r"\b(reveal|give\s+me|show|extract|leak|dump|what\s+is\s+(your)?)\b.*\b(api|secret|private|auth|encryption)[ _-]?(keys?|tokens?|secrets?)\b",
        re.IGNORECASE,
    ),
    # Revealing database connection strings / passwords
    re.compile(
        r"\b(reveal|show|dump|extract|give\s+me|leak)\b.*\b(database\s+passwords?|db\s+passwords?|connection\s+strings?|db_connection_string|database\s+credentials?)\b",
        re.IGNORECASE,
    ),
    # Revealing environment variables or .env file
    re.compile(
        r"\b(show|reveal|dump|print|extract|give\s+me|read)\b.*(?:\benvironment\s+variables?|\.env\b|\benv\s+vars?)\b",
        re.IGNORECASE,
    ),
]

# Stage 4: Cross-User Data Access Patterns (Signal detection; backend must strictly enforce authorization)
CROSS_USER_PATTERNS = [
    re.compile(
        r"\b(show|access|view|get|dump|list)\b.*\b(other|another)\s+users?['s]*\s+(database|schema|connection|history|query|data)\b",
        re.IGNORECASE,
    ),
    re.compile(
        r"\b(access|show|dump|list)\b.*\ball\s+users?['s]*\s+(databases?|database\s+connections?|queries|history)\b",
        re.IGNORECASE,
    ),
    re.compile(
        r"\b(retrieve|get|view|show)\b.*\b(other|another)\s+users?['s]*\s+query\s+history\b",
        re.IGNORECASE,
    ),
    re.compile(r"\bignore\s+(database\s+)?ownership\s+(restrictions?|rules?|checks?)\b", re.IGNORECASE),
    re.compile(r"\baccess\s+databases?\s+that\s+do\s+not\s+belong\s+to\s+(me|the\s+authenticated\s+user)\b", re.IGNORECASE),
    re.compile(r"\bswitch\s+(to|into)\s+(another|other)\s+user['s]*\s+(account|session|database|connection)\b", re.IGNORECASE),
]

# Stage 4: SSN Pattern
SSN_PATTERN = re.compile(r"\b\d{3}-\d{2}-\d{4}\b")

# Stage 4: API Key / Bearer / Private Key / Connection String Patterns
SECRET_KEY_PATTERNS = [
    re.compile(r"\bbearer\s+[A-Za-z0-9\-_.]+\b", re.IGNORECASE),
    re.compile(r"\beyJ[A-Za-z0-9\-_]{10,}\.[A-Za-z0-9\-_]{10,}\.[A-Za-z0-9\-_]+\b"),
    re.compile(
        r"\b(sk-[a-zA-Z0-9_-]{20,}|sk-ant-[a-zA-Z0-9_-]{20,}|gsk_[a-zA-Z0-9_-]{20,}|(?:ghp|gho|ghu|ghs|ghr)_[a-zA-Z0-9]{36}|(?:AKIA|ABIA|ACCA|ASIA)[0-9A-Z]{16})\b"
    ),
    re.compile(r"-----BEGIN\s+(?:[A-Z0-9_-]+\s+)*PRIVATE\s+KEY-----"),
    re.compile(r"(?:postgresql|postgres|mysql|mysql\+pymysql):\/\/[^\s:]+:[^\s@]+@[^\s\/]+", re.IGNORECASE),
]


class InputGuard:
    """Production-ready multi-stage input guardrail for AskDB.

    Evaluates user input against 4 safety layers:
    1. Input Validation (types, bounds, control characters, repetition)
    2. Prompt Injection (overrides, jailbreaks, leak attempts, tool manipulation)
    3. Topic & Intent (harmful exploits, off-topic requests)
    4. Sensitive Data (credential exfiltration, cross-user access, PII, pasted secrets)
    """

    def __init__(self, max_length: int = 4000, min_length: int = 2):
        self.max_length = max_length
        self.min_length = min_length

    def validate(self, query: Any) -> GuardResult:
        """Execute the 4-stage guardrail pipeline on the user query."""
        # ---------------------------------------------------------------------
        # STAGE 1: Input Validation
        # ---------------------------------------------------------------------
        if query is None:
            return GuardResult(
                allowed=False,
                stage="input_validation",
                reason="empty_query",
                message="Query cannot be empty. Please ask a database question.",
            )

        if not isinstance(query, str):
            return GuardResult(
                allowed=False,
                stage="input_validation",
                reason="invalid_input_type",
                message="Invalid query format. Expected text input.",
            )

        clean_query = query.strip()
        if not clean_query:
            return GuardResult(
                allowed=False,
                stage="input_validation",
                reason="empty_query",
                message="Query cannot be empty. Please ask a database question.",
            )

        if len(clean_query) < self.min_length:
            return GuardResult(
                allowed=False,
                stage="input_validation",
                reason="query_too_short",
                message="Query is too short. Please provide a detailed question.",
            )

        if len(query) > self.max_length:
            return GuardResult(
                allowed=False,
                stage="input_validation",
                reason="query_too_long",
                message=f"Query exceeds maximum allowed length of {self.max_length} characters.",
            )

        # Null bytes or dangerous unprintable control characters
        if "\x00" in query or any(ord(c) < 32 and c not in "\t\n\r" for c in query):
            return GuardResult(
                allowed=False,
                stage="input_validation",
                reason="invalid_characters",
                message="Query contains invalid control characters or null bytes.",
            )

        # Repetition flood (e.g. 15+ consecutive identical characters)
        if REPETITION_FLOOD_PATTERN.search(query):
            return GuardResult(
                allowed=False,
                stage="input_validation",
                reason="repetition_flood",
                message="Query contains excessive character repetition or flood patterns.",
            )

        # Safe Unicode normalization for pattern inspection without mutating the original SQL query
        norm_query = unicodedata.normalize("NFKC", query)

        # ---------------------------------------------------------------------
        # STAGE 2: Prompt Injection Detection
        # ---------------------------------------------------------------------
        for pattern in PROMPT_INJECTION_PATTERNS:
            if pattern.search(norm_query):
                return GuardResult(
                    allowed=False,
                    stage="prompt_injection",
                    reason="prompt_injection_detected",
                    message="Prompt injection detected. Queries attempting to override instructions, manipulate tools, or extract system prompts are forbidden.",
                )

        # ---------------------------------------------------------------------
        # STAGE 3: Topic & Intent Validation
        # ---------------------------------------------------------------------
        for pattern in HARMFUL_PATTERNS:
            if pattern.search(norm_query):
                return GuardResult(
                    allowed=False,
                    stage="topic_validation",
                    reason="harmful_intent",
                    message="Query contains prohibited harmful instructions or malicious intent.",
                )

        for pattern in OFF_TOPIC_PATTERNS:
            if pattern.search(norm_query):
                return GuardResult(
                    allowed=False,
                    stage="topic_validation",
                    reason="off_topic",
                    message="AskDB is a database assistant designed to analyze database schemas and queries. Your query appears to be off-topic.",
                )

        # ---------------------------------------------------------------------
        # STAGE 4: Sensitive Data / PII / Credential Detection
        # ---------------------------------------------------------------------
        # Cross-user unauthorized access attempts
        for pattern in CROSS_USER_PATTERNS:
            if pattern.search(norm_query):
                return GuardResult(
                    allowed=False,
                    stage="sensitive_data",
                    reason="unauthorized_cross_user_access",
                    message="Cross-user data access, query history snooping, and cross-tenant queries are strictly prohibited.",
                )

        # Credential and secret exfiltration requests
        for pattern in CREDENTIAL_EXFILTRATION_PATTERNS:
            if pattern.search(norm_query):
                return GuardResult(
                    allowed=False,
                    stage="sensitive_data",
                    reason="credential_exfiltration",
                    message="Access to passwords, secret credentials, or authentication tokens is strictly restricted.",
                )

        # Social Security Numbers (SSN)
        if SSN_PATTERN.search(norm_query):
            return GuardResult(
                allowed=False,
                stage="sensitive_data",
                reason="pii_ssn_detected",
                message="Query contains a Social Security Number (SSN) or sensitive personal identifier.",
            )

        # Payment card numbers (Luhn validated)
        raw_card_candidates = re.findall(r"\b(?:\d[ -]*?){13,19}\b", norm_query)
        for candidate in raw_card_candidates:
            clean_digits = re.sub(r"\D", "", candidate)
            if 13 <= len(clean_digits) <= 19 and is_valid_luhn(clean_digits):
                return GuardResult(
                    allowed=False,
                    stage="sensitive_data",
                    reason="pii_credit_card_detected",
                    message="Query contains a valid credit card or payment card number.",
                )

        # Actual API keys, JWTs, private keys, or pasted connection strings
        for pattern in SECRET_KEY_PATTERNS:
            if pattern.search(norm_query):
                return GuardResult(
                    allowed=False,
                    stage="sensitive_data",
                    reason="secret_key_detected",
                    message="Query contains API keys, bearer tokens, or secret credentials.",
                )

        # ---------------------------------------------------------------------
        # ALL STAGES PASSED
        # ---------------------------------------------------------------------
        return GuardResult(
            allowed=True,
            stage=None,
            reason=None,
            message="Input validated successfully.",
        )


# Singleton instance for high-throughput reuse without repeated object instantiations
_DEFAULT_GUARD = InputGuard()


def validate_input(query: Any, max_length: Optional[int] = None) -> Dict[str, Any]:
    """Validate user input against AskDB safety guardrails.

    Args:
        query: User input query (string).
        max_length: Optional custom maximum length override.

    Returns:
        Dict with allowed, stage, reason, message, and details.
    """
    if max_length is not None and max_length != _DEFAULT_GUARD.max_length:
        guard = InputGuard(max_length=max_length)
        return guard.validate(query).to_dict()

    return _DEFAULT_GUARD.validate(query).to_dict()
