require("dotenv").config();
const crypto = require("crypto");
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
const { router: voiceRoutes, attachVoiceWebSocketServer } = require("./routes/voice.routes");
const {pool, connectDb} = require("./configs/database");
const { pythonWorker } = require("./services/pythonWorker.service");
const { startSessionCleanupWorker, stopSessionCleanupWorker } = require("./services/sessionCleanup.service");
const { startSchemaCronWorker, stopSchemaCronWorker } = require("./services/schemaCron.service");
const { requireAuth } = require("./middlewares/authMiddleware");
const { getCircuitBreakerHealth } = require("./services/resilience/circuitBreaker.service");
const { disconnectRedis } = require("./services/redisCache.service");
const { connectKafkaProducer, disconnectKafkaProducer } = require("./services/kafkaProducer.service");
const { register, getBoundedRouteLabel, recordHttpRequest } = require("./services/metrics.service");
const PORT = process.env.PORT || 3000;

app.set("trust proxy", 1);

app.use(cors({
    origin: true,
    credentials:true,
    methods:["GET", "POST", "PUT", "DELETE", "OPTIONS", "PATCH"],
    allowedHeaders: ["Content-Type", "Authorization", "x-user-id", "x-request-id", "x-correlation-id"]
}));

app.use(express.json());
app.use(morgan("dev"));
app.use(cookieParser());

// Lightweight HTTP request-timing middleware for Prometheus metrics
app.use((req, res, next) => {
    if (req.path === "/metrics" || req.path === "/health") {
        return next();
    }
    const startNs = process.hrtime.bigint();
    res.on("finish", () => {
        const durationSeconds = Number(process.hrtime.bigint() - startNs) / 1e9;
        recordHttpRequest({
            method: req.method,
            route: getBoundedRouteLabel(req),
            statusCode: res.statusCode,
            durationSeconds,
        });
    });
    next();
});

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

// Prometheus Metrics Endpoint (Bearer-token protected for Grafana Cloud scraping)
app.get("/metrics", async (req, res, next) => {
    try {
        const expectedToken = (process.env.METRICS_BEARER_TOKEN || "").trim();
        if (!expectedToken) {
            return res.status(503).json({
                success: false,
                message: "Metrics endpoint is not configured.",
            });
        }

        const authHeader = String(req.headers.authorization || "");
        const providedToken = authHeader.startsWith("Bearer ")
            ? authHeader.slice(7).trim()
            : "";

        const expectedBuf = Buffer.from(expectedToken, "utf8");
        const providedBuf = Buffer.from(providedToken, "utf8");

        if (
            !providedToken ||
            expectedBuf.length !== providedBuf.length ||
            !crypto.timingSafeEqual(providedBuf, expectedBuf)
        ) {
            return res.status(401).json({
                success: false,
                message: "Unauthorized",
            });
        }

        res.set("Content-Type", register.contentType);
        res.status(200).send(await register.metrics());
    } catch (error) {
        next(error);
    }
});

// Internal authenticated diagnostic endpoint for inspecting circuit breaker states
app.get("/api/health/circuits", requireAuth, (req, res) => {
    res.status(200).json({
        success: true,
        status: "UP",
        timestamp: new Date().toISOString(),
        circuits: getCircuitBreakerHealth(),
    });
});

// Auth Routes (Google Login)
app.use("/api/auth", authRoutes);

// Chat & Query Execution Routes (supports POST /query, POST /api/query, POST /chat, and POST /api/chat/query)
app.use("/api/chat", chatRoutes);
app.use("/api/query", chatRoutes);

// Connection Routes
app.use("/api/connections", connectionRoutes);

// Query History Routes
app.use("/api/history", historyRoutes);

// Schema Routes
app.use("/api/schema", schemaRoutes);

// Voice Transcription Routes
app.use("/api/voice", voiceRoutes);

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
        // Start persistent Python SQLAlchemy worker
        pythonWorker.start();

        // Start scheduled background session cleanup worker (every 60 seconds)
        startSessionCleanupWorker(60000);

        // Start daily 12:00 schema extraction cron worker
        startSchemaCronWorker();

        // Connect Kafka producer (if KAFKA_BROKERS is configured)
        connectKafkaProducer();

        const server = app.listen(PORT, "0.0.0.0", () => {
            console.log(`server is running on http://${process.env.HOST}:${PORT}`);
        });

        const voiceWss = attachVoiceWebSocketServer(server);

        const handleShutdown = () => {
            console.log("Shutting down server...");
            stopSchemaCronWorker();
            stopSessionCleanupWorker();
            pythonWorker.stop();
            voiceWss.clients.forEach((client) => client.terminate());
            voiceWss.close();
            server.close(() => {
                Promise.allSettled([pool.end(), disconnectRedis(), disconnectKafkaProducer()]).finally(() => process.exit(0));
            });
        };

        process.on("SIGINT", handleShutdown);
        process.on("SIGTERM", handleShutdown);
    })
    .catch((error) => {
        console.error("Database connection failed:", error.message);
        pythonWorker.stop();
        process.exit(1);
    });