
#!/usr/bin/env bash

set -uo pipefail

# ============================================================
# AskDB - Unified Backend Startup Script
# ============================================================

PORT="${PORT:-3000}"
MCP_PORT="${MCP_PORT:-8001}"
STARTUP_TIMEOUT=30

export PYTHONPATH="${PYTHONPATH:-/app/src/python}"
export PYTHONUNBUFFERED=1
export MCP_SERVER_URL="${MCP_SERVER_URL:-http://127.0.0.1:${MCP_PORT}/mcp}"

MCP_PID=""
NODE_PID=""
KAFKA_CONSUMER_PID=""
SHUTTING_DOWN=0

# ============================================================
# Logging
# ============================================================

log() {
    echo "[$(date '+%Y-%m-%d %H:%M:%S')] [AskDB] $*"
}

log "=================================================="
log "Starting AskDB Backend"
log "Node.js Port : ${PORT}"
log "FastMCP Port : ${MCP_PORT}"
log "Environment  : ${NODE_ENV:-production}"
log "=================================================="

# ============================================================
# Graceful Shutdown
# ============================================================

cleanup() {
    if [ "$SHUTTING_DOWN" -eq 1 ]; then
        return
    fi

    SHUTTING_DOWN=1

    log "Initiating graceful shutdown..."

    # Send termination signals to child processes.
    for PID in "$NODE_PID" "$KAFKA_CONSUMER_PID" "$MCP_PID"; do
        if [ -n "$PID" ] && kill -0 "$PID" 2>/dev/null; then
            log "Stopping process ${PID}..."
            kill -TERM "$PID" 2>/dev/null || true
        fi
    done

    # Reap child processes.
    for PID in "$NODE_PID" "$KAFKA_CONSUMER_PID" "$MCP_PID"; do
        if [ -n "$PID" ]; then
            wait "$PID" 2>/dev/null || true
        fi
    done

    log "All backend processes stopped."
}

handle_signal() {
    log "Received termination signal."
    cleanup
    exit 0
}

trap handle_signal SIGTERM SIGINT

# ============================================================
# 1. Start FastMCP Server
# ============================================================

log "Starting FastMCP server..."

python3 -u src/python/mcp/server.py &
MCP_PID=$!

log "FastMCP PID: ${MCP_PID}"

# ============================================================
# 2. Wait for FastMCP Readiness
# ============================================================

log "Waiting for FastMCP on port ${MCP_PORT}..."

MCP_READY=0

for ((i = 1; i <= STARTUP_TIMEOUT; i++)); do

    # Check whether FastMCP is still alive.
    if ! kill -0 "$MCP_PID" 2>/dev/null; then
        log "ERROR: FastMCP exited during startup."

        wait "$MCP_PID"
        EXIT_CODE=$?

        cleanup
        exit "${EXIT_CODE:-1}"
    fi

    # Check TCP connectivity.
    if python3 -c "
import socket
with socket.create_connection(('127.0.0.1', ${MCP_PORT}), timeout=1):
    pass
" 2>/dev/null; then

        MCP_READY=1
        break
    fi

    sleep 1
done

if [ "$MCP_READY" -ne 1 ]; then
    log "ERROR: FastMCP did not become ready within ${STARTUP_TIMEOUT} seconds."

    cleanup
    exit 1
fi

log "FastMCP is accepting TCP connections."

# ============================================================
# 3. Start Kafka Schema Consumer (Optional)
# ============================================================

if [ -n "${KAFKA_BROKERS:-}" ]; then
    log "Starting Kafka schema consumer..."
    python3 -u src/python/rag/kafka_consumer.py &
    KAFKA_CONSUMER_PID=$!
    log "Kafka consumer PID: ${KAFKA_CONSUMER_PID}"
else
    log "KAFKA_BROKERS not set; skipping Kafka schema consumer."
fi

# ============================================================
# 4. Start Express API Server
# ============================================================

log "Starting Express API server..."

node src/js/server.js &
NODE_PID=$!

log "Express PID: ${NODE_PID}"

# Give Express a moment to detect immediate startup failures.
sleep 2

if ! kill -0 "$NODE_PID" 2>/dev/null; then
    log "ERROR: Express exited immediately."

    wait "$NODE_PID"
    EXIT_CODE=$?

    cleanup
    exit "${EXIT_CODE:-1}"
fi

# ============================================================
# 5. Monitor Core Processes
# ============================================================

log "=================================================="
log "AskDB backend started successfully."
log "Express API    : ${PORT}"
log "FastMCP        : ${MCP_PORT}"
log "Kafka Consumer : ${KAFKA_CONSUMER_PID:-disabled}"
log "=================================================="

# Wait until either backend process exits.
wait -n "$NODE_PID" "$MCP_PID"
EXIT_CODE=$?

log "ERROR: A backend process exited unexpectedly."
log "Exit code: ${EXIT_CODE}"

# Stop the remaining service and terminate the container.
cleanup

exit "${EXIT_CODE:-1}"
