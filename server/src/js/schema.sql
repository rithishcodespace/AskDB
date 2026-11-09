-- =============================================================================
-- AskDB Application Database Schema
-- =============================================================================

CREATE SCHEMA IF NOT EXISTS public;

-- =============================================================================
-- 1. USERS TABLE
-- Stores authenticated user profiles via Google OAuth
-- =============================================================================

CREATE TABLE IF NOT EXISTS public.users (
    id SERIAL PRIMARY KEY,
    google_id VARCHAR(255) UNIQUE,
    email VARCHAR(255) UNIQUE NOT NULL,
    password TEXT,
    name VARCHAR(255),
    picture TEXT,
    created_at TIMESTAMP WITH TIME ZONE DEFAULT CURRENT_TIMESTAMP,
    updated_at TIMESTAMP WITH TIME ZONE DEFAULT CURRENT_TIMESTAMP
);

CREATE INDEX IF NOT EXISTS idx_users_email
ON public.users(email);

-- =============================================================================
-- 2. DATABASE CONNECTIONS TABLE
-- Stores users' external database connection configurations
-- =============================================================================

CREATE TABLE IF NOT EXISTS public.database_connections (
    id SERIAL PRIMARY KEY,
    user_id INT NOT NULL REFERENCES public.users(id) ON DELETE CASCADE,
    name VARCHAR(255) NOT NULL,
    type VARCHAR(50) NOT NULL, -- PostgreSQL, MySQL, SQLite
    host VARCHAR(255),
    port INTEGER,
    database_name VARCHAR(255) NOT NULL,
    username VARCHAR(255),
    password TEXT, -- Encrypted database credentials
    ssl BOOLEAN DEFAULT TRUE,
    pooling BOOLEAN DEFAULT TRUE,
    schema_version INT DEFAULT 1,
    created_at TIMESTAMP WITH TIME ZONE DEFAULT CURRENT_TIMESTAMP,
    updated_at TIMESTAMP WITH TIME ZONE DEFAULT CURRENT_TIMESTAMP
);

CREATE INDEX IF NOT EXISTS idx_db_connections_user_id
ON public.database_connections(user_id);

-- =============================================================================
-- 3. QUERY HISTORY TABLE
-- Stores user prompts, generated SQL and execution metrics
-- =============================================================================

CREATE TABLE IF NOT EXISTS public.query_history (
    id SERIAL PRIMARY KEY,

    user_id INT NOT NULL
        REFERENCES public.users(id) ON DELETE CASCADE,

    connection_id INT
        REFERENCES public.database_connections(id) ON DELETE SET NULL,

    -- User input and generated SQL
    prompt TEXT NOT NULL,
    generated_sql TEXT NOT NULL,

    -- Execution details
    execution_status VARCHAR(30) DEFAULT 'success',
    execution_time_ms INT,
    row_count INT,
    error_message TEXT,

    -- Query result snapshot
    result_columns JSONB,
    result_preview JSONB,

    -- User preferences
    is_favorite BOOLEAN DEFAULT FALSE,

    created_at TIMESTAMP WITH TIME ZONE DEFAULT CURRENT_TIMESTAMP
);

CREATE INDEX IF NOT EXISTS idx_query_history_user_id
ON public.query_history(user_id);

CREATE INDEX IF NOT EXISTS idx_query_history_connection_id
ON public.query_history(connection_id);

-- =============================================================================
-- 4. USER SESSIONS TABLE
-- Tracks active user authentication sessions and JWT expiration timestamps
-- =============================================================================

CREATE TABLE IF NOT EXISTS public.user_sessions (
    id SERIAL PRIMARY KEY,
    session_id VARCHAR(255) UNIQUE NOT NULL,
    user_id INT NOT NULL REFERENCES public.users(id) ON DELETE CASCADE,
    expires_at TIMESTAMP WITH TIME ZONE NOT NULL,
    created_at TIMESTAMP WITH TIME ZONE DEFAULT CURRENT_TIMESTAMP,
    last_active_at TIMESTAMP WITH TIME ZONE DEFAULT CURRENT_TIMESTAMP
);

CREATE INDEX IF NOT EXISTS idx_user_sessions_user_id
ON public.user_sessions(user_id);

CREATE INDEX IF NOT EXISTS idx_user_sessions_expires_at
ON public.user_sessions(expires_at);

-- =============================================================================
-- 5. UPDATED_AT TRIGGER FUNCTION
-- Automatically updates updated_at whenever a record changes
-- =============================================================================

CREATE OR REPLACE FUNCTION update_updated_at_column()
RETURNS TRIGGER AS $$
BEGIN
    NEW.updated_at = CURRENT_TIMESTAMP;
    RETURN NEW;
END;
$$ LANGUAGE plpgsql;

-- Users trigger
DROP TRIGGER IF EXISTS trigger_users_updated_at
ON public.users;

CREATE TRIGGER trigger_users_updated_at
BEFORE UPDATE ON public.users
FOR EACH ROW
EXECUTE FUNCTION update_updated_at_column();

-- Database connections trigger
DROP TRIGGER IF EXISTS trigger_db_connections_updated_at
ON public.database_connections;

CREATE TRIGGER trigger_db_connections_updated_at
BEFORE UPDATE ON public.database_connections
FOR EACH ROW
EXECUTE FUNCTION update_updated_at_column();

-- =============================================================================
-- END OF ASKDB APPLICATION SCHEMA
-- =============================================================================