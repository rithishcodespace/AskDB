
#!/usr/bin/env bash
set -uo pipefail

# ==================================================
# AskDB Unified Backend Startup
# ==================================================

PORT="${PORT:-3000}"
MCP_PORT="${MCP_PORT:-8001}"

export PYTHONPATH="${PYTHONPATH:-/app/src/python}"
export PYTHONUNBUFFERED=1
export MCP_SERVER_URL="${MCP_SERVER_URL:-http://127.0.0.1:${MCP_PORT}/mcp}"

MCP_PID=""
NODE_PID=""
SHUTTING_DOWN=0

echo "=================================================="
echo " Starting AskDB Backend"
echo " Node.js Server Port: ${PORT}"
echo " FastMCP Server Port: ${MCP_PORT}"
echo " Environment:         ${NODE_ENV:-production}"
echo "=================================================="

# ==================================================
# Graceful Shutdown
# ==================================================

cleanup() {
    if [ "$SHUTTING_DOWN" -eq 1 ]; then
        return
    fi

    SHUTTING_DOWN=1

    echo "==> [AskDB] Shutting down services..."

    # Terminate both child processes.
    for PID in "$NODE_PID" "$MCP_PID"; do
        if [ -n "$PID" ] && kill -0 "$PID" 2>/dev/null; then
            kill -TERM "$PID" 2>/dev/null || true
        fi
    done

    # Wait for both processes to terminate.
    for PID in "$NODE_PID" "$MCP_PID"; do
        if [ -n "$PID" ]; then
            wait "$PID" 2>/dev/null || true
        fi
    done

    echo "==> [AskDB] Shutdown complete."
}

handle_signal() {
    echo "==> [AskDB] Received shutdown signal."
    cleanup
    exit 0
}

trap handle_signal SIGTERM SIGINT

# ==================================================
# 1. Start FastMCP Server
# ==================================================

echo "==> [AskDB] Launching FastMCP Server..."

python3 -u src/python/mcp/server.py &
MCP_PID=$!

echo "==> [AskDB] FastMCP PID: ${MCP_PID}"

# ==================================================
# 2. Wait for FastMCP Readiness
# ==================================================

echo "==> [AskDB] Waiting for FastMCP readiness..."

MCP_READY=0

for i in $(seq 1 30); do

    # Detect premature process termination.
    if ! kill -0 "$MCP_PID" 2>/dev/null; then
        echo "ERROR: FastMCP exited unexpectedly."
        wait "$MCP_PID"
        EXIT_CODE=$?
        cleanup
        exit "${EXIT_CODE:-1}"
    fi

    # Verify TCP port availability.
    if python3 -c "
import socket
s = socket.socket()
s.settimeout(1)
s.connect(('127.0.0.1', ${MCP_PORT}))
s.close()
" 2>/dev/null; then

        MCP_READY=1
        break
    fi

    sleep 1
done

if [ "$MCP_READY" -ne 1 ]; then
    echo "ERROR: FastMCP failed to become ready within 30 seconds."
    cleanup
    exit 1
fi

echo "==> [AskDB] FastMCP is ready on port ${MCP_PORT}."

# ==================================================
# 3. Start Express API Server
# ==================================================

echo "==> [AskDB] Launching Express API Server..."

node src/js/server.js &
NODE_PID=$!

echo "==> [AskDB] Express PID: ${NODE_PID}"

# ==================================================
# 4. Monitor Both Processes
# ==================================================

echo "==> [AskDB] Both services started."
echo "=================================================="

# Wait until either process exits.
wait -n "$NODE_PID" "$MCP_PID"
EXIT_CODE=$?

echo "ERROR: A backend process exited."
echo "Exit code: ${EXIT_CODE}"

# If one service crashes, terminate the entire container.
cleanup

exit "${EXIT_CODE:-1}"
