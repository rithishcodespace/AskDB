const path = require("path");
require("dotenv").config({ path: path.resolve(__dirname, "../../../.env") });
require("dotenv").config();
const { Pool } = require("pg");
const { ENCRYPTED_PREFIX, encryptCredential } = require("../utils/crypto");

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
    await migratePlaintextConnectionCredentials(client);
  } finally {
    client.release();
  }
};

/**
 * Safely encrypts any legacy plaintext credentials in public.database_connections
 * while preserving connection IDs and metadata. Idempotent.
 */
const migratePlaintextConnectionCredentials = async (dbClient = pool) => {
  try {
    const res = await dbClient.query(
      `SELECT id, password
       FROM public.database_connections
       WHERE password IS NOT NULL
         AND password <> ''
         AND password NOT LIKE $1`,
      [`${ENCRYPTED_PREFIX}%`]
    );

    if (!res.rows || res.rows.length === 0) {
      return { migrated: 0 };
    }

    let migrated = 0;
    for (const row of res.rows) {
      const encrypted = encryptCredential(row.password);
      await dbClient.query(
        "UPDATE public.database_connections SET password = $1 WHERE id = $2",
        [encrypted, row.id]
      );
      migrated += 1;
    }

    console.log(`[security] Migrated ${migrated} plaintext connection credential(s) to encrypted storage.`);
    return { migrated };
  } catch (err) {
    console.warn("[security] Credential migration notice:", err.message);
    return { migrated: 0, error: err.message };
  }
};

module.exports = { pool, connectDb, migratePlaintextConnectionCredentials };
