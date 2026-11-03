require("dotenv").config();
const express = require("express");
const app = express();
const createError = require("http-errors");
const morgan = require("morgan");
const cors = require("cors");
const cookieParser = require("cookie-parser")
const PORT = process.env.PORT || 3000;

app.use(cors({
    origin: true,
    credentials:true,
    methods:["GET", "POST", "PUT", "DELETE", "OPTIONS", "PATCH"],
    allowedHeaders: ["Content-Type", "Authorization"]
}));

app.use(express.json());
app.use(morgan("dev"));
app.use(cookieParser());

app.get("/health", (req,res, next) => {
    try{
        res.status(200).json({
            status: "UP",
            message: "Server is running",
            timestamp: new Date().toISOString(),
        })
    }
    catch(error){
        next(error);
    }
})

// error handler
// error handler
app.use((error, req, res, next) => {
    console.error('Error:', error);
    res.status(error.status || 500);
    res.send({
        error: {
            status: error.status || 500,
            message: error.message
        }
    });
});

app.listen(PORT, () => {
    console.log(`server running on https://${process.env.host}:${PORT}}`);
})