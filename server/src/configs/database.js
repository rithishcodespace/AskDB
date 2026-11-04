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
    console.log("database connected!");
  } finally {
    client.release();
  }
};

module.exports = { pool, connectDb };
