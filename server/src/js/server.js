require("dotenv").config();
const express = require("express");
const app = express();
const createError = require("http-errors");
const morgan = require("morgan");
const cors = require("cors");
const cookieParser = require("cookie-parser");
const authRoutes = require("./routes/authRoutes");
const chatRoutes = require("./routes/chatRoutes");
const connectionRoutes = require("./routes/connectionRoutes");
const historyRoutes = require("./routes/historyRoutes");
const schemaRoutes = require("./routes/schemaRoutes");
const {pool, connectDb} = require("../src/configs/database");
const PORT = process.env.PORT || 3000;

app.use(cors({
    origin: true,
    credentials:true,
    methods:["GET", "POST", "PUT", "DELETE", "OPTIONS", "PATCH"],
    allowedHeaders: ["Content-Type", "Authorization", "x-user-id"]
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
});

// Auth Routes (Google Login)
app.use("/api/auth", authRoutes);

// Chat Routes
app.use("/api/chat", chatRoutes);

// Connection Routes
app.use("/api/connections", connectionRoutes);

// Query History Routes
app.use("/api/history", historyRoutes);

// Schema Routes
app.use("/api/schema", schemaRoutes);

// 404 handler for unmatched API routes
app.use((req, res, next) => {
    if (req.path.startsWith("/api/")) {
        return res.status(404).json({
            success: false,
            message: `Route ${req.method} ${req.originalUrl} not found`
        });
    }
    next();
});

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

connectDb()
    .then(() => {
        app.listen(PORT, () => {
            console.log(`server is running on http://${process.env.HOST}:${PORT}`);
        })
    })
    .catch((error) => {
        console.error("Database connection failed:", error.message);
        process.exit(1);
    });