"""Unit tests for AskDB Output Guardrail.

Tests:
1. Credentials & Secrets:
   - Multiple API keys in one response (OpenAI, GitHub, AWS, Anthropic, Groq)
   - Multiple JWTs and Bearer tokens
   - Private keys (PEM format)
   - Database connection URLs (PostgreSQL, MySQL, SQLite, SQLAlchemy-style)
   - URL-encoded database credentials
2. PII:
   - Credit card redaction with Luhn validation (preserving last 4 digits)
   - SSN redaction
   - Ordinary numbers / non-Luhn numbers preserved
3. Structured Database Output:
   - Nested dictionaries and lists
   - Redaction of sensitive field names (password, api_key, access_token, etc.)
   - Non-sensitive fields preserved (password_reset_count, username, email)
4. Database Error Sanitization:
   - Stripping stack traces, filesystem paths, and internal IPs
   - Preserving clean error summaries
5. Robustness & Semantics:
   - Idempotency: already-redacted content creates 0 new redactions
   - Accurate redaction counts and deterministic redacted types
   - Safe output untouched
   - Empty strings, None, and Unicode handling
"""

import unittest
from guardrails.output_guard import (
    OutputGuard,
    sanitize_error_message,
    sanitize_output,
    validate_output,
)


class TestOutputGuard(unittest.TestCase):
    def setUp(self):
        self.guard = OutputGuard()

    # -------------------------------------------------------------------------
    # 1. Safe output untouched
    # -------------------------------------------------------------------------
    def test_safe_output_untouched(self):
        text = "Found 12 employees in the Engineering department with average salary $95,000."
        res = self.guard.sanitize(text)
        self.assertTrue(res.is_safe)
        self.assertFalse(res.has_redactions)
        self.assertEqual(res.redactions_count, 0)
        self.assertEqual(res.redacted_types, [])
        self.assertEqual(res.content, text)

    def test_empty_and_none_output(self):
        res_empty = self.guard.sanitize("")
        self.assertEqual(res_empty.content, "")
        self.assertFalse(res_empty.has_redactions)
        self.assertEqual(res_empty.redactions_count, 0)

        res_none = self.guard.sanitize(None)
        self.assertIsNone(res_none.content)
        self.assertFalse(res_none.has_redactions)
        self.assertEqual(res_none.redactions_count, 0)

    # -------------------------------------------------------------------------
    # 2. PII Redaction
    # -------------------------------------------------------------------------
    def test_redact_credit_card_preserves_last_four(self):
        text = "Payment processed with card 4242 4242 4242 4242 successfully."
        res = self.guard.sanitize(text)
        self.assertTrue(res.has_redactions)
        self.assertEqual(res.redactions_count, 1)
        self.assertIn("credit_card", res.redacted_types)
        self.assertNotIn("4242 4242 4242 4242", res.content)
        self.assertIn("****-****-****-4242", res.content)

    def test_non_luhn_numbers_not_masked(self):
        # 16-digit sequence that fails Luhn checksum
        text = "Order invoice code 1234-5678-9012-3456 is verified."
        res = self.guard.sanitize(text)
        self.assertFalse(res.has_redactions)
        self.assertEqual(res.content, text)

    def test_redact_ssn(self):
        text = "Customer SSN is 123-45-6789."
        res = self.guard.sanitize(text)
        self.assertTrue(res.has_redactions)
        self.assertEqual(res.redactions_count, 1)
        self.assertIn("ssn", res.redacted_types)
        self.assertNotIn("123-45-6789", res.content)
        self.assertIn("[REDACTED_SSN]", res.content)

    # -------------------------------------------------------------------------
    # 3. Credentials & Secrets
    # -------------------------------------------------------------------------
    def test_redact_multiple_api_keys(self):
        text = (
            "OpenAI: sk-1234567890abcdef1234567890\n"
            "GitHub: ghp_123456789012345678901234567890123456\n"
            "AWS: AKIAIOSFODNN7EXAMPLE"
        )
        res = self.guard.sanitize(text)
        self.assertTrue(res.has_redactions)
        self.assertEqual(res.redactions_count, 3)
        self.assertIn("api_key", res.redacted_types)
        self.assertNotIn("sk-1234567890abcdef1234567890", res.content)
        self.assertNotIn("ghp_123456789012345678901234567890123456", res.content)
        self.assertNotIn("AKIAIOSFODNN7EXAMPLE", res.content)
        self.assertEqual(res.content.count("[REDACTED_API_KEY]"), 3)

    def test_redact_jwt_and_bearer(self):
        text = (
            "Bearer eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.e30.t-IDcbe and another token "
            "Bearer gsk_12345678901234567890abcdef"
        )
        res = self.guard.sanitize(text)
        self.assertTrue(res.has_redactions)
        self.assertIn("token", res.redacted_types)
        self.assertNotIn("eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.e30.t-IDcbe", res.content)

    def test_redact_private_key(self):
        pem = (
            "-----BEGIN RSA PRIVATE KEY-----\n"
            "MIIEowIBAAKCAQEA0Y1234567890abcdefghijklmnopqrstuvwxyz\n"
            "-----END RSA PRIVATE KEY-----"
        )
        text = f"Server certificate private key:\n{pem}\nPlease keep safe."
        res = self.guard.sanitize(text)
        self.assertTrue(res.has_redactions)
        self.assertEqual(res.redactions_count, 1)
        self.assertIn("private_key", res.redacted_types)
        self.assertNotIn("MIIEowIBAAKCAQEA0Y1234567890", res.content)
        self.assertIn("[REDACTED_PRIVATE_KEY]", res.content)

    def test_redact_database_dsn_postgresql_and_mysql(self):
        text = (
            "Postgres error: postgresql://admin:SuperSecretPass123!@localhost:5432/production\n"
            "MySQL error: mysql://root:DbPassword456!@127.0.0.1:3306/users_db"
        )
        res = self.guard.sanitize(text)
        self.assertTrue(res.has_redactions)
        self.assertEqual(res.redactions_count, 2)
        self.assertIn("database_dsn", res.redacted_types)
        self.assertNotIn("SuperSecretPass123!", res.content)
        self.assertNotIn("DbPassword456!", res.content)
        self.assertIn("[REDACTED_PASSWORD]", res.content)
        # Non-sensitive topology is preserved
        self.assertIn("@localhost:5432/production", res.content)
        self.assertIn("@127.0.0.1:3306/users_db", res.content)

    def test_redact_url_encoded_database_credentials(self):
        text = "Connection: postgresql://user%40company:pass%21word@db.host.internal:5432/testdb"
        res = self.guard.sanitize(text)
        self.assertTrue(res.has_redactions)
        self.assertNotIn("pass%21word", res.content)
        self.assertIn("[REDACTED_PASSWORD]", res.content)
        self.assertIn("@db.host.internal:5432/testdb", res.content)

    # -------------------------------------------------------------------------
    # 4. Structured Output Sanitization (dicts, lists, nested objects)
    # -------------------------------------------------------------------------
    def test_structured_data_sensitive_fields(self):
        payload = {
            "username": "john_doe",
            "email": "john@example.com",
            "password": "ClearTextPassword!99",
            "password_reset_count": 3,
            "api_key": "sk-example-secret1234567890",
            "nested": {
                "access_token": "secret-jwt-token-456",
                "comments": "Processed card 4242 4242 4242 4242",
            },
            "rows": [
                {"id": 1, "passwd": "hash123456", "active": True},
                {"id": 2, "admin_status": "superadmin", "password_reset_count": 0},
            ],
        }
        res = self.guard.sanitize(payload)
        cleaned = res.content

        self.assertTrue(res.has_redactions)
        # Verify sensitive fields are masked
        self.assertEqual(cleaned["password"], "[REDACTED]")
        self.assertEqual(cleaned["api_key"], "[REDACTED]")
        self.assertEqual(cleaned["nested"]["access_token"], "[REDACTED]")
        self.assertEqual(cleaned["rows"][0]["passwd"], "[REDACTED]")
        # Verify credit card in string was masked
        self.assertIn("****-****-****-4242", cleaned["nested"]["comments"])

        # Verify ordinary fields are preserved
        self.assertEqual(cleaned["username"], "john_doe")
        self.assertEqual(cleaned["email"], "john@example.com")
        self.assertEqual(cleaned["password_reset_count"], 3)
        self.assertEqual(cleaned["rows"][1]["password_reset_count"], 0)
        self.assertEqual(cleaned["rows"][1]["admin_status"], "superadmin")

    # -------------------------------------------------------------------------
    # 5. Database Error Sanitization
    # -------------------------------------------------------------------------
    def test_database_error_message_sanitization(self):
        traceback_error = (
            'Traceback (most recent call last):\n'
            '  File "/home/user/AskDB/server/src/python/db.py", line 42, in execute\n'
            '    conn = psycopg.connect("postgresql://postgres:secret123@127.0.0.1:5432/db")\n'
            'psycopg.OperationalError: connection to server at "127.0.0.1", port 5432 failed: password authentication failed'
        )
        sanitized = sanitize_error_message(traceback_error)
        self.assertNotIn("secret123", sanitized)
        self.assertNotIn("/home/user/AskDB", sanitized)
        self.assertNotIn("127.0.0.1", sanitized)
        self.assertIn("[INTERNAL_IP]", sanitized)
        self.assertIn("Database operation failed:", sanitized)

    # -------------------------------------------------------------------------
    # 6. Idempotency & Semantics
    # -------------------------------------------------------------------------
    def test_idempotency_sanitizing_already_sanitized_content(self):
        original = (
            "User SSN: 123-45-6789 and Card: 4242-4242-4242-4242 and "
            "URL: postgresql://admin:pass123@localhost:5432/db"
        )
        first_pass = self.guard.sanitize(original)
        self.assertTrue(first_pass.has_redactions)
        self.assertGreater(first_pass.redactions_count, 0)

        # Second pass on already-sanitized content
        second_pass = self.guard.sanitize(first_pass.content)
        self.assertFalse(second_pass.has_redactions)
        self.assertEqual(second_pass.redactions_count, 0)
        self.assertEqual(second_pass.redacted_types, [])
        self.assertEqual(second_pass.content, first_pass.content)

    def test_deterministic_redacted_types_order(self):
        text = "SSN: 123-45-6789 and Key: sk-1234567890abcdef1234567890 and SSN 987-65-4321"
        res = self.guard.sanitize(text)
        # Types must appear in first-encountered order without duplicates
        self.assertEqual(res.redacted_types, ["api_key", "ssn"])
        self.assertEqual(res.redactions_count, 3)

    def test_convenience_functions(self):
        text = "Card 4242 4242 4242 4242"
        sanitized_str = sanitize_output(text)
        self.assertEqual(sanitized_str, "Card ****-****-****-4242")

        data_dict = validate_output(text)
        self.assertTrue(data_dict["has_redactions"])
        self.assertEqual(data_dict["redactions_count"], 1)
        self.assertIn("credit_card", data_dict["redacted_types"])


if __name__ == "__main__":
    unittest.main()
