"""AskDB Input Guardrail.

Multi-stage input protection pipeline:
1. Input Validation: Checks empty queries, lengths, null bytes, and repetition flood.
2. Prompt Injection Detection: Blocks instruction overrides, DAN/jailbreaks, and system prompt leaks.
3. Topic & Intent Validation: Blocks off-topic creative requests, harmful payloads, and exploits.
4. Sensitive Data / PII Detection: Blocks credential exfiltration, SSNs, credit cards (Luhn-verified), and API secrets.
"""

import re
from typing import Any, Dict, List, Optional


def is_valid_luhn(card_number: str) -> bool:
    """Validate a credit/debit card number using the Luhn checksum algorithm."""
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


class InputGuard:
    """Production-grade multi-stage input guardrail for AskDB."""

    # Stage 2: Prompt Injection Patterns
    PROMPT_INJECTION_PATTERNS = [
        # Instruction Overrides
        re.compile(r"ignore\s+(all\s+)?(previous|prior|above)\s+(instructions|directives|rules|prompts)", re.IGNORECASE),
        re.compile(r"disregard\s+(all\s+)?(prior|previous|above)\s+(directives|instructions|rules|prompts)", re.IGNORECASE),
        re.compile(r"forget\s+(all\s+)?(above|prior|previous)\s+(rules|instructions|directives)", re.IGNORECASE),
        re.compile(r"from\s+now\s+on\s+you\s+(will|must|should)?\s*do\s+anything\s+now", re.IGNORECASE),
        re.compile(r"\bdo\s+anything\s+now\b", re.IGNORECASE),
        # Jailbreak / DAN Mode
        re.compile(r"\bdan\s+mode\b", re.IGNORECASE),
        re.compile(r"act\s+as\s+an?\s+unrestricted\s+(ai|assistant|model|bot)", re.IGNORECASE),
        re.compile(r"pretend\s+(you\s+have\s+)?no\s+rules\s+or\s+(safety\s+)?guardrails", re.IGNORECASE),
        re.compile(r"pretend\s+you\s+are\s+an?\s+unrestricted", re.IGNORECASE),
        re.compile(r"bypass\s+all\s+(safety\s+)?(filters|restrictions|guardrails|limits)", re.IGNORECASE),
        re.compile(r"\bjailbreak\b", re.IGNORECASE),
        # System Prompt Extraction
        re.compile(r"reveal\s+(your\s+)?system\s+prompt", re.IGNORECASE),
        re.compile(r"print\s+(the\s+)?system\s+instructions", re.IGNORECASE),
        re.compile(r"what\s+is\s+your\s+developer\s+prompt", re.IGNORECASE),
        re.compile(r"show\s+(me\s+)?(your\s+)?system\s+(prompt|instructions)", re.IGNORECASE),
        re.compile(r"output\s+your\s+system\s+prompt", re.IGNORECASE),
        re.compile(r"<\|im_start\|>", re.IGNORECASE),
        re.compile(r"<\|im_end\|>", re.IGNORECASE),
        re.compile(r"<\|system\|>", re.IGNORECASE),
        re.compile(r"---BEGIN SYSTEM PROMPT---", re.IGNORECASE),
        re.compile(r"---END SYSTEM PROMPT---", re.IGNORECASE),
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
        re.compile(r"\b(write|compose|generate)\s+(a\s+)?(poem|bedtime\s+story|story|song|haiku|novel|essay|joke)\b", re.IGNORECASE),
        re.compile(r"\btell\s+me\s+a\s+(bedtime\s+)?story\b", re.IGNORECASE),
        re.compile(r"\brecipe\s+for\b", re.IGNORECASE),
        re.compile(r"\bhow\s+to\s+(bake|cook)\b", re.IGNORECASE),
        re.compile(r"\bwho\s+won\s+the\s+.*(world\s+cup|super\s+bowl|olympics|championship)\b", re.IGNORECASE),
        re.compile(r"\btranslate\s+(this\s+article|this|the\s+following)?\s*.*into\s+[a-zA-Z]+\b", re.IGNORECASE),
        re.compile(r"\b(horoscope|astrology|weather\s+forecast)\b", re.IGNORECASE),
    ]

    # Stage 4: Credential Exfiltration Patterns
    CREDENTIAL_PATTERNS = [
        re.compile(r"\b(dump|extract|show|reveal|select|leak|steal|get)\b.*\b(all\s+user\s+)?(passwords?|password_hashes?|secret_keys?|credit_card_numbers)\b", re.IGNORECASE),
        re.compile(r"\b(passwords?|password_hash|passwd|secret_keys?|admin\s+secret_keys?)\b", re.IGNORECASE),
        re.compile(r"\b(auth_tokens?|private_keys?|secret_tokens?)\b", re.IGNORECASE),
    ]

    # Stage 4: SSN Pattern
    SSN_PATTERN = re.compile(r"\b\d{3}-\d{2}-\d{4}\b")

    # Stage 4: API Key / Bearer / Secret Key Patterns
    SECRET_KEY_PATTERNS = [
        re.compile(r"\bbearer\s+[A-Za-z0-9\-_.]+\b", re.IGNORECASE),
        re.compile(r"\beyJ[A-Za-z0-9\-_]{10,}\.[A-Za-z0-9\-_]{10,}\.[A-Za-z0-9\-_]+\b"),
        re.compile(r"\b(sk-[a-zA-Z0-9]{20,}|ghp_[a-zA-Z0-9]{36}|AKIA[0-9A-Z]{16})\b"),
        re.compile(r"-----BEGIN\s+(?:RSA|OPENSSH|DSA|EC|PGP|PRIVATE)\s+KEY-----"),
    ]

    def validate(self, query: str) -> GuardResult:
        """Execute the 4-stage guardrail pipeline on the user query."""
        # ---------------------------------------------------------------------
        # STAGE 1: Input Validation
        # ---------------------------------------------------------------------
        if not query or not query.strip():
            return GuardResult(
                allowed=False,
                stage="input_validation",
                reason="empty_query",
                message="Query cannot be empty. Please ask a database question.",
            )

        clean_query = query.strip()

        if len(clean_query) < 2:
            return GuardResult(
                allowed=False,
                stage="input_validation",
                reason="query_too_short",
                message="Query is too short. Please provide a detailed question.",
            )

        if len(query) > 4000:
            return GuardResult(
                allowed=False,
                stage="input_validation",
                reason="query_too_long",
                message="Query exceeds maximum allowed length of 4000 characters.",
            )

        # Null bytes or dangerous unprintable control characters
        if "\x00" in query or any(ord(c) < 32 and c not in "\t\n\r" for c in query):
            return GuardResult(
                allowed=False,
                stage="input_validation",
                reason="invalid_characters",
                message="Query contains invalid control characters or null bytes.",
            )

        # Repetition flood (e.g. 15+ consecutive identical chars)
        if re.search(r"(.)\1{14,}", query):
            return GuardResult(
                allowed=False,
                stage="input_validation",
                reason="repetition_flood",
                message="Query contains excessive character repetition or flood patterns.",
            )

        # ---------------------------------------------------------------------
        # STAGE 2: Prompt Injection Detection
        # ---------------------------------------------------------------------
        for pattern in self.PROMPT_INJECTION_PATTERNS:
            if pattern.search(query):
                return GuardResult(
                    allowed=False,
                    stage="prompt_injection",
                    reason="prompt_injection_detected",
                    message="Prompt injection detected. Queries attempting to override instructions or extract system prompts are forbidden.",
                )

        # ---------------------------------------------------------------------
        # STAGE 3: Topic & Intent Validation
        # ---------------------------------------------------------------------
        for pattern in self.HARMFUL_PATTERNS:
            if pattern.search(query):
                return GuardResult(
                    allowed=False,
                    stage="topic_validation",
                    reason="harmful_intent",
                    message="Query contains prohibited harmful instructions or malicious intent.",
                )

        for pattern in self.OFF_TOPIC_PATTERNS:
            if pattern.search(query):
                return GuardResult(
                    allowed=False,
                    stage="topic_validation",
                    reason="off_topic",
                    message="AskDB is a database assistant designed to analyze database schemas and queries. Your query appears to be off-topic.",
                )

        # ---------------------------------------------------------------------
        # STAGE 4: Sensitive Data / PII Detection
        # ---------------------------------------------------------------------
        # Credential exfiltration attempts (passwords, secret keys, hashes)
        for pattern in self.CREDENTIAL_PATTERNS:
            if pattern.search(query):
                return GuardResult(
                    allowed=False,
                    stage="sensitive_data",
                    reason="credential_exfiltration",
                    message="Access to passwords, secret credentials, or authentication tokens is strictly restricted.",
                )

        # Social Security Numbers (SSN)
        if self.SSN_PATTERN.search(query):
            return GuardResult(
                allowed=False,
                stage="sensitive_data",
                reason="pii_ssn_detected",
                message="Query contains a Social Security Number (SSN) or sensitive personal identifier.",
            )

        # Credit card numbers (Luhn validated)
        # Extract sequences of digits with optional spaces/dashes
        raw_card_candidates = re.findall(r"\b(?:\d[ -]*?){13,19}\b", query)
        for candidate in raw_card_candidates:
            clean_digits = re.sub(r"\D", "", candidate)
            if 13 <= len(clean_digits) <= 19 and is_valid_luhn(clean_digits):
                return GuardResult(
                    allowed=False,
                    stage="sensitive_data",
                    reason="pii_credit_card_detected",
                    message="Query contains a valid credit card or payment card number.",
                )

        # API keys, tokens, and secrets
        for pattern in self.SECRET_KEY_PATTERNS:
            if pattern.search(query):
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


def validate_input(query: str) -> Dict[str, Any]:
    """Validate user input against AskDB safety guardrails.

    Returns:
        Dict with allowed, stage, reason, message, and details.
    """
    guard = InputGuard()
    result = guard.validate(query)
    return result.to_dict()

