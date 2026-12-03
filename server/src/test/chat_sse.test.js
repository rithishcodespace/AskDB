const { test, describe, before, after } = require("node:test");
const assert = require("node:assert/strict");
const express = require("express");
const chatRoutes = require("../js/routes/chatRoutes");
const { pythonWorker } = require("../js/services/pythonWorker.service");

function parseSseEvents(rawText) {
  const blocks = rawText.split(/\r?\n\r?\n/).filter((b) => b.trim());
  return blocks.map((block) => {
    const lines = block.split(/\r?\n/);
    let event = "message";
    const dataLines = [];
    for (const line of lines) {
      if (line.startsWith("event:")) event = line.slice(6).trim();
      else if (line.startsWith("data:")) dataLines.push(line.slice(5).trim());
    }
    return { event, data: JSON.parse(dataLines.join("\n")) };
  });
}

describe("Chat SSE Agent Progress Streaming Tests", () => {
  let app;
  let server;
  let baseUrl;
  let origRunAgent;
  let origValidateInput;

  before(async () => {
    origRunAgent = pythonWorker.runAgent.bind(pythonWorker);
    origValidateInput = pythonWorker.validateInput.bind(pythonWorker);

    pythonWorker.validateInput = async () => ({ allowed: true });
    pythonWorker.runAgent = async (prompt, options = {}) => {
      const emit = (node, status, message) => {
        options.onProgress?.({
          node,
          status,
          message,
          timestamp: new Date().toISOString(),
        });
      };

      emit("Retrieving Schema", "started", "Retrieving schema...");
      emit("Retrieving Schema", "completed", "Schema loaded.");
      emit("Generating SQL", "started", "Generating SQL...");
      emit("Generating SQL", "completed", "SQL generated.");
      emit("Validating AST", "started", "Validating AST...");
      emit("Validating AST", "completed", "AST valid.");
      emit("Executing SQL", "started", "Executing SQL...");
      emit("Executing SQL", "completed", "Executed.");
      emit("Building Chart", "started", "Building chart...");
      emit("Building Chart", "completed", "Chart ready.");

      return {
        success: true,
        sql: "SELECT COUNT(*) AS total FROM orders;",
        columns: ["total"],
        rows: [{ total: 42 }],
        answer: "There are 42 orders.",
        textResult: "There are 42 orders.",
        retrieved_documents: [{ table_name: "orders" }],
        schema_context: "orders(id, total)",
      };
    };

    app = express();
    app.use(express.json());
    app.use("/api/chat", chatRoutes);

    await new Promise((resolve) => {
      server = app.listen(0, () => {
        baseUrl = `http://127.0.0.1:${server.address().port}`;
        resolve();
      });
    });
  });

  after(async () => {
    pythonWorker.runAgent = origRunAgent;
    pythonWorker.validateInput = origValidateInput;
    if (server) {
      await new Promise((resolve) => server.close(resolve));
    }
  });

  test("1. Streams all 5 LangGraph progress stages, final result, and done event over SSE", async () => {
    const res = await fetch(`${baseUrl}/api/chat/query`, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Accept: "text/event-stream",
      },
      body: JSON.stringify({
        prompt: "How many orders are there?",
        connectionId: "conn-101",
        stream: true,
      }),
    });

    assert.equal(res.status, 200);
    assert.ok(res.headers.get("content-type").includes("text/event-stream"));
    assert.equal(res.headers.get("cache-control"), "no-cache, no-transform");

    const text = await res.text();
    const events = parseSseEvents(text);

    const progressEvents = events.filter((e) => e.event === "progress");
    const resultEvent = events.find((e) => e.event === "result");
    const doneEvent = events.find((e) => e.event === "done");

    assert.equal(progressEvents.length, 10);
    assert.deepEqual(
      progressEvents.filter((e) => e.data.status === "completed").map((e) => e.data.node),
      ["Retrieving Schema", "Generating SQL", "Validating AST", "Executing SQL", "Building Chart"]
    );
    assert.ok(resultEvent, "Expected final result SSE event");
    assert.equal(resultEvent.data.success, true);
    assert.equal(resultEvent.data.sql, "SELECT COUNT(*) AS total FROM orders;");
    assert.equal(resultEvent.data.answer, "There are 42 orders.");
    assert.ok(doneEvent, "Expected done SSE event");
    assert.equal(doneEvent.data.success, true);
  });

  test("2. Preserves standard JSON response when Accept is application/json", async () => {
    const res = await fetch(`${baseUrl}/api/chat/query`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        prompt: "How many orders are there?",
        connectionId: "conn-101",
      }),
    });

    assert.equal(res.status, 200);
    assert.ok(res.headers.get("content-type").includes("application/json"));
    const body = await res.json();
    assert.equal(body.success, true);
    assert.equal(body.sql, "SELECT COUNT(*) AS total FROM orders;");
  });
});

