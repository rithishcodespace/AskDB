"""Vector Database Component (T7) & Semantic Search (T5).

Connects to Qdrant Vector Database (Cloud or in-memory) to index schema embeddings
and perform cosine similarity semantic searches.
"""

import time
import uuid
from typing import Any, Dict, List, Optional, Tuple
from langchain_core.documents import Document
from qdrant_client import QdrantClient, models
from .config import RAGConfig, get_rag_config


class QdrantVectorStore:
    """Manages Qdrant vector storage, indexing, and semantic nearest-neighbor search."""

    def __init__(self, config: Optional[RAGConfig] = None) -> None:
        self.config = config or get_rag_config()
        self.collection_name = self.config.qdrant_collection_name
        self.dimension = self.config.cohere_embedding_dim

        # Connect to Qdrant Cloud or fallback to local in-memory
        if self.config.use_in_memory_qdrant or not self.config.qdrant_url:
            self.client = QdrantClient(":memory:")
        else:
            self.client = QdrantClient(
                url=self.config.qdrant_url,
                api_key=self.config.qdrant_api_key,
                timeout=8,
            )

        self._ensure_collection()

    def _with_retry(self, fn, attempts: int = 2, delay_sec: float = 0.4):
        """Execute a Qdrant operation with bounded retries on transient connection resets."""
        last_exc = None
        for attempt in range(attempts):
            try:
                return fn()
            except Exception as exc:
                last_exc = exc
                msg = str(exc).lower()
                transient = (
                    "connection reset" in msg
                    or "timed out" in msg
                    or "timeout" in msg
                    or "temporarily unavailable" in msg
                    or "connection aborted" in msg
                )
                if not transient or attempt + 1 >= attempts:
                    raise
                time.sleep(delay_sec * (attempt + 1))
        raise last_exc

    def _ensure_collection(self) -> None:
        """Create Qdrant collection and ensure full-text index with BM25 scoring."""
        if getattr(self, "_collection_ensured", False):
            return
        try:
            exists = False
            try:
                exists = self.client.collection_exists(self.collection_name)
            except Exception:
                try:
                    collections = self.client.get_collections().collections
                    exists = any(c.name == self.collection_name for c in collections)
                except Exception:
                    exists = False

            if not exists:
                try:
                    self.client.create_collection(
                        collection_name=self.collection_name,
                        vectors_config=models.VectorParams(
                            size=self.dimension,
                            distance=models.Distance.COSINE,
                        ),
                    )
                except Exception as create_err:
                    err_str = str(create_err).lower()
                    if "already exists" not in err_str and "409" not in err_str:
                        raise

            # Ensure full-text index on page_content with server-side BM25 scoring enabled
            try:
                self.client.create_payload_index(
                    collection_name=self.collection_name,
                    field_name="page_content",
                    field_schema=models.TextIndexParams(
                        type=models.TextIndexType.TEXT,
                        tokenizer=models.TokenizerType.WORD,
                        lowercase=True,
                        scoring=True,
                    ),
                )
            except Exception:
                # Payload index may already exist
                pass

            # Ensure keyword indexes on tenant isolation fields required by Qdrant server for prefetch filtering
            if not self.config.use_in_memory_qdrant and self.config.qdrant_url:
                for field in ("connection_id", "database_id", "user_id", "table_name", "document_type"):
                    try:
                        self.client.create_payload_index(
                            collection_name=self.collection_name,
                            field_name=field,
                            field_schema=models.PayloadSchemaType.KEYWORD,
                        )
                    except Exception:
                        pass
                try:
                    self.client.create_payload_index(
                        collection_name=self.collection_name,
                        field_name="index_version",
                        field_schema=models.PayloadSchemaType.INTEGER,
                    )
                except Exception:
                    pass
            self._collection_ensured = True
        except Exception as exc:
            raise ConnectionError(
                f"Failed to connect to Qdrant at '{self.config.qdrant_url}': {exc}"
            ) from exc

    @staticmethod
    def _to_uuid(doc_id: str) -> str:
        """Derive an idempotent, deterministic UUID5 string from a document ID."""
        return str(uuid.uuid5(uuid.NAMESPACE_URL, doc_id))

    def upsert_documents(
        self,
        documents: List[Document],
        embeddings: List[List[float]],
    ) -> List[str]:
        """Index Document chunks and their corresponding embedding vectors into Qdrant.

        Args:
            documents: List of LangChain Documents.
            embeddings: List of embedding vectors (float lists of size 1024).

        Returns:
            List[str]: Point UUID identifiers upserted into Qdrant.
        """
        if not documents:
            return []
        if len(documents) != len(embeddings):
            raise ValueError(
                f"Mismatch: received {len(documents)} documents and {len(embeddings)} embeddings."
            )

        points: List[models.PointStruct] = []
        point_ids: List[str] = []

        for doc, emb in zip(documents, embeddings):
            version_val = int(doc.metadata.get("index_version", 1))
            u_id = str(doc.metadata.get("user_id") or "")
            c_id = str(doc.metadata.get("connection_id") or doc.metadata.get("database_id") or "")
            d_id = str(doc.metadata.get("database_id") or doc.metadata.get("connection_id") or "")
            tbl = str(doc.metadata.get("table_name") or "")
            doc_type = str(doc.metadata.get("document_type") or doc.metadata.get("chunk_type") or "table_schema")
            content_text = str(doc.metadata.get("content") or doc.page_content or "")

            if not u_id:
                raise ValueError("Every Qdrant document must contain a non-empty 'user_id' in its metadata.")

            raw_id = doc.metadata.get("doc_id") or f"{c_id or 'default'}:{tbl or 'unknown'}:v{version_val}:{uuid.uuid4()}"
            point_id = self._to_uuid(raw_id)
            point_ids.append(point_id)

            payload: Dict[str, Any] = {
                **doc.metadata,
                "page_content": doc.page_content,
                "content": content_text,
                "user_id": u_id,
                "connection_id": c_id,
                "database_id": d_id,
                "table_name": tbl,
                "document_type": doc_type,
                "database_type": str(doc.metadata.get("database_type") or ""),
                "index_version": version_val,
            }

            points.append(
                models.PointStruct(
                    id=point_id,
                    vector=emb,
                    payload=payload,
                )
            )

        # Batch upsert into Qdrant
        self.client.upsert(
            collection_name=self.collection_name,
            points=points,
            wait=True,
        )

        return point_ids

    def search(
        self,
        query_vector: List[float],
        limit: int = 15,
        connection_id: Optional[str] = None,
        database_id: Optional[str] = None,
        user_id: Optional[str] = None,
        index_version: Optional[int] = None,
    ) -> List[Tuple[Document, float]]:
        """Semantic Search (T5): Find top-K most semantically similar schema chunks.

        Args:
            query_vector: 1024-dimensional query embedding vector from Cohere.
            limit: Maximum candidate chunks to retrieve.
            connection_id: Optional connection ID filter to prevent cross-tenant leakage.
            database_id: Optional database ID filter.
            user_id: Optional user ID filter.
            index_version: Optional indexing version filter.

        Returns:
            List[Tuple[Document, float]]: Retrieved LangChain Documents with cosine similarity scores.
        """
        must_conditions: List[models.FieldCondition] = []
        target_db = database_id or connection_id
        if target_db:
            must_conditions.append(
                models.FieldCondition(
                    key="connection_id",
                    match=models.MatchValue(value=target_db),
                )
            )
        if user_id:
            must_conditions.append(
                models.FieldCondition(
                    key="user_id",
                    match=models.MatchValue(value=user_id),
                )
            )
        if index_version is not None:
            must_conditions.append(
                models.FieldCondition(
                    key="index_version",
                    match=models.MatchValue(value=int(index_version)),
                )
            )

        query_filter = models.Filter(must=must_conditions) if must_conditions else None

        results = self.client.query_points(
            collection_name=self.collection_name,
            query=query_vector,
            query_filter=query_filter,
            limit=limit,
            with_payload=True,
        )

        documents_with_scores: List[Tuple[Document, float]] = []
        for point in results.points:
            payload = dict(point.payload or {})
            page_content = payload.pop("page_content", "") or payload.get("content", "")
            doc = Document(page_content=page_content, metadata=payload)
            score = float(point.score or 0.0)
            documents_with_scores.append((doc, score))

        return documents_with_scores

    def hybrid_search_rrf(
        self,
        query_vector: List[float],
        query_text: str,
        limit: int = 15,
        dense_limit: Optional[int] = None,
        sparse_limit: Optional[int] = None,
        connection_id: Optional[str] = None,
        database_id: Optional[str] = None,
        user_id: Optional[str] = None,
        index_version: Optional[int] = None,
    ) -> List[Tuple[Document, float]]:
        """Qdrant Native Hybrid Search: Fuses dense semantic vector search and native BM25 search using Qdrant server-side RRF.

        Args:
            query_vector: 1024-dimensional query embedding vector from Cohere.
            query_text: Natural language query string for Qdrant server-side BM25 ranking.
            limit: Maximum fused candidates to retrieve.
            dense_limit: Candidate ceiling for dense vector prefetch.
            sparse_limit: Candidate ceiling for BM25 text prefetch.
            connection_id: Optional connection ID filter to prevent cross-tenant leakage.
            database_id: Optional database ID filter.
            user_id: Optional user ID filter.
            index_version: Optional indexing version filter.

        Returns:
            List[Tuple[Document, float]]: Retrieved LangChain Documents ordered by Qdrant native RRF score.
        """
        must_conditions: List[models.FieldCondition] = []
        target_db = database_id or connection_id
        if target_db:
            must_conditions.append(
                models.FieldCondition(
                    key="connection_id",
                    match=models.MatchValue(value=target_db),
                )
            )
        if user_id:
            must_conditions.append(
                models.FieldCondition(
                    key="user_id",
                    match=models.MatchValue(value=user_id),
                )
            )
        if index_version is not None:
            must_conditions.append(
                models.FieldCondition(
                    key="index_version",
                    match=models.MatchValue(value=int(index_version)),
                )
            )

        query_filter = models.Filter(must=must_conditions) if must_conditions else None
        d_limit = dense_limit or self.config.dense_limit
        s_limit = sparse_limit or self.config.sparse_limit
        clean_query = query_text.strip() or " "

        results = self.client.query_points(
            collection_name=self.collection_name,
            prefetch=[
                models.Prefetch(
                    query=query_vector,
                    filter=query_filter,
                    limit=d_limit,
                ),
                models.Prefetch(
                    query=models.TextQuery(text=clean_query),
                    using="page_content",
                    filter=query_filter,
                    limit=s_limit,
                ),
            ],
            query=models.FusionQuery(fusion=models.Fusion.RRF),
            query_filter=query_filter,
            limit=limit,
            with_payload=True,
        )

        documents_with_scores: List[Tuple[Document, float]] = []
        for point in results.points:
            payload = dict(point.payload or {})
            page_content = payload.pop("page_content", "") or payload.get("content", "")
            doc = Document(page_content=page_content, metadata=payload)
            score = float(point.score or 0.0)
            documents_with_scores.append((doc, score))

        return documents_with_scores

    def delete_by_user(self, user_id: str) -> None:
        """Purge all indexed schema chunks belonging to a specific user (e.g. on JWT expiration).

        Guarantees that other users' documents remain completely untouched.

        Args:
            user_id: Authenticated user identity whose documents should be deleted.
        """
        if not user_id:
            raise ValueError("user_id must be provided to delete user documents.")

        must: List[models.FieldCondition] = [
            models.FieldCondition(
                key="user_id",
                match=models.MatchValue(value=user_id),
            )
        ]
        self._with_retry(
            lambda: self.client.delete(
                collection_name=self.collection_name,
                points_selector=models.Filter(must=must),
                wait=True,
            )
        )

    def delete_by_connection(
        self,
        connection_id: str,
        user_id: str,
        index_version: Optional[int] = None,
    ) -> None:
        """Purge indexed schema chunks belonging to a specific user and connection.

        Requires BOTH user_id and connection_id to prevent cross-tenant/cross-user deletion.
        Never allows deleting by connection_id alone.

        Args:
            connection_id: Connection/database identifier.
            user_id: Authenticated user identifier.
            index_version: Optional version to restrict deletion to.
        """
        if not user_id or not connection_id:
            raise ValueError(
                "Both 'user_id' and 'connection_id' are strictly required to delete connection documents."
            )

        must: List[models.FieldCondition] = [
            models.FieldCondition(
                key="user_id",
                match=models.MatchValue(value=user_id),
            ),
            models.FieldCondition(
                key="connection_id",
                match=models.MatchValue(value=connection_id),
            ),
        ]
        if index_version is not None:
            must.append(
                models.FieldCondition(
                    key="index_version",
                    match=models.MatchValue(value=int(index_version)),
                )
            )

        self._with_retry(
            lambda: self.client.delete(
                collection_name=self.collection_name,
                points_selector=models.Filter(must=must),
                wait=True,
            )
        )

    def delete_connection_old_versions(
        self,
        connection_id: str,
        user_id: str,
        keep_version: int,
    ) -> None:
        """Delete all previous version schema chunks for (user_id, connection_id) except keep_version.

        Args:
            connection_id: Connection/database identifier.
            user_id: Authenticated user identifier.
            keep_version: Active version to preserve.
        """
        if not user_id or not connection_id:
            raise ValueError("Both 'user_id' and 'connection_id' are required.")

        must: List[models.FieldCondition] = [
            models.FieldCondition(
                key="user_id",
                match=models.MatchValue(value=user_id),
            ),
            models.FieldCondition(
                key="connection_id",
                match=models.MatchValue(value=connection_id),
            ),
        ]
        must_not: List[models.FieldCondition] = [
            models.FieldCondition(
                key="index_version",
                match=models.MatchValue(value=int(keep_version)),
            )
        ]
        self.client.delete(
            collection_name=self.collection_name,
            points_selector=models.Filter(must=must, must_not=must_not),
            wait=True,
        )

    def delete_by_database(self, database_id: str, user_id: str) -> None:
        """Purge all indexed schema chunks belonging to a database and user for idempotent re-indexing.

        Alias for delete_by_connection.
        """
        self.delete_by_connection(connection_id=database_id, user_id=user_id)

    def count_documents(
        self,
        user_id: Optional[str] = None,
        connection_id: Optional[str] = None,
        index_version: Optional[int] = None,
    ) -> int:
        """Count documents in Qdrant matching given isolation filters."""
        must_conditions: List[models.FieldCondition] = []
        if user_id:
            must_conditions.append(
                models.FieldCondition(key="user_id", match=models.MatchValue(value=str(user_id)))
            )
        if connection_id:
            must_conditions.append(
                models.FieldCondition(key="connection_id", match=models.MatchValue(value=str(connection_id)))
            )
        if index_version is not None:
            must_conditions.append(
                models.FieldCondition(key="index_version", match=models.MatchValue(value=int(index_version)))
            )

        q_filter = models.Filter(must=must_conditions) if must_conditions else None
        res = self.client.count(
            collection_name=self.collection_name,
            count_filter=q_filter,
            exact=True,
        )
        return int(res.count)

    def get_documents(
        self,
        user_id: Optional[str] = None,
        connection_id: Optional[str] = None,
        index_version: Optional[int] = None,
        limit: int = 100,
    ) -> List[Dict[str, Any]]:
        """Retrieve point payloads matching isolation filters."""
        must_conditions: List[models.FieldCondition] = []
        if user_id:
            must_conditions.append(
                models.FieldCondition(key="user_id", match=models.MatchValue(value=str(user_id)))
            )
        if connection_id:
            must_conditions.append(
                models.FieldCondition(key="connection_id", match=models.MatchValue(value=str(connection_id)))
            )
        if index_version is not None:
            must_conditions.append(
                models.FieldCondition(key="index_version", match=models.MatchValue(value=int(index_version)))
            )

        q_filter = models.Filter(must=must_conditions) if must_conditions else None
        points, _ = self.client.scroll(
            collection_name=self.collection_name,
            scroll_filter=q_filter,
            limit=limit,
            with_payload=True,
            with_vectors=False,
        )
        return [dict(p.payload or {}) for p in points]


import threading

_shared_vector_store: Optional[QdrantVectorStore] = None
_vector_store_lock = threading.Lock()


def get_vector_store(config: Optional[RAGConfig] = None) -> QdrantVectorStore:
    """Retrieve or create the shared QdrantVectorStore singleton."""
    global _shared_vector_store
    with _vector_store_lock:
        if _shared_vector_store is None:
            _shared_vector_store = QdrantVectorStore(config=config)
        return _shared_vector_store



