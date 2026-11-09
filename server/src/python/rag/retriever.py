"""Hybrid Retrieval Engine using Qdrant Native Hybrid Search & Cohere Reranking.

Fuses Qdrant dense vector search and Qdrant server-side BM25 search using
Qdrant's native Reciprocal Rank Fusion (RRF), followed by Cohere Cross-Encoder reranking.
Exposes a LangChain-compatible BaseRetriever for LangGraph ReAct agent integration.
"""

import logging
from typing import Any, Dict, List, Optional, Tuple
from langchain_core.callbacks import CallbackManagerForRetrieverRun
from langchain_core.documents import Document
from langchain_core.retrievers import BaseRetriever
from pydantic import Field

from .config import RAGConfig, get_rag_config
from .embeddings import CohereEmbeddings
from .reranker import CohereReranker
from .vector_store import QdrantVectorStore, get_vector_store

logger = logging.getLogger(__name__)


def format_schema_context(documents: List[Document]) -> str:
    """Format retrieved schema documents into clean markdown context for LangGraph ReAct agents.

    Args:
        documents: Final reranked schema documents.

    Returns:
        str: Formatted markdown schema context block.
    """
    if not documents:
        return "No specific database schema documentation found for this query."

    parts: List[str] = [
        "### Relevant Database Schema Context\n",
        "Use the following verified schema definitions to formulate safe, accurate SQL queries:\n",
    ]

    for idx, doc in enumerate(documents, start=1):
        meta = doc.metadata or {}
        table_name = meta.get("table_name")
        chunk_type = meta.get("document_type") or meta.get("chunk_type", "table_schema")
        header = f"#### [{idx}] {table_name} ({chunk_type})" if table_name else f"#### [{idx}] Schema Information"
        parts.append(header)
        parts.append(doc.page_content)
        parts.append("")  # blank separator

    return "\n".join(parts)


class AskDBHybridRetriever(BaseRetriever):
    """LangChain-compatible hybrid retriever combining Qdrant Native RRF and Cohere Rerank."""

    vector_store: QdrantVectorStore = Field(default_factory=get_vector_store)
    embeddings: CohereEmbeddings = Field(default_factory=CohereEmbeddings)
    reranker: CohereReranker = Field(default_factory=CohereReranker)
    config: RAGConfig = Field(default_factory=get_rag_config)

    connection_id: Optional[str] = None
    database_id: Optional[str] = None
    user_id: Optional[str] = None
    index_version: Optional[int] = None
    top_k: int = 5

    class Config:
        arbitrary_types_allowed = True

    def retrieve_with_scores(self, query: str) -> List[Tuple[Document, float]]:
        """Execute hybrid search pipeline and return documents paired with relevance scores."""
        target_db = self.database_id or self.connection_id
        resolved_version = self.index_version
        if resolved_version is None and self.user_id and target_db:
            try:
                from .schema_ingestion import get_active_version
                resolved_version = get_active_version(str(self.user_id), str(target_db), store=self.vector_store)
            except Exception as e:
                logger.warning(f"Could not resolve active version: {e}")

        # 1. Generate dense query vector via Cohere with fallback
        try:
            query_vector = self.embeddings.embed_query(query)
        except Exception as exc:
            logger.warning(f"Dense vector generation failed in retriever: {exc}")
            query_vector = [0.0] * 1024

        # 2. Perform Qdrant Native Hybrid Search (Dense + Server-side BM25 fused with Native RRF)
        fused_results: List[Tuple[Document, float]] = []
        try:
            fused_results = self.vector_store.hybrid_search_rrf(
                query_vector=query_vector,
                query_text=query,
                limit=max(self.config.dense_limit, self.config.sparse_limit),
                connection_id=self.connection_id,
                database_id=target_db,
                user_id=self.user_id,
                index_version=resolved_version,
            )
        except Exception as exc:
            logger.warning(f"Qdrant native hybrid search failed: {exc}")

        # Fallback: if hybrid search yielded nothing, query stored points via scroll
        if not fused_results:
            try:
                payloads = self.vector_store.get_documents(
                    user_id=self.user_id,
                    connection_id=target_db,
                    index_version=resolved_version,
                    limit=self.top_k,
                )
                for p in payloads:
                    content = p.get("content") or p.get("page_content") or ""
                    doc = Document(page_content=content, metadata=p)
                    fused_results.append((doc, 0.5))
            except Exception as exc:
                logger.warning(f"Fallback scroll search failed: {exc}")

        if not fused_results:
            return []

        fused_candidates = [doc for doc, _ in fused_results]

        # 3. Cross-Encoder Reranker via Cohere Rerank
        try:
            reranked_results = self.reranker.rerank(
                query=query,
                documents=fused_candidates,
                top_n=self.top_k,
            )
            return reranked_results
        except Exception as exc:
            logger.warning(f"Cohere rerank failed, returning raw candidates: {exc}")
            return [(doc, score) for doc, score in fused_results[:self.top_k]]

    def _get_relevant_documents(
        self,
        query: str,
        *,
        run_manager: Optional[CallbackManagerForRetrieverRun] = None,
    ) -> List[Document]:
        """Execute hybrid search pipeline: Qdrant Native BM25 + Dense -> Qdrant Native RRF -> Cohere Rerank."""
        results = self.retrieve_with_scores(query)
        return [doc for doc, _ in results]

    def get_schema_context(self, query: str) -> str:
        """Retrieve relevant schema documents and format as markdown for LLM prompt context."""
        docs = self._get_relevant_documents(query)
        return format_schema_context(docs)


def retrieve_schema(
    query: str,
    user_id: Optional[str] = None,
    connection_id: Optional[str] = None,
    database_id: Optional[str] = None,
    index_version: Optional[int] = None,
    top_k: int = 5,
) -> Dict[str, Any]:
    """Retrieve relevant schema documents from Qdrant using hybrid search and Cohere reranker.

    Args:
        query: Natural language question or SQL prompt.
        user_id: Optional user ID for tenant isolation.
        connection_id: Optional connection ID filter.
        database_id: Optional database ID filter (alias for connection_id).
        index_version: Optional active index version.
        top_k: Number of schema chunks to retrieve.

    Returns:
        Dict[str, Any] containing query, documents, scores, schema_context, and metadata.
    """
    target_db = database_id or connection_id
    retriever = AskDBHybridRetriever(
        user_id=str(user_id) if user_id is not None else None,
        connection_id=str(target_db) if target_db is not None else None,
        database_id=str(target_db) if target_db is not None else None,
        index_version=int(index_version) if index_version is not None else None,
        top_k=top_k,
    )
    results_with_scores = retriever.retrieve_with_scores(query)
    documents = [doc for doc, _ in results_with_scores]
    scores = [score for _, score in results_with_scores]
    schema_context = format_schema_context(documents)

    serialized_docs = []
    for doc, score in results_with_scores:
        meta = dict(doc.metadata or {})
        serialized_docs.append({
            "content": doc.page_content,
            "page_content": doc.page_content,
            "table_name": meta.get("table_name"),
            "document_type": meta.get("document_type") or meta.get("chunk_type", "table_schema"),
            "user_id": meta.get("user_id"),
            "connection_id": meta.get("connection_id"),
            "database_id": meta.get("database_id"),
            "index_version": meta.get("index_version"),
            "score": round(float(score), 4),
            "metadata": meta,
        })

    return {
        "query": query,
        "user_id": user_id,
        "connection_id": target_db,
        "index_version": retriever.index_version,
        "documents": serialized_docs,
        "scores": [round(float(s), 4) for s in scores],
        "schema_context": schema_context,
        "count": len(serialized_docs),
    }
