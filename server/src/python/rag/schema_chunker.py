"""Schema Ingestion Pipeline: Preprocessing, Chunking, and Metadata Extraction.

Converts structured database schemas and DDL documentation into optimized,
semantically rich LangChain Document chunks tailored for Text-to-SQL retrieval.
"""

import re
from typing import Any, Dict, List, Optional
from langchain_core.documents import Document
from langchain_text_splitters import RecursiveCharacterTextSplitter


class SchemaChunker:
    """Preprocesses database schema metadata into semantic LangChain Documents with rich metadata."""

    def __init__(self) -> None:
        self._text_splitter = RecursiveCharacterTextSplitter(
            chunk_size=1500,
            chunk_overlap=150,
            separators=["\nCREATE TABLE", "\n\nCREATE TABLE", ";\n\n", ";\n", "\n\n", "\n"],
        )

    def chunk_table(
        self,
        table_name: str,
        columns: List[Dict[str, Any]],
        primary_keys: Optional[List[str]] = None,
        foreign_keys: Optional[List[Dict[str, Any]]] = None,
        schema_name: Optional[str] = None,
        description: Optional[str] = None,
        sample_rows: Optional[List[Dict[str, Any]]] = None,
        connection_id: Optional[str] = None,
        user_id: Optional[str] = None,
        database_id: Optional[str] = None,
        database_type: Optional[str] = None,
        database_name: Optional[str] = None,
        relationships: Optional[List[Dict[str, Any]]] = None,
        index_version: int = 1,
    ) -> Document:
        """Create a semantically dense, markdown-formatted Document chunk for a single table.

        Args:
            table_name: Name of the database table.
            columns: List of column definition dictionaries (name, type, nullable, etc.).
            primary_keys: List of primary key column names.
            foreign_keys: List of foreign key constraint definitions.
            schema_name: Optional database schema name (e.g., 'public').
            description: Optional table purpose or semantic description.
            sample_rows: Optional sample records to demonstrate value distributions.
            connection_id: Optional tenant connection ID for multi-tenant isolation.
            user_id: Optional owner user ID.
            database_id: Optional database identifier.
            database_type: Optional database type (e.g., 'postgresql', 'mysql', 'sqlite').
            database_name: Optional database catalog name.
            relationships: Optional list of relationship links involving this table.

        Returns:
            Document: LangChain Document with formatted markdown and search metadata.
        """
        pks = set(primary_keys or [])
        fks = foreign_keys or []
        schema_prefix = f"`{schema_name}`." if schema_name else ""
        full_table_ref = f"{schema_prefix}`{table_name}`"

        # Build human-readable and embedding-friendly markdown content
        lines: List[str] = [
            f"# Table Schema: {full_table_ref}",
            f"- Table Name: `{table_name}`",
        ]
        if database_name:
            lines.append(f"- Database Name: `{database_name}`")
        if database_type:
            lines.append(f"- Database Type: `{database_type}`")
        if schema_name:
            lines.append(f"- Schema: `{schema_name}`")
        if description:
            lines.append(f"- Description: {description}")

        # Column specifications
        lines.append("\n## Columns:")
        column_names: List[str] = []
        for col in columns:
            col_name = str(col.get("name") or col.get("column_name") or "")
            col_type = str(col.get("type") or col.get("data_type") or "UNKNOWN")
            is_pk = col_name in pks or bool(col.get("primary_key"))
            is_nullable = col.get("nullable", True)
            default_val = col.get("default")

            flags: List[str] = []
            if is_pk:
                flags.append("PRIMARY KEY")
            if not is_nullable:
                flags.append("NOT NULL")
            if default_val is not None:
                flags.append(f"DEFAULT {default_val}")

            flag_str = f" [{', '.join(flags)}]" if flags else ""
            lines.append(f"- `{col_name}` ({col_type}){flag_str}")
            if col_name:
                column_names.append(col_name)

        # Foreign Key Constraints & Relationships
        if fks:
            lines.append("\n## Foreign Key Constraints:")
            for fk in fks:
                constrained = fk.get("constrained_columns") or fk.get("from_columns") or []
                referred_tbl = fk.get("referred_table") or fk.get("target_table") or ""
                referred_cols = fk.get("referred_columns") or fk.get("to_columns") or []
                c_str = ", ".join(f"`{c}`" for c in constrained)
                r_str = ", ".join(f"`{c}`" for c in referred_cols)
                lines.append(f"- Foreign Key ({c_str}) REFERENCES `{referred_tbl}` ({r_str})")
        else:
            lines.append("\n## Foreign Key Constraints:\n- None")

        # Table Relationships with other tables
        if relationships:
            lines.append("\n## Relationships with Other Tables:")
            for rel in relationships:
                cardinality = rel.get("type", "relation")
                target = rel.get("target_table") or rel.get("other_table") or rel.get("referred_table") or ""
                join_cond = rel.get("join_condition") or ""
                lines.append(f"- [{cardinality}] `{table_name}` <-> `{target}` ON {join_cond}")

        # Concrete sample values for categorical columns / date formatting
        if sample_rows:
            lines.append("\n## Sample Values (Representative Records):")
            for idx, row in enumerate(sample_rows[:3], start=1):
                sample_items = [f"{k}={repr(v)}" for k, v in list(row.items())[:6]]
                lines.append(f"- Sample Row {idx}: {', '.join(sample_items)}")

        page_content = "\n".join(lines)

        # Metadata extraction (T3 & Section 6)
        db_id = database_id or connection_id or ""
        conn_id = connection_id or database_id or ""
        ver_val = int(index_version or 1)
        doc_id = f"{db_id or 'default'}:{schema_name or 'public'}:{table_name}:v{ver_val}"
        metadata: Dict[str, Any] = {
            "doc_id": doc_id,
            "user_id": user_id or "",
            "database_id": db_id,
            "connection_id": conn_id,
            "table_name": table_name,
            "database_type": (database_type or "").lower(),
            "database_name": database_name or "",
            "schema_name": schema_name or "public",
            "content": page_content,
            "document_type": "table_schema",
            "chunk_type": "table_schema",
            "index_version": ver_val,
            "columns": column_names,
            "primary_keys": list(pks),
            "foreign_keys_count": len(fks),
        }

        return Document(page_content=page_content, metadata=metadata)

    def chunk_relationship(
        self,
        source_table: str,
        target_table: str,
        from_columns: List[str],
        to_columns: List[str],
        join_condition: str,
        relationship_type: str = "many_to_one",
        schema_name: Optional[str] = None,
        connection_id: Optional[str] = None,
        user_id: Optional[str] = None,
    ) -> Document:
        """Create a dedicated join-relationship chunk to guide multi-table joins.

        Args:
            source_table: Table containing foreign key.
            target_table: Referenced table.
            from_columns: Columns on source table.
            to_columns: Columns on target table.
            join_condition: SQL join predicate (e.g. `orders.user_id = users.id`).
            relationship_type: Cardinality ('many_to_one', 'one_to_many').
            schema_name: Database schema.
            connection_id: Tenant connection identifier.
            user_id: Owner user ID.

        Returns:
            Document: LangChain Document capturing bidirectional join knowledge.
        """
        lines = [
            f"# Relationship: `{source_table}` <-> `{target_table}`",
            f"- Cardinality: {relationship_type}",
            f"- Source Table: `{source_table}` (columns: {', '.join(from_columns)})",
            f"- Target Table: `{target_table}` (columns: {', '.join(to_columns)})",
            f"- Recommended SQL Join: `JOIN {target_table} ON {join_condition}`",
        ]
        page_content = "\n".join(lines)

        doc_id = f"{connection_id or 'default'}:rel:{source_table}:{target_table}"
        metadata: Dict[str, Any] = {
            "doc_id": doc_id,
            "user_id": str(user_id or ""),
            "connection_id": str(connection_id or ""),
            "database_id": str(connection_id or ""),
            "table_name": source_table,
            "document_type": "relationship",
            "chunk_type": "relationship",
            "source_table": source_table,
            "target_table": target_table,
            "join_condition": join_condition,
            "relationship_type": relationship_type,
            "schema_name": schema_name or "public",
            "content": page_content,
        }

        return Document(page_content=page_content, metadata=metadata)

    def chunk_database_schema(
        self,
        tables_data: List[Dict[str, Any]],
        relationships_data: Optional[List[Dict[str, Any]]] = None,
        connection_id: Optional[str] = None,
        user_id: Optional[str] = None,
        database_id: Optional[str] = None,
        database_type: Optional[str] = None,
        database_name: Optional[str] = None,
        include_separate_relationship_chunks: bool = False,
        index_version: int = 1,
    ) -> List[Document]:
        """Process structured inspection output for an entire database into LangChain Documents.

        Args:
            tables_data: List of table dictionaries with schema, columns, PKs, FKs, sample data.
            relationships_data: Optional list of relationship join paths.
            connection_id: Tenant connection ID.
            user_id: Authenticated user ID.
            database_id: Optional database identifier.
            database_type: Optional database type (e.g. 'postgresql', 'mysql', 'sqlite').
            database_name: Optional database catalog name.
            include_separate_relationship_chunks: If True, also emits standalone relationship chunks.

        Returns:
            List[Document]: Ready-to-embed schema chunks (one per table, containing relevant relationships).
        """
        documents: List[Document] = []
        db_id = database_id or connection_id

        # Index relationships by table for single-document-per-table embedding
        rels_by_table: Dict[str, List[Dict[str, Any]]] = {}
        for rel in relationships_data or []:
            source = str(rel.get("source_table") or rel.get("from_table") or "")
            target = str(rel.get("target_table") or rel.get("to_table") or "")
            if source:
                rels_by_table.setdefault(source, []).append(rel)
            if target and target != source:
                rels_by_table.setdefault(target, []).append(rel)

        # 1. Chunk each table schema (incorporating its relevant relationships)
        for tbl in tables_data:
            tbl_name = str(tbl.get("table_name") or tbl.get("name") or "unknown")
            tbl_rels = tbl.get("relationships") or rels_by_table.get(tbl_name, [])

            doc = self.chunk_table(
                table_name=tbl_name,
                columns=tbl.get("columns") or [],
                primary_keys=tbl.get("primary_keys") or tbl.get("pks"),
                foreign_keys=tbl.get("foreign_keys") or tbl.get("fks"),
                schema_name=tbl.get("schema_name") or tbl.get("schema"),
                description=tbl.get("description"),
                sample_rows=tbl.get("sample_rows"),
                connection_id=connection_id,
                user_id=user_id,
                database_id=db_id,
                database_type=database_type or tbl.get("database_type"),
                database_name=database_name or tbl.get("database_name"),
                relationships=tbl_rels,
                index_version=index_version,
            )
            documents.append(doc)

        # 2. Optionally emit separate standalone relationship chunks if requested
        if include_separate_relationship_chunks:
            for rel in relationships_data or []:
                source = rel.get("source_table") or rel.get("from_table") or ""
                target = rel.get("target_table") or rel.get("to_table") or ""
                from_cols = rel.get("from_columns") or []
                to_cols = rel.get("to_columns") or []
                join_cond = rel.get("join_condition") or f"{source}.{from_cols[0]} = {target}.{to_cols[0]}"
                if source and target:
                    rel_doc = self.chunk_relationship(
                        source_table=source,
                        target_table=target,
                        from_columns=from_cols,
                        to_columns=to_cols,
                        join_condition=join_cond,
                        relationship_type=rel.get("type", "many_to_one"),
                        schema_name=rel.get("schema_name"),
                        connection_id=connection_id,
                        user_id=user_id,
                    )
                    documents.append(rel_doc)

        return documents

    def chunk_ddl_text(
        self,
        ddl_sql: str,
        connection_id: Optional[str] = None,
        user_id: Optional[str] = None,
    ) -> List[Document]:
        """Chunk raw SQL DDL script (CREATE TABLE statements) into LangChain Documents.

        Args:
            ddl_sql: Raw SQL DDL text.
            connection_id: Tenant connection ID.
            user_id: Authenticated user ID.

        Returns:
            List[Document]: DDL statement chunks with extracted table names.
        """
        table_name_pattern = re.compile(
            r"CREATE\s+TABLE\s+(?:IF\s+NOT\s+EXISTS\s+)?(?:[`\"']?([A-Za-z0-9_]+)[`\"']?\.)?[`\"']?([A-Za-z0-9_]+)[`\"']?",
            re.IGNORECASE,
        )

        # Split along individual statement boundaries if multiple CREATE TABLE statements exist
        statements = re.split(r";\s*(?=\bCREATE\s+TABLE\b)", ddl_sql, flags=re.IGNORECASE)
        raw_chunks: List[str] = []
        for stmt in statements:
            cleaned = stmt.strip()
            if not cleaned:
                continue
            if len(cleaned) > 1500:
                raw_chunks.extend(self._text_splitter.split_text(cleaned))
            else:
                raw_chunks.append(cleaned)

        documents: List[Document] = []
        for idx, chunk in enumerate(raw_chunks):
            clean_chunk = chunk.strip()
            if not clean_chunk:
                continue

            # Detect table name from DDL header
            match = table_name_pattern.search(clean_chunk)
            schema_name = "public"
            table_name = "unknown"
            if match:
                if match.group(1):
                    schema_name = match.group(1)
                    table_name = match.group(2)
                else:
                    table_name = match.group(2)

            doc_id = f"{connection_id or 'default'}:ddl:{table_name}:{idx}"
            metadata: Dict[str, Any] = {
                "doc_id": doc_id,
                "user_id": str(user_id or ""),
                "connection_id": str(connection_id or ""),
                "database_id": str(connection_id or ""),
                "table_name": table_name,
                "document_type": "ddl_statement",
                "chunk_type": "ddl_statement",
                "schema_name": schema_name,
                "content": clean_chunk,
            }
            documents.append(Document(page_content=clean_chunk, metadata=metadata))

        return documents
