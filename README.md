# AskDB — AI Database Assistant

<div align="center">

**Talk to your database using plain English.**  
An agentic, self-healing AI platform that translates natural language into validated SQL queries with real-time execution, schema exploration, and audit history.

[![React](https://img.shields.io/badge/React-19-61DAFB?logo=react&logoColor=black)](https://react.dev/)
[![Vite](https://img.shields.io/badge/Vite-8.x-646CFF?logo=vite&logoColor=white)](https://vitejs.dev/)
[![TailwindCSS](https://img.shields.io/badge/TailwindCSS-v4-38B2AC?logo=tailwind-css&logoColor=white)](https://tailwindcss.com/)
[![LangGraph](https://img.shields.io/badge/LangGraph-Agentic_Workflow-FF6F00)](https://langchain-ai.github.io/langgraph/)
[![Model Context Protocol](https://img.shields.io/badge/MCP-Protocol_Compliant-7C3AED)](https://modelcontextprotocol.io/)
[![License](https://img.shields.io/badge/License-MIT-green.svg)](LICENSE)

[Features](#-key-features) • [System Architecture](#-system-architecture) • [Supported Databases](#-supported-databases) • [Project Structure](#-project-structure) • [Getting Started](#-getting-started) • [Security](#-security--validation)

</div>

---

## 📖 Overview

**AskDB** bridges the gap between natural language and relational databases. Powered by **LangGraph agent workflows**, **Retrieval-Augmented Generation (RAG)**, and the **Model Context Protocol (MCP)**, AskDB enables anyone—from product managers and analysts to developers—to ask questions about their business data in plain English and instantly receive validated SQL, formatted results, and automated error recovery.

---

## ⚡ Key Features

- **🗣️ Natural Language to Verified SQL**: Ask questions like *"Which department has the highest average salary?"* or *"Top 5 customers by revenue"* and receive syntactically verified, optimized SQL.
- **⚡ Real-Time SSE Agent Progress Streaming**: Streams live LangGraph execution stages (`Retrieving Schema` → `Generating SQL` → `Validating AST` → `Executing SQL` → `Building Chart`) over Server-Sent Events (`POST /api/chat/query`) with a collapsible thinking-trace UI.
- **🎙️ Real-Time Voice Queries (Deepgram Nova-3)**: Speak natural-language database questions directly into the chat input via an authenticated WebSocket stream, with live interim/finalized transcription and full edit-before-send control.
- **📊 Dynamic Data Visualizations (Apache ECharts)**: Automatically generates interactive Line, Bar, Pie, Scatter, and Area charts from SQL query results with instant chart-type switching and PNG export.
- **🛡️ Production Resilience, Caching & Rate Limiting**: Optional `node-redis` NL-to-SQL result caching (`REDIS_URL`), independent `opossum` circuit breakers (with exponential backoff + jitter) for LLM, Embedding, and Qdrant dependencies, paired with `express-rate-limit` on `/api/auth/*`, `/api/chat/query`, and `/api/voice/*`.
- **⏹️ End-to-End Query Cancellation**: Stop long-running queries at any time—cancellation propagates cleanly across **Frontend → Express (`POST /api/chat/cancel`) → Python LangGraph Agent → SQLAlchemy → Database** (native PostgreSQL `cancel()`/`pg_cancel_backend`, MySQL `KILL QUERY`, and SQLite `interrupt()`).
- **⚖️ Query Resource Limits**: Protects connected databases with configurable maximum execution time (`15s` default), maximum returned rows (`100` default), maximum response payload size (`512 KB`), SQLGlot AST complexity checks (blocks `CROSS JOIN`, excessive `JOIN`s, deep subqueries, and oversized ASTs), and per-user concurrent query limits.
- **🔄 In-Place Result & SQL View Swap**: See the data table immediately. Click `View SQL Query` to replace the table with the syntax-highlighted SQL statement, or swap back with a single click.
- **📑 Automatic Table Pagination**: Query responses automatically paginate (default 8 rows per page), filling the vertical viewport cleanly without awkward scroll gaps.
- **🔁 Autonomous Self-Healing Agent**: If a generated query fails schema validation or database execution, the LangGraph agent intercepts the error, diagnoses the problem, and automatically corrects and retries the query.
- **🧠 Schema-Aware RAG**: High-dimensional semantic retrieval over database schemas, metadata, constraints, and table documentation ensure accurate column mapping.
- **📨 Event-Driven Async Schema Indexing (Apache Kafka)**: Optional Kafka pipeline (`schema.sync.requested` partitioned by `databaseId`, with retries and `schema.sync.dlq`) decouples heavy schema extraction, Cohere embedding generation, and Qdrant versioned swaps from Express HTTP requests—automatically falling back to in-process `pythonWorker` execution when `KAFKA_BROKERS` is unset.
- **📈 Prometheus & Grafana Cloud Observability**: Exposes a Bearer-token protected `GET /metrics` endpoint (`prom-client`) tracking Node.js runtime health, HTTP request latency/counts, NL-to-SQL outcomes, Redis cache hit/miss ratios, Kafka publish/fallback/failure rates, and `opossum` circuit breaker states—scraped directly by Grafana Cloud's Metrics Endpoint integration.
- **🔍 LangSmith LLM & Agent Tracing**: Optional LangGraph tracing (`LANGCHAIN_TRACING_V2`, `LANGCHAIN_API_KEY`, `LANGCHAIN_PROJECT`) captures every ReAct step, retrieved schema chunks, Groq prompts, token usage, and SQL self-healing retries—correlated via `correlation_id`, `connection_id`, and `user_id` metadata.
- **🔌 Model Context Protocol (MCP) Integration**: Communicates with database environments via standardized MCP database tools for schema inspection and secure query execution.
- **💾 Comprehensive Database Vault**:
  - Detailed connection inspector (Compute status, Branch, Role, Connection pooling toggle, Masked URI strings, Password reveal).
  - Specialized SQLite setup requiring only Database Name and File Path.
  - Strict engine validation that permits only supported relational databases.
- **📜 Audit & Query History**:
  - Full audit trail of all translated queries with latency and execution status.
  - Search filter and customizable pagination (`3`, `4`, `6`, or `10` per page).
  - Click any query card to expand and inspect the exact **Query Result Table** returned.
- **📐 Interactive Schema Explorer**: Browse tables, primary keys, foreign keys, column datatypes, and table row counts.

---

## 🏗️ System Architecture

AskDB employs an agentic pipeline connecting a reactive React frontend to a LangGraph-powered orchestration engine with RAG context retrieval and MCP database execution tools.

```mermaid
flowchart TD
    U["User: Natural Language Question"]
    FE["React Frontend"]
    EX["Express.js Backend"]
    GR["Guardrails Layer"]

    LG["LangGraph Agent"]

    U --> FE
    FE -->|"POST /chat"| EX
    EX --> GR

    subgraph GUARDRAILS["Guardrails – Input & Output Protection"]
        direction TB

        G1["Input Validation"]
        G2["Prompt Injection Detection"]
        G3["Topic & Intent Validation"]
        G4["Sensitive Data / PII Detection"]
        G5["Output Validation & Safety"]

        GD{"Input Allowed?"}

        G1 --> G2 --> G3 --> G4 --> GD
        GD -->|"Allowed"| LG
        GD -->|"Blocked"| GB["Reject / Safe Response"]
    end

    subgraph AGENT["LangGraph Workflow"]
        direction TD

        A["Analyze User Question"]
        B["Understand Intent & Query Requirements"]
        C["Retrieve Relevant Schema Context"]

        D["ReAct Agent: Reason & Decide"]

        subgraph REACT["ReAct Agent Loop"]
            direction TD

            E{"Select Next Action"}

            F["Select & Invoke Tool"]
            G["ToolNode: Execute Tool"]
            H["Observe Tool Output"]
            I["Update Agent State"]

            J["Generate SQL Query"]
            K["Request User Clarification"]

            E -->|"Need more information"| F
            F --> G
            G --> H
            H --> I
            I --> D

            E -->|"Sufficient Context"| J
            E -->|"Ambiguous Question"| K
        end

        A --> B --> C --> D

        L["SQL Validation & Security Checks"]
        M{"Validation Passed?"}

        N["Capture Validation Errors"]
        O{"Retry Budget Available?"}
        P["Self-Correction with Error Context"]

        Q["Execute Read-only SQL"]
        R{"Execution Successful?"}
        S["Capture Database Error"]

        T["Analyze Query Results"]
        V["Generate Natural Language Answer"]
        W["Generate Visualization Configuration"]

        FAIL["Return Error Response"]

        J --> L
        L --> M

        M -->|"No"| N
        N --> O

        O -->|"Yes"| P
        P --> J
        O -->|"No"| FAIL

        M -->|"Yes"| Q
        Q --> R

        R -->|"No"| S
        S --> O

        R -->|"Yes"| T
        T --> V
        V --> W

        K --> END_AGENT((Agent Response))
        W --> END_AGENT
        FAIL --> END_AGENT
    end

    subgraph KNOWLEDGE["RAG Module – Schema Retrieval"]
        direction LR

        R1["Schema Documentation"]
        R2["Embeddings"]
        R3[("Vector Database")]
        R4["Semantic Retriever"]

        R1 --> R2 --> R3 --> R4
    end

    C <-->|"Retrieve Relevant Context"| R4

    subgraph TOOLS["MCP Module – Database Tool Integration"]
        direction LR

        M1["MCP Client"]
        M2["MCP Server"]
        M3["Database Tools"]

        M1 <-->|"MCP Protocol"| M2
        M2 --> M3
    end

    F -.->|"Tool Invocation"| M1
    M3 -.->|"Tool Observations"| H

    Q -->|"Execute SQL via MCP"| M1
    M3 --> DB[("Connected Database")]

    END_AGENT --> G5
    G5 --> EX

    GB --> EX

    EX -->|"Answer + SQL + Results + Visualization Config"| FE
```
### MCP Tools

```mermaid
flowchart TD
    A["LangGraph ReAct Agent"]

    subgraph MCP["AskDB MCP Server"]
        direction TB

        subgraph SCHEMA["Schema Tools"]
            T1["list_tables"]
            T2["get_table_schema"]
            T3["get_foreign_keys"]
            T4["get_table_relationships"]
            T5["get_table_sample"]
            T11["get_distinct_values"]
        end

        subgraph STATS["Statistics Tools"]
            T12["get_table_stats"]
        end

        subgraph QUERY["Query Tools"]
            T6["execute_readonly_query"]
            T7["explain_query"]
            T8["validate_sql"]
        end

        subgraph CONN["Connection Tools"]
            T9["get_database_info"]
            T10["test_connection"]
        end
    end

    DB[("User Connected Database")]

    A <-->|"MCP Protocol"| MCP
    SCHEMA --> DB
    STATS --> DB
    QUERY --> DB
    CONN --> DB
```

### HYBRID RAG

```mermaid

flowchart TD
    A["LangGraph ReAct Agent"]

    subgraph RAG["AskDB Hybrid RAG System"]
        direction TB

        subgraph INGESTION["Schema Ingestion Pipeline"]
            direction LR
            T1["Database Schema Documentation"]
            T2["Schema Preprocessing & Chunking"]
            T3["Metadata Extraction"]
            T4["Embedding Generation"]

            T1 --> T2 --> T3 --> T4
        end

        subgraph RETRIEVAL["Hybrid Retrieval Engine"]
            direction TB

            T5["Semantic Search"]
            T6["Keyword Search"]

            T7[("Vector Database")]
            T8[("BM25 / Inverted Index")]

            T9["Reciprocal Rank Fusion (RRF)"]
            T10["Cross-Encoder Reranker"]

            T5 --> T7
            T6 --> T8

            T7 --> T9
            T8 --> T9

            T9 --> T10
        end

        T4 --> T7
        T4 --> T8
    end

    T10 -->|"Relevant Schema Context"| A

```

### Architectural Highlights

1. **User Request & API Gateway**: The user enters a question in the modern React frontend, which sends a payload to the backend service.
2. **LangGraph Agent Workflow**:
   - **Analyze Question**: Extracts intent, target metrics, dimensions, aggregations, and filtering criteria.
   - **Retrieve Context**: Pulls relevant schema representations, table relationships, and semantic embeddings via the RAG module.
   - **Generate & Validate SQL**: Produces dialect-specific SQL (Postgres, MySQL, or SQLite) and checks syntax against AST validators.
   - **Auto-Correction Loop**: If validation fails or runtime errors occur (e.g. unknown column, type mismatch), the agent enters the retry node `[Correct SQL / Retry]` to reformulate the query with the error message as feedback.
3. **Model Context Protocol (MCP)**:
   - MCP Client connects to standard MCP database servers.
   - Secure execution of read-only queries against PostgreSQL, MySQL, or local SQLite instances.
4. **Response Delivery**: The verified SQL, execution latency, formatted result rows, and column metadata return to the UI for immediate rendering.
5. **Async Schema Indexing Pipeline (Kafka)**:
   - On connection creation, manual re-index (`POST /api/connections/:id/reindex`), or the daily 12:00 cron (`schemaCron.service.js`), Express publishes a `schema.sync.requested` event partitioned by `databaseId` (never placing plaintext DB passwords in Kafka).
   - A standalone Python consumer (`rag/kafka_consumer.py`) fetches and decrypts the connection from PostgreSQL, registers the SQLAlchemy engine, runs failure-safe versioned Qdrant re-indexing, updates `schema_version`, and commits offsets manually (routing repeated failures to `schema.sync.dlq`).

---

## 🗄️ Supported Databases

AskDB strictly supports verified relational databases. Non-relational protocols (such as MongoDB, Redis, etc.) are rejected upfront by input validators.

| Database Engine | Connection URI Format | Key Supported Features |
| :--- | :--- | :--- |
| **PostgreSQL** | `postgresql://user:password@host:5432/dbname?sslmode=require` | Connection Pooling, Schemas, CTEs, Window functions |
| **MySQL** | `mysql://user:password@host:3306/dbname?ssl-mode=REQUIRED` | ACID Transactions, Prepared statements, Indexes |
| **SQLite** | `sqlite:///path/to/database.db` or `./data.sqlite` | Zero-configuration, Local embedded file, Fast testing |

---

## 📁 Project Structure

```text
AskDB/
├── client/                     # Frontend Application (React 19 + Vite + Tailwind CSS v4)
│   ├── src/
│   │   ├── assets/             # Brand logos (PostgreSQL, MySQL, SQLite)
│   │   ├── components/
│   │   │   ├── HeroPreview.jsx # Interactive landing hero demo (Schema Context, SQL, Area Chart)
│   │   │   ├── chat/           # Adaptive response renderers (Text, Table, SQL, Chart)
│   │   │   └── visualization/  # Apache ECharts renderer, toolbar, and option builders
│   │   ├── hooks/              # Custom hooks (useVoiceQuery, useDocumentMeta)
│   │   ├── store/              # Redux Toolkit + redux-persist slices (auth, connection, schema)
│   │   ├── utils/              # Shared utilities (schemaUtils.js)
│   │   ├── App.jsx             # Landing page, navigation, routing & state coordinator
│   │   ├── AuthPage.jsx        # Login & Signup authentication portal
│   │   ├── SchemaVisualizer.jsx# Interactive ER diagram & Grid schema explorer
│   │   ├── WorkspacePage.jsx   # Core Workspace (Chat, Connections, Schema, History)
│   │   ├── index.css           # Global typography & Tailwind utilities
│   │   └── main.jsx            # Entry point
│   ├── package.json
│   └── vite.config.js
├── server/                     # Backend API, FastMCP & Agent Service
│   ├── src/
│   │   ├── js/                 # Express.js API, WebSocket voice proxy, controllers & services
│   │   ├── python/             # LangGraph agent, Hybrid RAG, Guardrails, SQLAlchemy & FastMCP server
│   │   └── test/               # Backend integration & unit tests
│   ├── Dockerfile              # Unified container running FastMCP, Kafka consumer & Express via start.sh
│   ├── start.sh                # Backend process supervisor script (FastMCP, optional Kafka consumer, Express)
│   ├── requirements.txt        # Python dependencies
│   ├── pyproject.toml          # Python project configuration
│   └── package.json
├── LICENSE                     # MIT License
└── README.md                   # Project documentation
```

---

## 🚀 Getting Started

### Prerequisites

- **Node.js**: `v18.0.0` or higher
- **npm** or **pnpm**
- **Python**: `3.11+` (with `server/.venv` virtual environment)
- **PostgreSQL** (for application metadata: users, connections, query history)

### 1. Clone the Repository

```bash
git clone https://github.com/rithishcodespace/AskDB.git
cd AskDB
```

### 2. Configure Environment Variables

Copy `server/.env.example` to `server/.env` and fill in your credentials (`DB_CONNECTION_STRING`, `GOOGLE_CLIENT_ID`, `GOOGLE_CLIENT_SECRET`, `JWT_SECRET`, `GROQ_API_KEY`, `DEEPGRAM_API_KEY`, and optional `REDIS_URL` / `QUERY_CACHE_TTL_SECONDS` / `KAFKA_BROKERS` & `KAFKA_SASL_*` / `METRICS_BEARER_TOKEN` / `LANGCHAIN_TRACING_V2` & `LANGCHAIN_API_KEY`), and configure `client/.env` (`VITE_API_URL=http://localhost:3000`).

### 3. Start the Backend (FastMCP + Express)

**Terminal 1 — Python FastMCP Server (port 8001):**
```bash
cd server
PYTHONPATH=src/python .venv/bin/python -u src/python/mcp/server.py
```

**Terminal 2 — Node.js Express Backend (port 3000):**
```bash
cd server
npm install
npm start
```

**Terminal 3 (Optional, if `KAFKA_BROKERS` is set) — Python Kafka Schema Consumer:**
```bash
cd server
PYTHONPATH=src/python .venv/bin/python -u src/python/rag/kafka_consumer.py
```

*(Alternatively, run all backend services in Docker using `cd server && docker build -t askdb-server . && docker run --env-file .env -p 3000:3000 askdb-server`.)*

### 4. Start the Frontend

**Terminal 3 — React + Vite Dev Server (port 5173):**
```bash
cd client
npm install
npm run dev
```

### 5. Build for Production

```bash
cd client
npm run build
```

The production assets will be output to `client/dist`.

### 6. Running the Workspace

Open your browser and navigate to:
- **Landing Page**: `http://localhost:5173/`
- **Login / Signup**: Click **Sign In** or **Get Started Free**
- **Workspace**: Click **Open Workspace** or navigate to `http://localhost:5173/#workspace`

---

## 🛡️ Security & Validation

- **AES-256-GCM Credential Encryption at Rest**: Database passwords are encrypted via `TOKEN_ENCRYPTION_KEY` before storage in PostgreSQL, decrypted exclusively on the backend after ownership verification, and never returned in API responses.
- **Cross-Origin JWT & Session Persistence**: Uses `httpOnly` JWT cookies (`SameSite=None; Secure` in production, `Lax` locally) with `Authorization: Bearer` fallback and PostgreSQL `user_sessions` tracking.
- **Strict Dialect Guardrails**: Input connection strings are validated against strict URI schemes. Unsupported engines are rejected with descriptive alerts before any network traffic is initiated.
- **SQL Sanitization, Complexity & Resource Guardrails**: SQLGlot AST validation enforces read-only `SELECT` execution, blocks `CROSS JOIN` and overly complex queries (`MAX_SQL_JOINS`, `MAX_SQL_SUBQUERIES`, `MAX_SQL_AST_NODES`), and caps execution time, returned rows, response byte size, and per-user concurrent queries.
- **SSRF & Loopback Host Protection**: Both the connection UI and backend controller reject loopback and cloud-metadata hosts (`localhost`, `127.0.0.0/8`, `::1`, `0.0.0.0`, `169.254.0.0/16`) to prevent unintended internal network access.
- **API Rate Limiting & Circuit Breakers**: `express-rate-limit` protects auth, AI query, and voice endpoints (HTTP & WebSocket upgrades), while `opossum` circuit breakers isolate external provider outages and expose authenticated diagnostics at `GET /api/health/circuits`.
- **Credential Masking**: Password fields and database secrets are automatically masked in the UI with one-click toggles and clipboard protection.

---

## 🤝 Contributing

Contributions are welcome! Please follow these steps:

1. Fork the repository.
2. Create a feature branch: `git checkout -b feature/my-new-feature`
3. Commit your changes: `git commit -m "feat: add support for new feature"`
4. Push to your branch: `git push origin feature/my-new-feature`
5. Open a Pull Request.

---

## 📄 License

This project is licensed under the [MIT License](LICENSE).
