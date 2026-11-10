#!/usr/bin/env bash
set -eo pipefail

echo "=================================================="
echo " Starting AskDB Backend on Render"
echo " Node.js Server Port: ${PORT:-3000}"
echo " FastMCP Server Port: ${MCP_PORT:-8001}"
echo " Environment:         ${NODE_ENV:-production}"
echo "=================================================="

export PYTHONPATH="${PYTHONPATH:-/app/src/python}"
export PYTHONUNBUFFERED=1
export MCP_SERVER_URL="${MCP_SERVER_URL:-http://127.0.0.1:8001/mcp}"

# Graceful cleanup handler for SIGTERM and SIGINT
cleanup() {
  echo "==> [AskDB] Shutdown signal received. Terminating services cleanly..."
  if [ -n "$MCP_PID" ]; then
    kill -TERM "$MCP_PID" 2>/dev/null || true
  fi
  if [ -n "$NODE_PID" ]; then
    kill -TERM "$NODE_PID" 2>/dev/null || true
  fi
  wait 2>/dev/null || true
  echo "==> [AskDB] All services stopped."
  exit 0
}

trap cleanup SIGTERM SIGINT

# 1. Start FastMCP Server in the background
echo "==> [AskDB] Launching FastMCP Server on 127.0.0.1:${MCP_PORT:-8001}..."
python3 -u src/python/mcp/server.py &
MCP_PID=$!

# 2. Wait for FastMCP Server to be ready
echo "==> [AskDB] Verifying FastMCP socket availability..."
MCP_READY=0
for i in {1..20}; do
  if python3 -c "import socket; s = socket.socket(); s.settimeout(1); s.connect(('127.0.0.1', ${MCP_PORT:-8001})); s.close()" 2>/dev/null; then
    MCP_READY=1
    break
  fi
  sleep 0.5
done

if [ "$MCP_READY" -eq 1 ]; then
  echo "==> [AskDB] FastMCP Server is ready at http://127.0.0.1:${MCP_PORT:-8001}/mcp"
else
  echo "==> [AskDB] FastMCP Server process started (PID: $MCP_PID), proceeding..."
fi

# 3. Start Express.js Server in the foreground
echo "==> [AskDB] Launching Express.js API Server on port ${PORT:-3000}..."
node src/js/server.js &
NODE_PID=$!

# Wait for either service to exit (if one crashes, container restarts)
wait -n "$NODE_PID" "$MCP_PID"
EXIT_CODE=$?

cleanup
exit $EXIT_CODE

