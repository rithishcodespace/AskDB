# ==============================================================================
# AskDB Unified Backend Dockerfile (Node.js + FastMCP Python Server)
# Optimized for Render Web Service deployment
# ==============================================================================

# Base image with Python 3.12 (Debian Bookworm)
FROM python:3.12-slim-bookworm

# Global Environment Configuration
ENV PYTHONUNBUFFERED=1 \
    PYTHONDONTWRITEBYTECODE=1 \
    NODE_ENV=production \
    PORT=3000 \
    MCP_PORT=8001 \
    PYTHONPATH="/app/src/python" \
    PYTHON_BIN="python3"

WORKDIR /app

# 1. Install system utilities and Node.js 20 LTS via official NodeSource repository
RUN apt-get update && apt-get install -y --no-install-recommends \
    curl \
    ca-certificates \
    gnupg \
    build-essential \
    libpq-dev \
    && mkdir -p /etc/apt/keyrings \
    && curl -fsSL https://deb.nodesource.com/gpgkey/nodesource-repo.gpg.key | gpg --dearmor -o /etc/apt/keyrings/nodesource.gpg \
    && echo "deb [signed-by=/etc/apt/keyrings/nodesource.gpg] https://deb.nodesource.com/node_20.x nodistro main" | tee /etc/apt/sources.list.d/nodesource.list \
    && apt-get update \
    && apt-get install -y --no-install-recommends nodejs \
    && apt-get purge -y --auto-remove gnupg \
    && rm -rf /var/lib/apt/lists/*

# 2. Leverage uv for ultra-fast, deterministic Python dependency resolution
COPY --from=ghcr.io/astral-sh/uv:latest /uv /bin/uv

# 3. Cache & Install Python Dependencies
COPY pyproject.toml requirements.txt ./
RUN uv pip install --system --no-cache -r requirements.txt

# 4. Cache & Install Node.js Production Dependencies
COPY package.json package-lock.json ./
RUN npm ci --omit=dev

# 5. Copy Application Source Code and Startup Script
COPY src/ ./src/
COPY start.sh ./start.sh

RUN chmod +x ./start.sh

# 6. Expose default HTTP Port for Render
EXPOSE 3000

# 7. Built-in Container Health Check against Express /health route
HEALTHCHECK --interval=30s --timeout=5s --start-period=15s --retries=3 \
  CMD curl -f http://localhost:${PORT:-3000}/health || exit 1

# 8. Start both FastMCP server and Node.js server via unified entrypoint
CMD ["./start.sh"]

