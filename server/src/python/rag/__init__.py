"""AskDB Hybrid RAG Package.

Provides schema ingestion, Qdrant native hybrid retrieval (Dense Semantic Search +
Qdrant Server-Side BM25 Full-Text Search fused with Qdrant Native RRF),
and Cohere Cross-Encoder Reranking to deliver verified database schema context
to the LangGraph ReAct agent.
"""

from .config import RAGConfig, get_rag_config
from .embeddings import CohereEmbeddings
from .pipeline import AskDBRAGPipeline
from .reranker import CohereReranker
from .retriever import AskDBHybridRetriever, format_schema_context, retrieve_schema
from .schema_chunker import SchemaChunker
from .schema_ingestion import (
    extract_schema_with_mcp,
    get_active_version,
    ingest_database_schema,
    reindex_database_schema,
    set_active_version,
)
from .vector_store import QdrantVectorStore

__all__ = [
    "RAGConfig",
    "get_rag_config",
    "CohereEmbeddings",
    "AskDBRAGPipeline",
    "CohereReranker",
    "AskDBHybridRetriever",
    "format_schema_context",
    "retrieve_schema",
    "SchemaChunker",
    "QdrantVectorStore",
    "extract_schema_with_mcp",
    "ingest_database_schema",
    "reindex_database_schema",
    "get_active_version",
    "set_active_version",
]
