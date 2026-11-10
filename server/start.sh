
#!/usr/bin/env bash
set -uo pipefail

echo "=================================================="
echo " Starting AskDB Backend on Render"
echo " Node.js Server Port: ${PORT:-3000}"
echo " FastMCP Server Port: ${MCP_PORT:-8001}"
echo " Environment:         ${NODE_ENV:-production}"
echo "=================================================="

export PYTHONPATH="${PYTHONPATH:-/app/src/python}"
export PYTHONUNBUFFERED=1
export MCP_SERVER_URL="${MCP_SERVER_URL:-http://127.0.0.1:${MCP_PORT:-8001}/mcp}"

MCP_PID=""
NODE_PID=""
SHUTTING_DOWN=0

cleanup() {
    if [ "$SHUTTING_DOWN" -eq 1 ]; then
        return
    fi

    SHUTTING_DOWN=1

    echo "==> [AskDB] Shutting down services..."

    for PID in "$NODE_PID" "$MCP_PID"; do
        if [ -n "$PID" ] && kill -0 "$PID" 2>/dev/null; then
            kill -TERM "$PID" 2>/dev/null || true
        fi
    done

    for PID in "$NODE_PID" "$MCP_PID"; do
        if [ -n "$PID" ]; then
            wait "$PID" 2>/dev/null || true
        fi
    done

    echo "==> [AskDB] Shutdown complete."
}

trap cleanup SIGTERM SIGINT

# 1. Start FastMCP
echo "==> [AskDB] Starting FastMCP..."

python3 -u src/python/mcp/server.py &
MCP_PID=$!

# 2. Wait for FastMCP readiness
MCP_READY=0

for i in {1..30}; do

    if ! kill -0 "$MCP_PID" 2>/dev/null; then
        echo "ERROR: FastMCP process exited unexpectedly."
        wait "$MCP_PID"
        exit 1
    fi

    if python3 -c "
import socket
s = socket.socket()
s.settimeout(1)
s.connect(('127.0.0.1', ${MCP_PORT:-8001}))
s.close()
" 2>/dev/null; then
        MCP_READY=1
        break
    fi

    sleep 1
done

if [ "$MCP_READY" -ne 1 ]; then
    echo "ERROR: FastMCP failed to become ready."
    exit 1
fi

echo "==> [AskDB] FastMCP ready."

# 3. Start Express
echo "==> [AskDB] Starting Express API..."

node src/js/server.js &
NODE_PID=$!

# 4. Monitor both processes
wait -n "$NODE_PID" "$MCP_PID"
EXIT_CODE=$?

echo "ERROR: A backend process exited with code $EXIT_CODE"

cleanup
exit "$EXIT_CODE"
