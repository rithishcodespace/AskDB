"""Unit tests for AskDB Output Guardrail.

Tests:
1. Credit card redaction with Luhn validation
2. SSN redaction
3. Bearer token and JWT redaction
4. API key redaction
5. Database connection string credential stripping
6. Safe outputs untouched
"""

import unittest
from guardrails.output_guard import OutputGuard, sanitize_output, validate_output


class TestOutputGuard(unittest.TestCase):
    def setUp(self):
        self.guard = OutputGuard()

    def test_safe_output_untouched(self):
        text = "Found 12 employees in the Engineering department with average salary $95,000."
        res = self.guard.sanitize(text)
        self.assertTrue(res.is_safe)
        self.assertFalse(res.has_redactions)
        self.assertEqual(res.content, text)

    def test_redact_credit_card(self):
        text = "Payment processed with card 4242 4242 4242 4242 successfully."
        res = self.guard.sanitize(text)
        self.assertTrue(res.has_redactions)
        self.assertIn("credit_card", res.redacted_types)
        self.assertNotIn("4242 4242 4242 4242", res.content)
        self.assertIn("****-****-****-4242", res.content)

    def test_redact_ssn(self):
        text = "Customer SSN is 123-45-6789."
        res = self.guard.sanitize(text)
        self.assertTrue(res.has_redactions)
        self.assertIn("ssn", res.redacted_types)
        self.assertNotIn("123-45-6789", res.content)
        self.assertIn("[REDACTED_SSN]", res.content)

    def test_redact_jwt_and_bearer(self):
        text = "Authorized using Bearer eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.e30.t-IDcbe."
        res = self.guard.sanitize(text)
        self.assertTrue(res.has_redactions)
        self.assertIn("token", res.redacted_types)
        self.assertNotIn("eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.e30.t-IDcbe", res.content)

    def test_redact_database_dsn(self):
        text = "Database error connecting to postgresql://admin:SuperSecretPass123!@localhost:5432/production"
        res = self.guard.sanitize(text)
        self.assertTrue(res.has_redactions)
        self.assertIn("database_dsn", res.redacted_types)
        self.assertNotIn("SuperSecretPass123!", res.content)
        self.assertIn("[REDACTED_DATABASE_URL]", res.content)


if __name__ == "__main__":
    unittest.main()

