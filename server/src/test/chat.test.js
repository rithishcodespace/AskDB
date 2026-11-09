const { test, describe, before, after } = require("node:test");
const assert = require("node:assert/strict");
const express = require("express");
const chatRoutes = require("../js/routes/chatRoutes");
const { pythonWorker } = require("../js/services/pythonWorker.service");

describe("Chat / Query API Tests (Real RAG Schema Retrieval)", () => {
  let app;
  let server;
  let baseUrl;

  before(async () => {
    pythonWorker.start();
    await pythonWorker.ping();

    app = express();
    app.use(express.json());
    app.use("/api/chat", chatRoutes);
    app.use("/query", chatRoutes);

    await new Promise((resolve) => {
      server = app.listen(0, () => {
        const port = server.address().port;
        baseUrl = `http://127.0.0.1:${port}`;
        resolve();
      });
    });
  });

  after(async () => {
    if (server) {
      await new Promise((resolve) => server.close(resolve));
    }
  });

  test("POST /query returns 200 with retrieved schema documents and context", async () => {
    const res = await fetch(`${baseUrl}/query`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ query: "Which department has highest average salary?" })
    });
    assert.equal(res.status, 200);
    const body = await res.json();
    assert.equal(body.success, true);
    assert.equal(body.query, "Which department has highest average salary?");
    assert.ok(Array.isArray(body.retrieved_documents), "retrieved_documents must be an array");
    assert.ok(typeof body.schema_context === "string", "schema_context must be a string");
    // Verify no mock data
    assert.equal(body.data.sql, undefined, "Mock SQL should not be present");
    assert.equal(body.data.columns, undefined, "Mock columns should not be present");
    assert.equal(body.data.rows, undefined, "Mock rows should not be present");
  });

  test("POST /api/chat/query works without login/auth headers and connects to retriever.py", async () => {
    const res = await fetch(`${baseUrl}/api/chat/query`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ prompt: "Count employees by department" })
    });
    assert.equal(res.status, 200);
    const body = await res.json();
    assert.equal(body.success, true);
    assert.equal(body.prompt, "Count employees by department");
    assert.ok(Array.isArray(body.retrieved_documents));
    assert.ok(typeof body.schema_context === "string");
  });
});
