"""Embedding Generation Component (T4).

Generates high-dimensional vector representations using Cohere's official embed API
(embed-english-v3.0), utilizing asymmetric embedding types (search_document vs search_query).
"""

from typing import List, Optional
import cohere
from .config import RAGConfig, get_rag_config


class CohereEmbeddings:
    """Wrapper for Cohere's official embedding models adhering to search_document / search_query standards."""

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
                "Cohere API key is missing. Please set COHERE_API_KEY in your environment or .env file."
            )
        self.model = model or self.config.cohere_embedding_model
        self.client = cohere.ClientV2(api_key=self.api_key)
        self.batch_size = 96  # Cohere API per-call batch ceiling

    def embed_documents(self, texts: List[str]) -> List[List[float]]:
        """Generate embeddings for database schema documentation chunks.

        Uses input_type='search_document' as mandated by Cohere v3 embedding models.

        Args:
            texts: List of text strings to embed.

        Returns:
            List[List[float]]: 1024-dimensional embedding vectors for each text.
        """
        if not texts:
            return []

        all_embeddings: List[List[float]] = []

        # Process in batches of 96
        for i in range(0, len(texts), self.batch_size):
            batch = texts[i : i + self.batch_size]
            # Replace empty strings with a single space to avoid API validation errors
            clean_batch = [t if t.strip() else " " for t in batch]

            response = self.client.embed(
                texts=clean_batch,
                model=self.model,
                input_type="search_document",
                embedding_types=["float"],
            )

            # Extract float embeddings
            float_embeddings = getattr(response.embeddings, "float", None)
            if float_embeddings is not None:
                all_embeddings.extend(float_embeddings)
            elif isinstance(response.embeddings, list):
                all_embeddings.extend(response.embeddings)
            else:
                raise RuntimeError("Unexpected response structure from Cohere embed API.")

        return all_embeddings

    def embed_query(self, query: str) -> List[float]:
        """Generate an embedding vector for a natural language user query.

        Uses input_type='search_query' for asymmetric semantic search.

        Args:
            query: The natural language search query.

        Returns:
            List[float]: 1024-dimensional query embedding vector.
        """
        clean_query = query.strip() or " "
        response = self.client.embed(
            texts=[clean_query],
            model=self.model,
            input_type="search_query",
            embedding_types=["float"],
        )

        float_embeddings = getattr(response.embeddings, "float", None)
        if float_embeddings is not None:
            return float_embeddings[0]
        elif isinstance(response.embeddings, list):
            return response.embeddings[0]
        else:
            raise RuntimeError("Unexpected response structure from Cohere embed API.")

