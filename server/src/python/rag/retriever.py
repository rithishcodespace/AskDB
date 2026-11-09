"""Hybrid Retrieval Engine using Qdrant Native Hybrid Search & Cohere Reranking.

Fuses Qdrant dense vector search and Qdrant server-side BM25 search using
Qdrant's native Reciprocal Rank Fusion (RRF), followed by Cohere Cross-Encoder reranking.
Exposes a LangChain-compatible BaseRetriever for LangGraph ReAct agent integration.
"""

from typing import List, Optional, Tuple
from langchain_core.callbacks import CallbackManagerForRetrieverRun
from langchain_core.documents import Document
from langchain_core.retrievers import BaseRetriever
from pydantic import Field

from .config import RAGConfig, get_rag_config
from .embeddings import CohereEmbeddings
from .reranker import CohereReranker
from .vector_store import QdrantVectorStore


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
    """LangChain-compatible hybrid retriever combining Qdrant Native RRF and Cohere Rerank."""

    vector_store: QdrantVectorStore = Field(default_factory=QdrantVectorStore)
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

    def _get_relevant_documents(
        self,
        query: str,
        *,
        run_manager: Optional[CallbackManagerForRetrieverRun] = None,
    ) -> List[Document]:
        """Execute hybrid search pipeline: Qdrant Native BM25 + Dense -> Qdrant Native RRF -> Cohere Rerank."""
        # 1. Generate dense query vector via Cohere
        query_vector = self.embeddings.embed_query(query)

        target_db = self.database_id or self.connection_id
        resolved_version = self.index_version
        if resolved_version is None and self.user_id and target_db:
            from .schema_ingestion import get_active_version
            resolved_version = get_active_version(str(self.user_id), str(target_db), store=self.vector_store)

        # 2. Perform Qdrant Native Hybrid Search (Dense + Server-side BM25 fused with Native RRF)
        fused_results = self.vector_store.hybrid_search_rrf(
            query_vector=query_vector,
            query_text=query,
            limit=max(self.config.dense_limit, self.config.sparse_limit),
            connection_id=self.connection_id,
            database_id=target_db,
            user_id=self.user_id,
            index_version=resolved_version,
        )

        if not fused_results:
            return []

        fused_candidates = [doc for doc, _ in fused_results]

        # 3. Cross-Encoder Reranker via Cohere Rerank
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
