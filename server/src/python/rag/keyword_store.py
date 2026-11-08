"""BM25 Inverted Index Component (T8) & Keyword Search (T6).

Implements sparse lexical keyword search using BM25Okapi with database-aware
tokenization (preserving SQL identifiers, snake_case, and table column names).
"""

import re
from typing import Any, Dict, List, Optional, Set, Tuple
from langchain_core.documents import Document
from rank_bm25 import BM25Okapi


def tokenize_sql_text(text: str) -> List[str]:
    """Tokenize schema text into lowercase keywords, splitting snake_case and dot notation.

    Example:
        'SELECT orders.customer_id' -> ['select', 'orders', 'customer_id', 'customer', 'id']

    Args:
        text: Input schema text or user query.

    Returns:
        List[str]: Clean list of alphanumeric keyword tokens.
    """
    raw_tokens = re.findall(r"[A-Za-z0-9_]+", text.lower())
    expanded_tokens: List[str] = []

    for token in raw_tokens:
        expanded_tokens.append(token)
        # Expand snake_case identifiers into constituent sub-tokens
        if "_" in token:
            sub_tokens = [s for s in token.split("_") if len(s) > 1]
            expanded_tokens.extend(sub_tokens)

    return expanded_tokens


class BM25KeywordStore:
    """Manages an in-memory BM25 inverted index for fast keyword schema retrieval."""

    def __init__(self) -> None:
        self._documents: List[Document] = []
        self._tokenized_corpus: List[List[str]] = []
        self._bm25: Optional[BM25Okapi] = None
        self._doc_ids: Set[str] = set()

    def add_documents(self, documents: List[Document]) -> None:
        """Add new schema documents and rebuild the BM25 inverted index.

        Args:
            documents: List of LangChain Document instances.
        """
        for doc in documents:
            doc_id = doc.metadata.get("doc_id") or str(hash(doc.page_content))
            if doc_id in self._doc_ids:
                # Replace existing document with identical doc_id
                idx = next((i for i, d in enumerate(self._documents) if d.metadata.get("doc_id") == doc_id), None)
                if idx is not None:
                    self._documents[idx] = doc
                    self._tokenized_corpus[idx] = tokenize_sql_text(doc.page_content)
                continue

            self._doc_ids.add(doc_id)
            self._documents.append(doc)
            self._tokenized_corpus.append(tokenize_sql_text(doc.page_content))

        if self._tokenized_corpus:
            self._bm25 = BM25Okapi(self._tokenized_corpus)

    def search(
        self,
        query: str,
        limit: int = 15,
        connection_id: Optional[str] = None,
        user_id: Optional[str] = None,
    ) -> List[Tuple[Document, float]]:
        """Keyword Search (T6): Rank indexed documents using BM25 scoring.

        Args:
            query: Natural language search query or SQL snippet.
            limit: Maximum candidate documents to return.
            connection_id: Optional connection ID filter.
            user_id: Optional user ID filter.

        Returns:
            List[Tuple[Document, float]]: Retrieved LangChain Documents with BM25 scores.
        """
        if not self._bm25 or not self._documents:
            return []

        query_tokens = tokenize_sql_text(query)
        if not query_tokens:
            return []

        # Compute raw BM25 scores for all documents in the corpus
        scores = self._bm25.get_scores(query_tokens)

        # Apply multi-tenant metadata filters
        candidates: List[Tuple[Document, float]] = []
        for doc, score in zip(self._documents, scores):
            if score <= 0.0:
                continue

            # Connection isolation filter
            if connection_id and doc.metadata.get("connection_id") != connection_id:
                continue
            # User isolation filter
            if user_id and doc.metadata.get("user_id") != user_id:
                continue

            candidates.append((doc, float(score)))

        # Sort descending by BM25 score
        candidates.sort(key=lambda x: x[1], reverse=True)
        return candidates[:limit]

    def clear(self) -> None:
        """Clear all indexed documents and reset the BM25 index."""
        self._documents.clear()
        self._tokenized_corpus.clear()
        self._doc_ids.clear()
        self._bm25 = None

