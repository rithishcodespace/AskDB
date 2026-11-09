const path = require("path");
require("dotenv").config({ path: path.resolve(__dirname, "../../../.env") });
require("dotenv").config();
const { Pool } = require("pg");

const pool = new Pool({
  connectionString: process.env.DB_CONNECTION_STRING,
  ssl: {
    rejectUnauthorized: false
  },
  max: 10,
  idleTimeoutMillis: 30000,
  connectionTimeoutMillis: 20000
});

const connectDb = async () => {
  const client = await pool.connect();
  try {
    await client.query("SELECT NOW()");
    // Ensure user_sessions table and schema_version column exist
    await client.query(`
      CREATE TABLE IF NOT EXISTS public.user_sessions (
        id SERIAL PRIMARY KEY,
        session_id VARCHAR(255) UNIQUE NOT NULL,
        user_id INT NOT NULL REFERENCES public.users(id) ON DELETE CASCADE,
        expires_at TIMESTAMP WITH TIME ZONE NOT NULL,
        created_at TIMESTAMP WITH TIME ZONE DEFAULT CURRENT_TIMESTAMP,
        last_active_at TIMESTAMP WITH TIME ZONE DEFAULT CURRENT_TIMESTAMP
      );
      CREATE INDEX IF NOT EXISTS idx_user_sessions_user_id ON public.user_sessions(user_id);
      CREATE INDEX IF NOT EXISTS idx_user_sessions_expires_at ON public.user_sessions(expires_at);
      ALTER TABLE public.database_connections ADD COLUMN IF NOT EXISTS schema_version INT DEFAULT 1;
    `);
    console.log("database connected and schema verified!");
  } finally {
    client.release();
  }
};

module.exports = { pool, connectDb };
