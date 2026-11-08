"""Cross-Encoder Reranker Component (T10).

Uses Cohere's official Rerank API (rerank-v3.5) to perform deep semantic cross-attention
reranking over the candidate schema documents produced by Reciprocal Rank Fusion.
"""

from typing import List, Optional, Tuple
import cohere
from langchain_core.documents import Document
from .config import RAGConfig, get_rag_config


class CohereReranker:
    """Reranks candidate schema chunks using Cohere's state-of-the-art Cross-Encoder model."""

    def __init__(
        self,
        config: Optional[RAGConfig] = None,
        api_key: Optional[str] = None,
        model: Optional[str] = None,
    ) -> None:
        self.config = config or get_rag_config(cohere_api_key=api_key)
        self.api_key = api_key or self.config.cohere_api_key
        if not self.api_key:
            raise ValueError(
                "Cohere API key is missing. Set COHERE_API_KEY in your environment or .env file."
            )
        self.model = model or self.config.cohere_rerank_model
        self.client = cohere.ClientV2(api_key=self.api_key)

    def rerank(
        self,
        query: str,
        documents: List[Document],
        top_n: int = 5,
    ) -> List[Tuple[Document, float]]:
        """Rerank candidate schema documents against the user's natural language question.

        Args:
            query: The user's natural language prompt.
            documents: Candidate documents retrieved from Reciprocal Rank Fusion (RRF).
            top_n: Number of most relevant documents to return.

        Returns:
            List[Tuple[Document, float]]: Top-N Documents ordered by cross-encoder relevance score (0.0 to 1.0).
        """
        if not documents:
            return []

        # If candidates are fewer than or equal to top_n and single doc, still run rerank for confidence score
        doc_contents = [doc.page_content for doc in documents]
        effective_top_n = min(top_n, len(documents))

        try:
            response = self.client.rerank(
                model=self.model,
                query=query,
                documents=doc_contents,
                top_n=effective_top_n,
            )

            reranked_results: List[Tuple[Document, float]] = []
            for item in response.results:
                original_doc = documents[item.index]
                score = float(item.relevance_score)
                reranked_results.append((original_doc, score))

            return reranked_results

        except Exception as exc:
            # Fallback: if external reranker API is unavailable, return candidates unranked
            return [(doc, 1.0 / (idx + 1)) for idx, doc in enumerate(documents[:top_n])]

