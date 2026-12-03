const test = require("node:test");
const assert = require("node:assert/strict");
const {
  isTransientError,
  parseRetryAfterMs,
  computeBackoffDelayMs,
  retryWithBackoff,
} = require("../js/services/resilience/retry");
const {
  DependencyUnavailableError,
  createDependencyBreaker,
  executeWithBreaker,
  getCircuitBreakerHealth,
  registry,
} = require("../js/services/resilience/circuitBreaker.service");

function makeTransientError(msg = "Service unavailable", statusCode = 503, extra = {}) {
  const err = new Error(msg);
  err.statusCode = statusCode;
  Object.assign(err, extra);
  return err;
}

test("Exponential backoff with jitter & error classification", async (t) => {
  await t.test("1. Transient errors use bounded exponential backoff and respect Retry-After", async () => {
    const delays = [];
    let attempts = 0;

    const result = await retryWithBackoff(
      async () => {
        attempts++;
        if (attempts < 3) {
          throw makeTransientError("Rate limit exceeded", 429, {
            headers: { "retry-after": "0.1" },
          });
        }
        return "ok";
      },
      {
        maxRetries: 3,
        baseDelayMs: 50,
        maxDelayMs: 500,
        sleepFn: async (ms) => {
          delays.push(ms);
        },
      }
    );

    assert.equal(result, "ok");
    assert.equal(attempts, 3);
    assert.equal(delays.length, 2);
    // Retry-After 0.1s = 100ms, so each delay must be >= 100ms and <= 500ms
    assert.ok(delays[0] >= 100 && delays[0] <= 500);
    assert.ok(delays[1] >= 100 && delays[1] <= 500);

    // Check computeBackoffDelayMs bounds
    const bounded = computeBackoffDelayMs(5, { baseDelayMs: 100, maxDelayMs: 400 });
    assert.ok(bounded <= 400);
    assert.equal(parseRetryAfterMs({ headers: { "retry-after": "2" } }, 5000), 2000);
  });

  await t.test("2. Authentication and validation errors are not retried", async () => {
    let authCalls = 0;
    await assert.rejects(
      () =>
        retryWithBackoff(
          async () => {
            authCalls++;
            const err = new Error("Invalid API key");
            err.statusCode = 401;
            throw err;
          },
          { maxRetries: 3, sleepFn: async () => {} }
        ),
      /Invalid API key/
    );
    assert.equal(authCalls, 1);

    let valCalls = 0;
    await assert.rejects(
      () =>
        retryWithBackoff(
          async () => {
            valCalls++;
            const err = new Error("Bad request");
            err.statusCode = 400;
            throw err;
          },
          { maxRetries: 3, sleepFn: async () => {} }
        ),
      /Bad request/
    );
    assert.equal(valCalls, 1);
    assert.equal(isTransientError({ statusCode: 403, message: "Forbidden" }), false);
    assert.equal(isTransientError({ statusCode: 422, message: "Validation failed" }), false);
    assert.equal(isTransientError({ code: "ECONNRESET", message: "Connection reset" }), true);
  });

  await t.test("3. Stops retrying immediately if circuit is already open", async () => {
    let calls = 0;
    await assert.rejects(
      () =>
        retryWithBackoff(
          async () => {
            calls++;
            throw makeTransientError("503", 503);
          },
          {
            maxRetries: 3,
            isCircuitOpen: () => true,
            sleepFn: async () => {},
          }
        ),
      (err) => err.code === "EOPENBREAKER"
    );
    assert.equal(calls, 0);
  });
});

test("Opossum Circuit Breaker state transitions & independence", async (t) => {
  await t.test("1. Successful requests keep circuit closed", async () => {
    const { breaker } = createDependencyBreaker("llm", {
      volumeThreshold: 3,
      errorThresholdPercentage: 50,
      resetTimeout: 100,
    });

    for (let i = 0; i < 4; i++) {
      const res = await breaker.fire(async () => `ok-${i}`);
      assert.equal(res, `ok-${i}`);
    }
    assert.equal(breaker.opened, false);
    assert.equal(breaker.halfOpen, false);
    breaker.shutdown();
  });

  await t.test("2. Repeated failures open circuit and reject without calling dependency", async () => {
    const { breaker } = createDependencyBreaker("qdrant", {
      volumeThreshold: 3,
      errorThresholdPercentage: 50,
      rollingCountTimeout: 5000,
      resetTimeout: 200,
    });

    let depCalls = 0;
    for (let i = 0; i < 3; i++) {
      await assert.rejects(
        () =>
          breaker.fire(async () => {
            depCalls++;
            throw makeTransientError("Connection reset by peer", 503);
          }),
        /Connection reset by peer/
      );
    }

    assert.equal(breaker.opened, true);
    assert.equal(depCalls, 3);

    // Next call must be rejected immediately without invoking dependency
    await assert.rejects(
      () =>
        breaker.fire(async () => {
          depCalls++;
          return "should not run";
        }),
      (err) => err.code === "EOPENBREAKER"
    );
    assert.equal(depCalls, 3);
    breaker.shutdown();
  });

  await t.test("3. Half-open allows recovery attempt; success closes circuit; failure reopens circuit", async () => {
    const { breaker } = createDependencyBreaker("embedding", {
      volumeThreshold: 2,
      errorThresholdPercentage: 50,
      rollingCountTimeout: 5000,
      resetTimeout: 80,
    });

    // Trip the circuit
    for (let i = 0; i < 2; i++) {
      await assert.rejects(() =>
        breaker.fire(async () => {
          throw makeTransientError("Cohere 503", 503);
        })
      );
    }
    assert.equal(breaker.opened, true);

    // Wait for resetTimeout -> halfOpen
    await new Promise((r) => setTimeout(r, 110));
    assert.equal(breaker.halfOpen, true);

    // Failed recovery reopens the circuit
    await assert.rejects(() =>
      breaker.fire(async () => {
        throw makeTransientError("Still down", 503);
      })
    );
    assert.equal(breaker.opened, true);

    // Wait for resetTimeout again -> halfOpen
    await new Promise((r) => setTimeout(r, 110));
    assert.equal(breaker.halfOpen, true);

    // Successful recovery closes the circuit
    const recovered = await breaker.fire(async () => "recovered");
    assert.equal(recovered, "recovered");
    assert.equal(breaker.opened, false);
    assert.equal(breaker.halfOpen, false);
    breaker.shutdown();
  });

  await t.test("4. Failure of one dependency does not open unrelated circuit breakers", async () => {
    // Open only 'qdrant' in registry temporarily, then restore
    registry.qdrant.breaker.open();
    try {
      assert.equal(registry.qdrant.breaker.opened, true);
      assert.equal(registry.llm.breaker.opened, false);
      assert.equal(registry.embedding.breaker.opened, false);

      await assert.rejects(
        () => executeWithBreaker("qdrant", async () => "never"),
        (err) => err instanceof DependencyUnavailableError && err.dependency === "qdrant"
      );

      const llmRes = await executeWithBreaker("llm", async () => ({ sql: "SELECT 1" }));
      assert.deepEqual(llmRes, { sql: "SELECT 1" });

      const health = getCircuitBreakerHealth();
      assert.equal(health.qdrant.state, "open");
      assert.equal(health.llm.state, "closed");
      assert.equal(health.embedding.state, "closed");
    } finally {
      registry.qdrant.breaker.close();
    }
  });
});

