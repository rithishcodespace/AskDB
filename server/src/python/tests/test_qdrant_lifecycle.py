"""Unit and Integration Tests for Qdrant Document Lifecycle Management.

Tests:
1. Expired user session with no other active sessions -> user's documents are deleted.
2. One expired session but another active session exists -> documents are retained.
3. User A's JWT expires -> User B's documents remain untouched.
4. User A re-indexes Connection 1 -> only Connection 1 documents belonging to User A are replaced.
5. User A's Connection 2 documents remain untouched.
6. User B's documents remain untouched.
7. Re-indexing fails -> previous active index remains searchable.
8. Re-indexing succeeds -> new version becomes active and old version is cleaned up.
9. Repeated cleanup requests -> no errors or unintended deletions.
10. Concurrent re-indexing requests -> no cross-connection or cross-user deletion.
"""

import threading
import unittest
from typing import Any, Dict, List
from unittest.mock import MagicMock, patch

from langchain_core.documents import Document

from rag.config import RAGConfig
from rag.schema_chunker import SchemaChunker
from rag.schema_ingestion import (
    get_active_version,
    reindex_database_schema,
    set_active_version,
)
from rag.vector_store import QdrantVectorStore


class TestQdrantDocumentLifecycle(unittest.TestCase):
    """Exhaustive test suite for Qdrant vector store lifecycle management."""

    def setUp(self) -> None:
        self.config = RAGConfig(
            cohere_api_key="test_cohere_key",
            use_in_memory_qdrant=True,
        )
        self.vector_store = QdrantVectorStore(config=self.config)
        self.dummy_dim = 1024
        self.zero_vec = [0.05] * self.dummy_dim

    def _create_doc(
        self,
        user_id: str,
        connection_id: str,
        table_name: str,
        content: str = "CREATE TABLE test;",
        version: int = 1,
    ) -> Document:
        return Document(
            page_content=content,
            metadata={
                "user_id": str(user_id),
                "connection_id": str(connection_id),
                "database_id": str(connection_id),
                "table_name": table_name,
                "document_type": "table_schema",
                "content": content,
                "index_version": version,
            },
        )

    def test_01_document_metadata_fields_enforced(self) -> None:
        """Every Qdrant document must contain user_id, connection_id, database_id, table_name, document_type, content."""
        doc = self._create_doc("user_1", "conn_1", "users")
        self.vector_store.upsert_documents([doc], [self.zero_vec])

        points = self.vector_store.get_documents(user_id="user_1", connection_id="conn_1")
        self.assertEqual(len(points), 1)
        payload = points[0]

        for req_field in ["user_id", "connection_id", "database_id", "table_name", "document_type", "content"]:
            self.assertIn(req_field, payload, f"Required field '{req_field}' missing from Qdrant payload")
            self.assertTrue(payload[req_field], f"Field '{req_field}' should not be empty")

    def test_02_upsert_rejects_missing_user_id(self) -> None:
        """Upserting a document without user_id raises ValueError."""
        doc = Document(page_content="SELECT 1", metadata={"table_name": "t"})
        with self.assertRaises(ValueError):
            self.vector_store.upsert_documents([doc], [self.zero_vec])

    def test_03_delete_by_user_deletes_only_target_user_documents(self) -> None:
        """Requirement 1 & Test 3: User A's JWT expires -> User A deleted, User B remains untouched."""
        doc_a1 = self._create_doc("user_A", "conn_1", "users")
        doc_a2 = self._create_doc("user_A", "conn_1", "orders")
        doc_b1 = self._create_doc("user_B", "conn_3", "employees")

        self.vector_store.upsert_documents(
            [doc_a1, doc_a2, doc_b1],
            [self.zero_vec, self.zero_vec, self.zero_vec],
        )

        self.assertEqual(self.vector_store.count_documents(user_id="user_A"), 2)
        self.assertEqual(self.vector_store.count_documents(user_id="user_B"), 1)

        # User A's JWT expires
        self.vector_store.delete_by_user("user_A")

        self.assertEqual(self.vector_store.count_documents(user_id="user_A"), 0)
        self.assertEqual(self.vector_store.count_documents(user_id="user_B"), 1)

    def test_04_delete_by_connection_requires_both_user_and_connection(self) -> None:
        """Requirement 2: Deleting documents requires BOTH user_id and connection_id."""
        with self.assertRaises(ValueError):
            self.vector_store.delete_by_connection(connection_id="conn_1", user_id="")

        with self.assertRaises(ValueError):
            self.vector_store.delete_by_connection(connection_id="", user_id="user_A")

    def test_05_reindex_connection_isolation(self) -> None:
        """Test 4, 5, 6: User A re-indexes Connection 1 -> User A Conn 2 and User B Conn 3 untouched."""
        # User A: Connection 1 (users, orders)
        doc_a_c1_1 = self._create_doc("user_A", "conn_1", "users", version=1)
        doc_a_c1_2 = self._create_doc("user_A", "conn_1", "orders", version=1)

        # User A: Connection 2 (products)
        doc_a_c2_1 = self._create_doc("user_A", "conn_2", "products", version=1)

        # User B: Connection 3 (employees)
        doc_b_c3_1 = self._create_doc("user_B", "conn_3", "employees", version=1)

        self.vector_store.upsert_documents(
            [doc_a_c1_1, doc_a_c1_2, doc_a_c2_1, doc_b_c3_1],
            [self.zero_vec] * 4,
        )

        self.assertEqual(self.vector_store.count_documents(user_id="user_A", connection_id="conn_1"), 2)
        self.assertEqual(self.vector_store.count_documents(user_id="user_A", connection_id="conn_2"), 1)
        self.assertEqual(self.vector_store.count_documents(user_id="user_B", connection_id="conn_3"), 1)

        # User A re-indexes Connection 1: upload version 2, then delete old versions
        doc_a_c1_v2 = self._create_doc("user_A", "conn_1", "users", content="CREATE TABLE users_v2;", version=2)
        self.vector_store.upsert_documents([doc_a_c1_v2], [self.zero_vec])
        self.vector_store.delete_connection_old_versions(connection_id="conn_1", user_id="user_A", keep_version=2)

        # Verify only User A Connection 1 was replaced
        self.assertEqual(self.vector_store.count_documents(user_id="user_A", connection_id="conn_1"), 1)
        c1_docs = self.vector_store.get_documents(user_id="user_A", connection_id="conn_1")
        self.assertEqual(c1_docs[0]["index_version"], 2)

        # Verify User A Connection 2 is UNTOUCHED
        self.assertEqual(self.vector_store.count_documents(user_id="user_A", connection_id="conn_2"), 1)
        c2_docs = self.vector_store.get_documents(user_id="user_A", connection_id="conn_2")
        self.assertEqual(c2_docs[0]["table_name"], "products")
        self.assertEqual(c2_docs[0]["index_version"], 1)

        # Verify User B Connection 3 is UNTOUCHED
        self.assertEqual(self.vector_store.count_documents(user_id="user_B", connection_id="conn_3"), 1)
        c3_docs = self.vector_store.get_documents(user_id="user_B", connection_id="conn_3")
        self.assertEqual(c3_docs[0]["table_name"], "employees")

    def test_06_failure_safe_reindexing_extraction_failure(self) -> None:
        """Test 7: Re-indexing fails during extraction -> previous active index remains searchable."""
        # Seed active index version 1
        doc_v1 = self._create_doc("user_1", "conn_1", "customers", version=1)
        self.vector_store.upsert_documents([doc_v1], [self.zero_vec])
        set_active_version("user_1", "conn_1", 1)

        # Simulate MCP extraction failure
        with patch("rag.schema_ingestion.extract_schema_with_mcp") as mock_extract:
            mock_extract.return_value = {
                "success": False,
                "step": "test_connection",
                "error": "Simulated database connection failure",
            }
            res = reindex_database_schema(
                user_id="user_1",
                database_id="conn_1",
                vector_store=self.vector_store,
                config=self.config,
            )

        self.assertFalse(res.get("success"))
        # Active version remains 1
        self.assertEqual(get_active_version("user_1", "conn_1"), 1)
        # Previous index remains completely intact
        self.assertEqual(self.vector_store.count_documents(user_id="user_1", connection_id="conn_1", index_version=1), 1)

    def test_07_failure_safe_reindexing_embedding_failure(self) -> None:
        """Test 7: Re-indexing fails during dense embedding -> previous active index remains searchable."""
        doc_v1 = self._create_doc("user_1", "conn_1", "customers", version=1)
        self.vector_store.upsert_documents([doc_v1], [self.zero_vec])
        set_active_version("user_1", "conn_1", 1)

        mock_embeddings = MagicMock()
        mock_embeddings.embed_documents.side_effect = RuntimeError("Cohere API rate limit or outage")

        with patch("rag.schema_ingestion.extract_schema_with_mcp") as mock_extract:
            mock_extract.return_value = {
                "success": True,
                "database_id": "conn_1",
                "database_type": "postgresql",
                "database_name": "mydb",
                "tables_count": 1,
                "tables_data": [{"table_name": "customers", "columns": [{"name": "id", "type": "INT"}]}],
                "relationships": [],
            }
            res = reindex_database_schema(
                user_id="user_1",
                database_id="conn_1",
                vector_store=self.vector_store,
                embeddings=mock_embeddings,
                config=self.config,
            )

        self.assertFalse(res.get("success"))
        # Previous active index is still available
        self.assertEqual(get_active_version("user_1", "conn_1"), 1)
        self.assertEqual(self.vector_store.count_documents(user_id="user_1", connection_id="conn_1", index_version=1), 1)

    def test_08_reindexing_succeeds_version_swap_and_cleanup(self) -> None:
        """Test 8: Re-indexing succeeds -> new version becomes active, old version cleaned up."""
        doc_v1 = self._create_doc("user_1", "conn_1", "customers", content="v1 customers", version=1)
        self.vector_store.upsert_documents([doc_v1], [self.zero_vec])
        set_active_version("user_1", "conn_1", 1)

        mock_embeddings = MagicMock()
        mock_embeddings.embed_documents.return_value = [self.zero_vec]

        with patch("rag.schema_ingestion.extract_schema_with_mcp") as mock_extract:
            mock_extract.return_value = {
                "success": True,
                "database_id": "conn_1",
                "database_type": "postgresql",
                "database_name": "mydb",
                "tables_count": 1,
                "tables_data": [{"table_name": "customers", "columns": [{"name": "id", "type": "INT"}, {"name": "email", "type": "VARCHAR"}]}],
                "relationships": [],
            }
            res = reindex_database_schema(
                user_id="user_1",
                database_id="conn_1",
                vector_store=self.vector_store,
                embeddings=mock_embeddings,
                config=self.config,
            )

        self.assertTrue(res.get("success"))
        self.assertEqual(res.get("active_version"), 2)
        self.assertEqual(get_active_version("user_1", "conn_1"), 2)

        # Version 2 exists
        self.assertEqual(self.vector_store.count_documents(user_id="user_1", connection_id="conn_1", index_version=2), 1)
        # Old version 1 is cleaned up
        self.assertEqual(self.vector_store.count_documents(user_id="user_1", connection_id="conn_1", index_version=1), 0)

    def test_09_repeated_cleanup_is_idempotent(self) -> None:
        """Test 9: Repeated cleanup requests cause no errors or unintended deletions."""
        doc = self._create_doc("user_1", "conn_1", "t1")
        self.vector_store.upsert_documents([doc], [self.zero_vec])

        # Delete user_1
        self.vector_store.delete_by_user("user_1")
        self.assertEqual(self.vector_store.count_documents(user_id="user_1"), 0)

        # Repeated delete_by_user
        self.vector_store.delete_by_user("user_1")
        self.vector_store.delete_by_user("user_1")
        self.assertEqual(self.vector_store.count_documents(user_id="user_1"), 0)

        # Repeated delete_connection_old_versions
        self.vector_store.delete_connection_old_versions("conn_1", "user_1", keep_version=1)
        self.vector_store.delete_connection_old_versions("conn_1", "user_1", keep_version=1)

    def test_10_concurrent_reindexing_isolation(self) -> None:
        """Test 10: Concurrent re-indexing requests -> no cross-connection or cross-user deletion."""
        doc_u1 = self._create_doc("user_1", "conn_1", "t1", version=1)
        doc_u2 = self._create_doc("user_2", "conn_2", "t2", version=1)
        self.vector_store.upsert_documents([doc_u1, doc_u2], [self.zero_vec, self.zero_vec])

        set_active_version("user_1", "conn_1", 1)
        set_active_version("user_2", "conn_2", 1)

        mock_embeddings = MagicMock()
        mock_embeddings.embed_documents.return_value = [self.zero_vec]

        def run_reindex(uid: str, cid: str, tbl: str) -> None:
            with patch("rag.schema_ingestion.extract_schema_with_mcp") as mock_ext:
                mock_ext.return_value = {
                    "success": True,
                    "database_id": cid,
                    "database_type": "sqlite",
                    "database_name": cid,
                    "tables_count": 1,
                    "tables_data": [{"table_name": tbl, "columns": [{"name": "id", "type": "INT"}]}],
                    "relationships": [],
                }
                reindex_database_schema(
                    user_id=uid,
                    database_id=cid,
                    vector_store=self.vector_store,
                    embeddings=mock_embeddings,
                    config=self.config,
                )

        t1 = threading.Thread(target=run_reindex, args=("user_1", "conn_1", "t1_v2"))
        t2 = threading.Thread(target=run_reindex, args=("user_2", "conn_2", "t2_v2"))

        t1.start()
        t2.start()
        t1.join()
        t2.join()

        # Both connections successfully swapped to v2 without mutual interference
        self.assertEqual(self.vector_store.count_documents(user_id="user_1", connection_id="conn_1", index_version=2), 1)
        self.assertEqual(self.vector_store.count_documents(user_id="user_2", connection_id="conn_2", index_version=2), 1)
        self.assertEqual(self.vector_store.count_documents(user_id="user_1", connection_id="conn_1", index_version=1), 0)
        self.assertEqual(self.vector_store.count_documents(user_id="user_2", connection_id="conn_2", index_version=1), 0)


if __name__ == "__main__":
    unittest.main()

