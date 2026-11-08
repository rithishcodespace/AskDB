"""AskDB Hybrid RAG System: Complete Pipeline Orchestrator.

Integrates the Schema Ingestion Pipeline (Chunking, Metadata, Cohere Embedding,
Qdrant Vector Store, BM25 Index) and Hybrid Retrieval Engine (Semantic Search,
Keyword Search, Reciprocal Rank Fusion, Cohere Cross-Encoder Reranker).
"""

from typing import Any, Dict, List, Optional
from langchain_core.documents import Document

from .config import RAGConfig, get_rag_config
from .embeddings import CohereEmbeddings
from .keyword_store import BM25KeywordStore
from .reranker import CohereReranker
from .retriever import AskDBHybridRetriever, format_schema_context, reciprocal_rank_fusion
from .schema_chunker import SchemaChunker
from .vector_store import QdrantVectorStore


class AskDBRAGPipeline:
    """End-to-end Hybrid RAG System for Database Schema Ingestion & Context Retrieval."""

    def __init__(
        self,
        config: Optional[RAGConfig] = None,
        cohere_api_key: Optional[str] = None,
        qdrant_url: Optional[str] = None,
        qdrant_api_key: Optional[str] = None,
        collection_name: Optional[str] = None,
        use_in_memory_qdrant: Optional[bool] = None,
    ) -> None:
        self.config = config or get_rag_config(
            cohere_api_key=cohere_api_key,
            qdrant_url=qdrant_url,
            qdrant_api_key=qdrant_api_key,
            collection_name=collection_name,
            use_in_memory_qdrant=use_in_memory_qdrant,
        )

        # 1. Pipeline Building Blocks
        self.chunker = SchemaChunker()
        self.embeddings = CohereEmbeddings(config=self.config)
        self.vector_store = QdrantVectorStore(config=self.config)
        self.keyword_store = BM25KeywordStore()
        self.reranker = CohereReranker(config=self.config)

    # ------------------------------------------------------------------
    # INGESTION PIPELINE (T1 -> T2 -> T3 -> T4 -> T7 & T8)
    # ------------------------------------------------------------------

    def ingest_documents(self, documents: List[Document]) -> Dict[str, Any]:
        """Ingest pre-chunked LangChain Documents into both Qdrant and BM25 stores.

        Args:
            documents: List of LangChain Document instances.

        Returns:
            Dict[str, Any]: Ingestion statistics.
        """
        if not documents:
            return {"success": True, "count": 0, "message": "No documents to ingest."}

        # 1. T4: Generate dense embeddings using Cohere (search_document)
        texts = [doc.page_content for doc in documents]
        embeddings = self.embeddings.embed_documents(texts)

        # 2. T7: Store in Qdrant Vector Database
        point_ids = self.vector_store.upsert_documents(documents, embeddings)

        # 3. T8: Store in BM25 Inverted Index
        self.keyword_store.add_documents(documents)

        return {
            "success": True,
            "count": len(documents),
            "point_ids": point_ids,
            "message": f"Successfully ingested {len(documents)} schema chunks.",
        }

    def ingest_schema(
        self,
        tables_data: List[Dict[str, Any]],
        relationships_data: Optional[List[Dict[str, Any]]] = None,
        connection_id: Optional[str] = None,
        user_id: Optional[str] = None,
    ) -> Dict[str, Any]:
        """Schema Ingestion: Preprocess schema metadata, chunk, extract metadata, and index.

        Flow:
            T1 (Schema Docs) -> T2 (Preprocessing & Chunking) ->
            T3 (Metadata Extraction) -> T4 (Cohere Embeddings) ->
            T7 (Qdrant Vector DB) & T8 (BM25 Inverted Index)

        Args:
            tables_data: List of table dictionaries from database inspection.
            relationships_data: Optional list of foreign key / join relationships.
            connection_id: Optional connection identifier for multi-tenant isolation.
            user_id: Optional authenticated user identifier.

        Returns:
            Dict[str, Any]: Ingestion execution details.
        """
        # T2 & T3: Preprocessing, Chunking, and Metadata Extraction
        chunks = self.chunker.chunk_database_schema(
            tables_data=tables_data,
            relationships_data=relationships_data,
            connection_id=connection_id,
            user_id=user_id,
        )

        res = self.ingest_documents(chunks)
        res["tables_count"] = len(tables_data)
        res["relationships_count"] = len(relationships_data or [])
        res["connection_id"] = connection_id
        return res

    def ingest_ddl(
        self,
        ddl_sql: Optional[str] = None,
        ddl: Optional[str] = None,
        connection_id: Optional[str] = None,
        user_id: Optional[str] = None,
    ) -> Dict[str, Any]:
        """Ingest raw SQL DDL statements (e.g. schema.sql) into the hybrid store."""
        raw_ddl = ddl_sql or ddl or ""
        chunks = self.chunker.chunk_ddl_text(
            ddl_sql=raw_ddl,
            connection_id=connection_id,
            user_id=user_id,
        )
        return self.ingest_documents(chunks)

    # ------------------------------------------------------------------
    # HYBRID RETRIEVAL ENGINE (T5 & T6 -> T7 & T8 -> T9 -> T10 -> Context)
    # ------------------------------------------------------------------

    def retrieve(
        self,
        query: str,
        connection_id: Optional[str] = None,
        user_id: Optional[str] = None,
        top_k: Optional[int] = None,
        top_n: Optional[int] = None,
    ) -> Dict[str, Any]:
        """Hybrid Retrieval: Dense Vector Search + BM25 Keyword Search -> RRF -> Cohere Rerank.

        Flow:
            T5 (Semantic Search on Qdrant) + T6 (Keyword Search on BM25) ->
            T9 (Reciprocal Rank Fusion) ->
            T10 (Cohere Cross-Encoder Reranker) ->
            Relevant Schema Context string for LangGraph ReAct Agent.

        Args:
            query: Natural language question (e.g. "Find employee salaries by department").
            connection_id: Optional tenant connection ID filter.
            user_id: Optional user ID filter.
            top_k: Number of schema chunks to retrieve (defaults to config rerank_top_n).
            top_n: Alias for top_k.

        Returns:
            Dict[str, Any]: Containing ranked Documents, formatted markdown context, and match metrics.
        """
        k_val = top_k or top_n or self.config.rerank_top_n

        # 1. T5: Semantic Vector Search
        query_vector = self.embeddings.embed_query(query)
        dense_results = self.vector_store.search(
            query_vector=query_vector,
            limit=self.config.dense_limit,
            connection_id=connection_id,
            user_id=user_id,
        )

        # 2. T6: Lexical BM25 Search
        sparse_results = self.keyword_store.search(
            query=query,
            limit=self.config.sparse_limit,
            connection_id=connection_id,
            user_id=user_id,
        )

        # 3. T9: Reciprocal Rank Fusion (RRF)
        fused_candidates = reciprocal_rank_fusion(
            dense_results=dense_results,
            sparse_results=sparse_results,
            k=self.config.rrf_k,
            top_candidates=max(self.config.dense_limit, self.config.sparse_limit),
        )

        if not fused_candidates:
            return {
                "query": query,
                "documents": [],
                "schema_context": "No relevant schema found for this database.",
                "dense_count": 0,
                "sparse_count": 0,
            }

        # 4. T10: Cohere Cross-Encoder Reranking
        reranked_results = self.reranker.rerank(
            query=query,
            documents=fused_candidates,
            top_n=k_val,
        )

        final_documents = [doc for doc, _ in reranked_results]
        scores = [score for _, score in reranked_results]

        # 5. Output: Formatted Schema Context for LangGraph ReAct Agent
        schema_context = format_schema_context(final_documents)

        return {
            "query": query,
            "documents": final_documents,
            "scores": scores,
            "schema_context": schema_context,
            "dense_count": len(dense_results),
            "sparse_count": len(sparse_results),
            "candidates_fused": len(fused_candidates),
        }

    def get_langchain_retriever(
        self,
        connection_id: Optional[str] = None,
        user_id: Optional[str] = None,
        top_k: int = 5,
    ) -> AskDBHybridRetriever:
        """Create a LangChain-compatible retriever instance for LangGraph agent integration."""
        return AskDBHybridRetriever(
            vector_store=self.vector_store,
            keyword_store=self.keyword_store,
            embeddings=self.embeddings,
            reranker=self.reranker,
            config=self.config,
            connection_id=connection_id,
            user_id=user_id,
            top_k=top_k,
        )
