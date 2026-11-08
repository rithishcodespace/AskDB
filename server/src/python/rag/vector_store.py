"""Vector Database Component (T7) & Semantic Search (T5).

Connects to Qdrant Vector Database (Cloud or in-memory) to index schema embeddings
and perform cosine similarity semantic searches.
"""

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
                timeout=20,
            )

        self._ensure_collection()

    def _ensure_collection(self) -> None:
        """Create Qdrant collection with Cosine similarity if it does not already exist."""
        try:
            collections = self.client.get_collections().collections
            exists = any(c.name == self.collection_name for c in collections)
            if not exists:
                self.client.create_collection(
                    collection_name=self.collection_name,
                    vectors_config=models.VectorParams(
                        size=self.dimension,
                        distance=models.Distance.COSINE,
                    ),
                )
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
            raw_id = doc.metadata.get("doc_id") or f"{doc.metadata.get('table_name')}:{uuid.uuid4()}"
            point_id = self._to_uuid(raw_id)
            point_ids.append(point_id)

            payload: Dict[str, Any] = {
                "page_content": doc.page_content,
                **doc.metadata,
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
        user_id: Optional[str] = None,
    ) -> List[Tuple[Document, float]]:
        """Semantic Search (T5): Find top-K most semantically similar schema chunks.

        Args:
            query_vector: 1024-dimensional query embedding vector from Cohere.
            limit: Maximum candidate chunks to retrieve.
            connection_id: Optional connection ID filter to prevent cross-tenant leakage.
            user_id: Optional user ID filter.

        Returns:
            List[Tuple[Document, float]]: Retrieved LangChain Documents with cosine similarity scores.
        """
        must_conditions: List[models.FieldCondition] = []
        if connection_id:
            must_conditions.append(
                models.FieldCondition(
                    key="connection_id",
                    match=models.MatchValue(value=connection_id),
                )
            )
        if user_id:
            must_conditions.append(
                models.FieldCondition(
                    key="user_id",
                    match=models.MatchValue(value=user_id),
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
            page_content = payload.pop("page_content", "")
            doc = Document(page_content=page_content, metadata=payload)
            score = float(point.score or 0.0)
            documents_with_scores.append((doc, score))

        return documents_with_scores

    def delete_by_connection(self, connection_id: str) -> None:
        """Purge all indexed schema chunks belonging to a database connection."""
        self.client.delete(
            collection_name=self.collection_name,
            points_selector=models.Filter(
                must=[
                    models.FieldCondition(
                        key="connection_id",
                        match=models.MatchValue(value=connection_id),
                    )
                ]
            ),
            wait=True,
        )

