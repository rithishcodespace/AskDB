"""Hybrid Retrieval Engine (T5, T6, T9, T10).

Combines Qdrant semantic vector search and BM25 sparse keyword search using
Reciprocal Rank Fusion (RRF), followed by Cohere Cross-Encoder reranking.
Exposes a LangChain-compatible BaseRetriever for LangGraph ReAct agent integration.
"""

from typing import Any, Dict, List, Optional, Tuple
from langchain_core.callbacks import CallbackManagerForRetrieverRun
from langchain_core.documents import Document
from langchain_core.retrievers import BaseRetriever
from pydantic import Field

from .config import RAGConfig, get_rag_config
from .embeddings import CohereEmbeddings
from .keyword_store import BM25KeywordStore
from .reranker import CohereReranker
from .vector_store import QdrantVectorStore


def reciprocal_rank_fusion(
    dense_results: List[Tuple[Document, float]],
    sparse_results: List[Tuple[Document, float]],
    k: int = 60,
    top_candidates: int = 20,
) -> List[Document]:
    """Fuse dense vector rankings and sparse BM25 rankings using Reciprocal Rank Fusion (T9).

    RRF Score formula:
        RRF(d) = sum(1 / (k + rank_i(d))) for all rankings where d appears.

    Args:
        dense_results: Ranked list of (Document, score) from Qdrant vector search.
        sparse_results: Ranked list of (Document, score) from BM25 keyword search.
        k: Smoothing constant (default 60, per standard information retrieval benchmarks).
        top_candidates: Maximum number of merged documents to pass to cross-encoder reranker.

    Returns:
        List[Document]: Deduplicated, fused candidate documents ordered by combined RRF score.
    """
    rrf_scores: Dict[str, float] = {}
    doc_registry: Dict[str, Document] = {}

    def _get_key(doc: Document) -> str:
        return doc.metadata.get("doc_id") or doc.page_content.strip()

    # 1. Score dense semantic search rankings
    for rank, (doc, _) in enumerate(dense_results, start=1):
        key = _get_key(doc)
        doc_registry[key] = doc
        rrf_scores[key] = rrf_scores.get(key, 0.0) + (1.0 / (k + rank))

    # 2. Score sparse BM25 keyword search rankings
    for rank, (doc, _) in enumerate(sparse_results, start=1):
        key = _get_key(doc)
        doc_registry[key] = doc
        rrf_scores[key] = rrf_scores.get(key, 0.0) + (1.0 / (k + rank))

    # 3. Sort candidates by aggregated RRF score descending
    sorted_keys = sorted(rrf_scores.keys(), key=lambda x: rrf_scores[x], reverse=True)
    return [doc_registry[key] for key in sorted_keys[:top_candidates]]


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
        table_name = doc.metadata.get("table_name")
        chunk_type = doc.metadata.get("chunk_type", "schema")
        header = f"#### [{idx}] {table_name} ({chunk_type})" if table_name else f"#### [{idx}] Schema Information"
        parts.append(header)
        parts.append(doc.page_content)
        parts.append("")  # blank separator

    return "\n".join(parts)


class AskDBHybridRetriever(BaseRetriever):
    """LangChain-compatible hybrid retriever combining Qdrant, BM25, RRF, and Cohere Rerank."""

    vector_store: QdrantVectorStore = Field(default_factory=QdrantVectorStore)
    keyword_store: BM25KeywordStore = Field(default_factory=BM25KeywordStore)
    embeddings: CohereEmbeddings = Field(default_factory=CohereEmbeddings)
    reranker: CohereReranker = Field(default_factory=CohereReranker)
    config: RAGConfig = Field(default_factory=get_rag_config)

    connection_id: Optional[str] = None
    user_id: Optional[str] = None
    top_k: int = 5

    class Config:
        arbitrary_types_allowed = True

    def _get_relevant_documents(
        self,
        query: str,
        *,
        run_manager: Optional[CallbackManagerForRetrieverRun] = None,
    ) -> List[Document]:
        """Execute hybrid search pipeline: Dense + Sparse -> RRF -> Cohere Rerank."""
        # 1. T5: Semantic Search via Cohere Embedding + Qdrant
        query_vector = self.embeddings.embed_query(query)
        dense_results = self.vector_store.search(
            query_vector=query_vector,
            limit=self.config.dense_limit,
            connection_id=self.connection_id,
            user_id=self.user_id,
        )

        # 2. T6: Keyword Search via BM25 Inverted Index
        sparse_results = self.keyword_store.search(
            query=query,
            limit=self.config.sparse_limit,
            connection_id=self.connection_id,
            user_id=self.user_id,
        )

        # 3. T9: Reciprocal Rank Fusion (RRF)
        fused_candidates = reciprocal_rank_fusion(
            dense_results=dense_results,
            sparse_results=sparse_results,
            k=self.config.rrf_k,
            top_candidates=max(self.config.dense_limit, self.config.sparse_limit),
        )

        if not fused_candidates:
            return []

        # 4. T10: Cross-Encoder Reranker via Cohere Rerank
        reranked_results = self.reranker.rerank(
            query=query,
            documents=fused_candidates,
            top_n=self.top_k,
        )

        # Return final reranked Document list
        return [doc for doc, _ in reranked_results]

    def get_schema_context(self, query: str) -> str:
        """Retrieve relevant schema documents and format as markdown for LLM prompt context."""
        docs = self._get_relevant_documents(query)
        return format_schema_context(docs)

