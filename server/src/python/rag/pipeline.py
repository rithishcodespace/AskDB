"""AskDB Hybrid RAG System: Complete Pipeline Orchestrator.

Integrates the Schema Ingestion Pipeline (Chunking, Metadata, Cohere Embedding,
Qdrant Vector Store with server-side BM25) and Hybrid Retrieval Engine (Dense Vectors,
Native Qdrant BM25, Qdrant Native Reciprocal Rank Fusion, Cohere Cross-Encoder Reranker).
"""

from typing import Any, Dict, List, Optional
from langchain_core.documents import Document

from .config import RAGConfig, get_rag_config
from .embeddings import CohereEmbeddings
from .reranker import CohereReranker
from .retriever import AskDBHybridRetriever, format_schema_context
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
        self.reranker = CohereReranker(config=self.config)

    # ------------------------------------------------------------------
    # INGESTION PIPELINE (T1 -> T2 -> T3 -> T4 -> Qdrant Native Indexing)
    # ------------------------------------------------------------------

    def ingest_documents(self, documents: List[Document]) -> Dict[str, Any]:
        """Ingest pre-chunked LangChain Documents into Qdrant (dense vectors + native BM25 index).

        Args:
            documents: List of LangChain Document instances.

        Returns:
            Dict[str, Any]: Ingestion statistics.
        """
        if not documents:
            return {"success": True, "count": 0, "message": "No documents to ingest."}

        # 1. Generate dense embeddings using Cohere (search_document)
        texts = [doc.page_content for doc in documents]
        embeddings = self.embeddings.embed_documents(texts)

        # 2. Store in Qdrant Vector Database (automatically updates payload text index for server-side BM25)
        point_ids = self.vector_store.upsert_documents(documents, embeddings)

        return {
            "success": True,
            "count": len(documents),
            "point_ids": point_ids,
            "message": f"Successfully ingested {len(documents)} schema chunks into Qdrant.",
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
            Schema Docs -> Preprocessing & Chunking ->
            Metadata Extraction -> Cohere Embeddings ->
            Qdrant Vector DB (Dense Vectors + Native BM25 Text Index)

        Args:
            tables_data: List of table dictionaries from database inspection.
            relationships_data: Optional list of foreign key / join relationships.
            connection_id: Optional connection identifier for multi-tenant isolation.
            user_id: Optional authenticated user identifier.

        Returns:
            Dict[str, Any]: Ingestion execution details.
        """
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
        """Ingest raw SQL DDL statements (e.g. schema.sql) into Qdrant."""
        raw_ddl = ddl_sql or ddl or ""
        chunks = self.chunker.chunk_ddl_text(
            ddl_sql=raw_ddl,
            connection_id=connection_id,
            user_id=user_id,
        )
        return self.ingest_documents(chunks)

    def ingest_database_schema(
        self,
        user_id: str,
        database_id: str,
        schema_name: Optional[str] = None,
        enrich: bool = False,
    ) -> Dict[str, Any]:
        """Automated MCP-based schema extraction and RAG indexing workflow.

        Invokes MCP tools (test_connection, get_database_info, list_tables,
        get_table_schema, get_foreign_keys, get_table_relationships), builds
        structured documents, generates Cohere dense vectors, and stores into Qdrant.
        """
        from .schema_ingestion import ingest_database_schema as _ingest_db_schema
        return _ingest_db_schema(
            user_id=user_id,
            database_id=database_id,
            schema_name=schema_name,
            enrich=enrich,
            config=self.config,
            vector_store=self.vector_store,
            embeddings=self.embeddings,
        )

    def reindex_database_schema(
        self,
        user_id: str,
        database_id: str,
        schema_name: Optional[str] = None,
        enrich: bool = False,
    ) -> Dict[str, Any]:
        """Failure-safe versioned index-and-swap schema re-indexing."""
        from .schema_ingestion import reindex_database_schema as _reindex_db_schema
        return _reindex_db_schema(
            user_id=user_id,
            database_id=database_id,
            schema_name=schema_name,
            enrich=enrich,
            config=self.config,
            vector_store=self.vector_store,
            embeddings=self.embeddings,
        )

    # ------------------------------------------------------------------
    # HYBRID RETRIEVAL ENGINE (Dense + Qdrant Native BM25 -> Qdrant Native RRF -> Cohere Rerank)
    # ------------------------------------------------------------------

    def retrieve(
        self,
        query: str,
        connection_id: Optional[str] = None,
        database_id: Optional[str] = None,
        user_id: Optional[str] = None,
        index_version: Optional[int] = None,
        top_k: Optional[int] = None,
        top_n: Optional[int] = None,
    ) -> Dict[str, Any]:
        """Hybrid Retrieval: Dense Vector Search + Qdrant Native BM25 -> Qdrant Native RRF -> Cohere Rerank.

        Flow:
            1. Dense vector embedding via Cohere (search_query).
            2. Qdrant Native Hybrid Search: Prefetches Dense + Native BM25 and merges with Qdrant Native RRF.
            3. Cohere Cross-Encoder Reranker scores top candidates.
            4. Relevant Schema Context formatted for LangGraph ReAct Agent.

        Args:
            query: Natural language question (e.g. "Find employee salaries by department").
            connection_id: Optional tenant connection ID filter.
            database_id: Optional database ID filter (alias for connection_id).
            user_id: Optional user ID filter.
            index_version: Optional indexing version filter.
            top_k: Number of schema chunks to retrieve (defaults to config rerank_top_n).
            top_n: Alias for top_k.

        Returns:
            Dict[str, Any]: Containing ranked Documents, formatted markdown context, and match metrics.
        """
        k_val = top_k or top_n or self.config.rerank_top_n
        db_id = database_id or connection_id

        # 1. Generate dense query vector via Cohere
        query_vector = self.embeddings.embed_query(query)

        # 2. Qdrant Native Hybrid Search: Dense + Native BM25 fused with server-side RRF
        candidate_results = self.vector_store.hybrid_search_rrf(
            query_vector=query_vector,
            query_text=query,
            limit=max(self.config.dense_limit, self.config.sparse_limit),
            dense_limit=self.config.dense_limit,
            sparse_limit=self.config.sparse_limit,
            connection_id=connection_id,
            database_id=db_id,
            user_id=user_id,
            index_version=index_version,
        )

        if not candidate_results:
            return {
                "query": query,
                "documents": [],
                "schema_context": "No relevant schema found for this database.",
                "candidates_fused": 0,
            }

        fused_candidates = [doc for doc, _ in candidate_results]

        # 3. Cohere Cross-Encoder Reranking
        reranked_results = self.reranker.rerank(
            query=query,
            documents=fused_candidates,
            top_n=k_val,
        )

        final_documents = [doc for doc, _ in reranked_results]
        scores = [score for _, score in reranked_results]

        # 4. Output: Formatted Schema Context for LangGraph ReAct Agent
        schema_context = format_schema_context(final_documents)

        return {
            "query": query,
            "documents": final_documents,
            "scores": scores,
            "schema_context": schema_context,
            "candidates_fused": len(candidate_results),
        }

    def get_langchain_retriever(
        self,
        connection_id: Optional[str] = None,
        database_id: Optional[str] = None,
        user_id: Optional[str] = None,
        index_version: Optional[int] = None,
        top_k: int = 5,
    ) -> AskDBHybridRetriever:
        """Create a LangChain-compatible retriever instance for LangGraph agent integration."""
        target_db = database_id or connection_id
        return AskDBHybridRetriever(
            vector_store=self.vector_store,
            embeddings=self.embeddings,
            reranker=self.reranker,
            config=self.config,
            connection_id=connection_id,
            database_id=target_db,
            user_id=user_id,
            index_version=index_version,
            top_k=top_k,
        )
