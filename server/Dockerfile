
# ==============================================================================
# AskDB Unified Backend Dockerfile
# Node.js + FastMCP Python Server
# Optimized for Render Web Service
# ==============================================================================

FROM python:3.12-slim-bookworm

# ============================================================
# Environment Configuration
# ============================================================

ENV PYTHONUNBUFFERED=1 \
    PYTHONDONTWRITEBYTECODE=1 \
    NODE_ENV=production \
    PORT=3000 \
    MCP_PORT=8001 \
    PYTHONPATH=/app/src/python \
    PYTHON_BIN=python3

WORKDIR /app

# ============================================================
# 1. Install System Dependencies + Node.js 22 LTS
# ============================================================

RUN apt-get update && apt-get install -y --no-install-recommends \
    curl \
    ca-certificates \
    gnupg \
    build-essential \
    libpq-dev \
    && mkdir -p /etc/apt/keyrings \
    && curl -fsSL https://deb.nodesource.com/gpgkey/nodesource-repo.gpg.key \
       | gpg --dearmor -o /etc/apt/keyrings/nodesource.gpg \
    && echo "deb [signed-by=/etc/apt/keyrings/nodesource.gpg] https://deb.nodesource.com/node_22.x nodistro main" \
       > /etc/apt/sources.list.d/nodesource.list \
    && apt-get update \
    && apt-get install -y --no-install-recommends nodejs \
    && apt-get purge -y --auto-remove gnupg \
    && rm -rf /var/lib/apt/lists/*

# Verify installed runtime versions.
RUN node --version && npm --version && python3 --version

# ============================================================
# 2. Install uv
# ============================================================

COPY --from=ghcr.io/astral-sh/uv:latest /uv /bin/uv

# ============================================================
# 3. Install Python Dependencies
# ============================================================

COPY pyproject.toml requirements.txt ./

RUN uv pip install --system --no-cache -r requirements.txt

# ============================================================
# 4. Install Node.js Production Dependencies
# ============================================================

COPY package.json package-lock.json ./

RUN npm ci --omit=dev

# ============================================================
# 5. Copy Application Source Code
# ============================================================

COPY src/ ./src/

# ============================================================
# 6. Copy and Normalize Startup Script
# ============================================================

COPY start.sh ./start.sh

RUN sed -i 's/\r$//' ./start.sh && \
    sed -i '1s/^\xEF\xBB\xBF//' ./start.sh && \
    chmod +x ./start.sh

# ============================================================
# 7. Create Non-root Application User
# ============================================================

RUN useradd --system --create-home --uid 10001 appuser && \
    chown -R appuser:appuser /app

USER appuser

# ============================================================
# 8. Expose Application Port
# ============================================================

EXPOSE 3000

# ============================================================
# 9. Container Health Check
# ============================================================

HEALTHCHECK --interval=30s \
    --timeout=5s \
    --start-period=60s \
    --retries=3 \
    CMD curl -fsS http://127.0.0.1:${PORT:-3000}/health || exit 1

# ============================================================
# 10. Start AskDB
# ============================================================

CMD ["bash", "./start.sh"]
