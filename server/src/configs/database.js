require("dotenv").config();
const {Pool} = require("pg");
const createError = require("http-errors");

const pool = new Pool({
    connectionString: process.env.DATABASE_URL,
    ssl: {
        rejectUnauthorized: false
    },
    max: 10,
    idleTimeoutMillis: 30000,
    connectionTimeoutMillis: 5000
});

const connectDb = async () => {
    try{
        const client = await pool.connect();
        const resul = client.query("select now()");
        console.log("database connected!");
    }
    catch(error){
        next(error);
    }
}

module.exports = {pool, connectDb};