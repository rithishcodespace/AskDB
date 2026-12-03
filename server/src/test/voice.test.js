const test = require("node:test");
const assert = require("node:assert/strict");
const http = require("node:http");
const { WebSocket } = require("ws");
const {
  DEFAULT_LANGUAGE,
  DATABASE_KEYTERMS,
  isSupportedAudioMimeType,
  buildDeepgramListenConfig,
  mapDeepgramError,
} = require("../js/services/deepgram.service");
const { attachVoiceWebSocketServer } = require("../js/routes/voice.routes");

test("Deepgram Nova-3 configuration & error mapping", async (t) => {
  await t.test("1. Builds Nova-3 en-IN config without linear16 or manual sample_rate for MediaRecorder webm/opus", () => {
    const config = buildDeepgramListenConfig({ mimeType: "audio/webm;codecs=opus" });
    assert.equal(config.model, "nova-3");
    assert.equal(config.language, DEFAULT_LANGUAGE);
    assert.equal(config.language, "en-IN");
    assert.equal(config.interim_results, true);
    assert.equal(config.punctuate, true);
    assert.equal(config.smart_format, true);
    assert.equal(config.encoding, undefined);
    assert.equal(config.sample_rate, undefined);
    assert.ok(Array.isArray(config.queryParams.keyterm));
    assert.ok(config.queryParams.keyterm.includes("SQL"));
    assert.equal(config.queryParams.keyterm.length, DATABASE_KEYTERMS.length);
  });

  await t.test("2. Validates supported and unsupported browser audio MIME types", () => {
    assert.equal(isSupportedAudioMimeType("audio/webm;codecs=opus"), true);
    assert.equal(isSupportedAudioMimeType("audio/ogg;codecs=opus"), true);
    assert.equal(isSupportedAudioMimeType("audio/mp4"), true);
    assert.equal(isSupportedAudioMimeType("audio/x-raw-unsupported"), false);
    assert.throws(
      () => buildDeepgramListenConfig({ mimeType: "audio/x-raw-unsupported" }),
      (err) => err.code === "UNSUPPORTED_AUDIO_FORMAT"
    );
  });

  await t.test("3. Maps Deepgram API auth and quota errors safely", () => {
    const authErr = mapDeepgramError({ statusCode: 401, message: "Invalid credentials" });
    assert.equal(authErr.code, "DEEPGRAM_AUTH_ERROR");

    const quotaErr = mapDeepgramError({ statusCode: 429, message: "Quota exceeded" });
    assert.equal(quotaErr.code, "DEEPGRAM_QUOTA_EXCEEDED");

    const formatErr = mapDeepgramError({ statusCode: 400, message: "Corrupt audio stream" });
    assert.equal(formatErr.code, "UNSUPPORTED_AUDIO_FORMAT");
  });
});

