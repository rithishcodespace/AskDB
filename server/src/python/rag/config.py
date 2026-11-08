"""Configuration settings for AskDB Hybrid RAG System.

Centralizes configuration for Cohere embeddings & reranking, Qdrant vector database,
BM25 keyword search, and Reciprocal Rank Fusion (RRF).
"""

import os
from dataclasses import dataclass
from typing import Optional
from dotenv import load_dotenv

# Automatically load environment variables from project .env
_CURRENT_DIR = os.path.dirname(os.path.abspath(__file__))
_SERVER_DIR = os.path.dirname(os.path.dirname(os.path.dirname(_CURRENT_DIR)))
_ENV_PATH = os.path.join(_SERVER_DIR, ".env")
if os.path.exists(_ENV_PATH):
    load_dotenv(_ENV_PATH)
else:
    load_dotenv()


@dataclass(frozen=True)
class RAGConfig:
    """Immutable configuration container for the RAG pipeline."""

    # Cohere API Configuration
    cohere_api_key: str
    cohere_embedding_model: str = "embed-english-v3.0"
    cohere_embedding_dim: int = 1024
    cohere_rerank_model: str = "rerank-v3.5"

    # Qdrant Vector DB Configuration
    qdrant_url: Optional[str] = None
    qdrant_api_key: Optional[str] = None
    qdrant_collection_name: str = "askdb_schema"
    use_in_memory_qdrant: bool = False

    # Hybrid Retrieval & RRF Tuning Parameters
    dense_limit: int = 15          # Top-K candidate documents from Vector Search
    sparse_limit: int = 15         # Top-K candidate documents from BM25 Search
    rrf_k: int = 60                # Reciprocal Rank Fusion smoothing constant
    rerank_top_n: int = 5          # Final number of documents after cross-encoder reranking


def get_rag_config(
    cohere_api_key: Optional[str] = None,
    qdrant_url: Optional[str] = None,
    qdrant_api_key: Optional[str] = None,
    collection_name: Optional[str] = None,
    use_in_memory_qdrant: Optional[bool] = None,
) -> RAGConfig:
    """Resolve and validate RAG configuration from arguments or environment variables.

    Args:
        cohere_api_key: Optional explicit Cohere API key.
        qdrant_url: Optional explicit Qdrant endpoint URL.
        qdrant_api_key: Optional explicit Qdrant API key.
        collection_name: Optional custom Qdrant collection name.
        use_in_memory_qdrant: If True, forces local in-memory Qdrant instance.

    Returns:
        RAGConfig: Fully configured RAG parameters.
    """
    resolved_cohere_key = cohere_api_key or os.getenv("COHERE_API_KEY") or ""
    resolved_qdrant_url = qdrant_url or os.getenv("QDRANT_CLUSTER_END_POINT") or os.getenv("QDRANT_URL")
    resolved_qdrant_key = qdrant_api_key or os.getenv("QDRANT_API_KEY")
    resolved_collection = collection_name or os.getenv("QDRANT_COLLECTION_NAME") or "askdb_schema"

    # Determine in-memory mode: True if explicitly requested or if no Qdrant URL provided
    in_memory = False
    if use_in_memory_qdrant is not None:
        in_memory = use_in_memory_qdrant
    elif not resolved_qdrant_url:
        in_memory = True

    return RAGConfig(
        cohere_api_key=resolved_cohere_key,
        cohere_embedding_model=os.getenv("COHERE_EMBEDDING_MODEL", "embed-english-v3.0"),
        cohere_embedding_dim=int(os.getenv("COHERE_EMBEDDING_DIM", "1024")),
        cohere_rerank_model=os.getenv("COHERE_RERANK_MODEL", "rerank-v3.5"),
        qdrant_url=resolved_qdrant_url,
        qdrant_api_key=resolved_qdrant_key,
        qdrant_collection_name=resolved_collection,
        use_in_memory_qdrant=in_memory,
        dense_limit=int(os.getenv("RAG_DENSE_LIMIT", "15")),
        sparse_limit=int(os.getenv("RAG_SPARSE_LIMIT", "15")),
        rrf_k=int(os.getenv("RAG_RRF_K", "60")),
        rerank_top_n=int(os.getenv("RAG_RERANK_TOP_N", "5")),
    )