test("Voice WebSocket proxy lifecycle", async (t) => {
  const prevKey = process.env.DEEPGRAM_API_KEY;
  process.env.DEEPGRAM_API_KEY = "test-deepgram-key";

  let server;
  let wss;
  let port;
  let authShouldPass = true;
  const sessionEvents = [];

  const mockCreateSession = async ({ mimeType, onOpen, onTranscript, onClose }) => {
    sessionEvents.push({ type: "created", mimeType });
    let open = true;
    const handle = {
      isOpen: () => open,
      sendAudio: (chunk) => {
        sessionEvents.push({ type: "audio", bytes: chunk.length });
        onTranscript?.({
          transcript: "show total revenue",
          isFinal: false,
          speechFinal: false,
          confidence: 0.85,
        });
      },
      finalize: () => {
        sessionEvents.push({ type: "finalize" });
        onTranscript?.({
          transcript: "Show total revenue by month",
          isFinal: true,
          speechFinal: true,
          confidence: 0.98,
        });
        open = false;
        onClose?.({ code: 1000 });
      },
      close: () => {
        sessionEvents.push({ type: "close" });
        open = false;
      },
    };
    setImmediate(() => onOpen?.());
    return handle;
  };

  t.before(async () => {
    server = http.createServer();
    wss = attachVoiceWebSocketServer(server, {
      authenticate: async () =>
        authShouldPass ? { user: { id: 42, email: "tester@askdb.local" } } : { user: null, error: "Unauthorized" },
      createSession: mockCreateSession,
    });
    await new Promise((resolve) => server.listen(0, "127.0.0.1", resolve));
    port = server.address().port;
  });

  t.after(async () => {
    if (prevKey === undefined) delete process.env.DEEPGRAM_API_KEY;
    else process.env.DEEPGRAM_API_KEY = prevKey;
    wss.clients.forEach((c) => c.terminate());
    wss.close();
    await new Promise((resolve) => server.close(resolve));
  });

  await t.test("1. Rejects unauthenticated WebSocket upgrade", async () => {
    authShouldPass = false;
    await assert.rejects(
      () =>
        new Promise((resolve, reject) => {
          const ws = new WebSocket(`ws://127.0.0.1:${port}/api/voice/stream`);
          ws.on("open", () => resolve("opened"));
          ws.on("error", reject);
        }),
      /401|Unexpected server response/
    );
    authShouldPass = true;
  });

  await t.test("2. Streams audio, forwards interim/final transcripts, and blocks duplicate sessions", async () => {
    sessionEvents.length = 0;
    const messages = [];
    const ws = new WebSocket(`ws://127.0.0.1:${port}/api/voice/stream`);

    await new Promise((resolve, reject) => {
      ws.on("open", resolve);
      ws.on("error", reject);
    });

    ws.on("message", (raw) => {
      messages.push(JSON.parse(raw.toString()));
    });

    ws.send(JSON.stringify({ type: "start", mimeType: "audio/webm;codecs=opus", language: "en-IN" }));
    await new Promise((r) => setTimeout(r, 40));

    // Attempt duplicate start while active
    ws.send(JSON.stringify({ type: "start", mimeType: "audio/webm;codecs=opus" }));
    await new Promise((r) => setTimeout(r, 20));

    // Send binary audio chunk
    ws.send(Buffer.from([1, 2, 3, 4, 5]));
    await new Promise((r) => setTimeout(r, 20));

    // Stop and finalize
    ws.send(JSON.stringify({ type: "stop" }));
    await new Promise((r) => setTimeout(r, 40));

    ws.close();

    assert.ok(messages.some((m) => m.type === "ready"));
    assert.ok(messages.some((m) => m.type === "error" && m.code === "DUPLICATE_SESSION"));
    assert.ok(messages.some((m) => m.type === "transcript" && m.isFinal === false && m.transcript === "show total revenue"));
    assert.ok(
      messages.some(
        (m) => m.type === "transcript" && m.isFinal === true && m.transcript === "Show total revenue by month"
      )
    );
    assert.ok(messages.some((m) => m.type === "closed"));
    assert.ok(sessionEvents.some((e) => e.type === "audio" && e.bytes === 5));
  });

  await t.test("3. Reports empty_audio when stopped without audio chunks and supports cancel", async () => {
    const messages = [];
    const ws = new WebSocket(`ws://127.0.0.1:${port}/api/voice/stream`);

    await new Promise((resolve, reject) => {
      ws.on("open", resolve);
      ws.on("error", reject);
    });

    ws.on("message", (raw) => {
      messages.push(JSON.parse(raw.toString()));
    });

    ws.send(JSON.stringify({ type: "start", mimeType: "audio/webm;codecs=opus" }));
    await new Promise((r) => setTimeout(r, 30));
    ws.send(JSON.stringify({ type: "stop" }));
    await new Promise((r) => setTimeout(r, 30));

    assert.ok(messages.some((m) => m.type === "empty_audio"));

    ws.send(JSON.stringify({ type: "start", mimeType: "audio/webm;codecs=opus" }));
    await new Promise((r) => setTimeout(r, 30));
    ws.send(JSON.stringify({ type: "cancel" }));
    await new Promise((r) => setTimeout(r, 30));

    assert.ok(messages.some((m) => m.type === "cancelled"));
    ws.close();
  });
});

