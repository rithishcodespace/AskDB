const express = require("express");
const { WebSocketServer, WebSocket } = require("ws");
const { requireAuth, authenticateWebSocket } = require("../middlewares/authMiddleware");
const { voiceLimiter, createWsUpgradeLimiter } = require("../middlewares/rateLimitMiddleware");
const {
  DEFAULT_LANGUAGE,
  isDeepgramConfigured,
  isSupportedAudioMimeType,
  mapDeepgramError,
  createLiveTranscriptionSession,
} = require("../services/deepgram.service");

const router = express.Router();

const MAX_AUDIO_CHUNK_BYTES = 512 * 1024;
const MAX_PENDING_CHUNKS = 25;
const FINALIZE_TIMEOUT_MS = 3000;

router.use(voiceLimiter);

/**
 * GET /api/voice/status
 * Reports whether Deepgram Nova-3 voice transcription is configured without exposing any secrets.
 */
router.get("/status", requireAuth, (req, res) => {
  res.status(200).json({
    success: true,
    configured: isDeepgramConfigured(),
    model: "nova-3",
    language: DEFAULT_LANGUAGE,
  });
});

/**
 * Attaches the authenticated /api/voice/stream WebSocket server to the existing HTTP server.
 */
function attachVoiceWebSocketServer(httpServer, options = {}) {
  const authenticate = options.authenticate || authenticateWebSocket;
  const createSession = options.createSession || createLiveTranscriptionSession;
  const allowWsUpgrade = options.allowUpgrade || createWsUpgradeLimiter();

  const wss = new WebSocketServer({
    noServer: true,
    maxPayload: MAX_AUDIO_CHUNK_BYTES * 2,
  });

  httpServer.on("upgrade", async (req, socket, head) => {
    let pathname = "";
    try {
      const parsed = new URL(req.url, "http://localhost");
      pathname = parsed.pathname;
    } catch {
      socket.destroy();
      return;
    }

    if (pathname !== "/api/voice/stream") {
      return;
    }

    if (!allowWsUpgrade(req)) {
      socket.write(
        "HTTP/1.1 429 Too Many Requests\r\n" +
          "Content-Type: application/json\r\n" +
          "Connection: close\r\n\r\n" +
          JSON.stringify({
            success: false,
            code: "RATE_LIMIT_EXCEEDED",
            message: "Too many voice streaming connections. Please wait and try again.",
          })
      );
      socket.destroy();
      return;
    }

    const authResult = await authenticate(req);
    if (!authResult?.user) {
      socket.write(
        "HTTP/1.1 401 Unauthorized\r\n" +
          "Content-Type: application/json\r\n" +
          "Connection: close\r\n\r\n" +
          JSON.stringify({ success: false, message: authResult?.error || "Unauthorized" })
      );
      socket.destroy();
      return;
    }

    wss.handleUpgrade(req, socket, head, (ws) => {
      wss.emit("connection", ws, req, authResult.user);
    });
  });

  wss.on("connection", (ws, _req, user) => {
    let dgSession = null;
    let isStarting = false;
    let hasReceivedAudio = false;
    let isClosing = false;
    let pendingAudioQueue = [];
    let finalizeTimer = null;

    const sendJson = (payload) => {
      if (ws.readyState === WebSocket.OPEN) {
        ws.send(JSON.stringify(payload));
      }
    };

    const clearFinalizeTimer = () => {
      if (finalizeTimer) {
        clearTimeout(finalizeTimer);
        finalizeTimer = null;
      }
    };

    const cleanupSession = () => {
      clearFinalizeTimer();
      pendingAudioQueue = [];
      isStarting = false;
      if (dgSession) {
        const sessionToClose = dgSession;
        dgSession = null;
        sessionToClose.close();
      }
    };

    ws.on("message", async (data, isBinary) => {
      if (isBinary) {
        const buf = Buffer.isBuffer(data) ? data : Buffer.from(data);
        if (buf.length === 0) return;

        if (buf.length > MAX_AUDIO_CHUNK_BYTES) {
          sendJson({
            type: "error",
            code: "PAYLOAD_TOO_LARGE",
            message: "Audio chunk exceeds maximum allowed size.",
          });
          return;
        }

        if (!dgSession && !isStarting) {
          sendJson({
            type: "error",
            code: "NO_ACTIVE_SESSION",
            message: "No active voice transcription session.",
          });
          return;
        }

        hasReceivedAudio = true;

        if (dgSession && dgSession.isOpen()) {
          dgSession.sendAudio(buf);
        } else if (isStarting && pendingAudioQueue.length < MAX_PENDING_CHUNKS) {
          pendingAudioQueue.push(buf);
        }
        return;
      }

      let msg;
      try {
        msg = JSON.parse(data.toString("utf8"));
      } catch {
        sendJson({
          type: "error",
          code: "INVALID_MESSAGE",
          message: "Invalid WebSocket control message.",
        });
        return;
      }

      if (!msg || typeof msg.type !== "string") {
        sendJson({
          type: "error",
          code: "INVALID_MESSAGE",
          message: "Control message must include a valid type.",
        });
        return;
      }

      if (msg.type === "start") {
        if (dgSession || isStarting) {
          sendJson({
            type: "error",
            code: "DUPLICATE_SESSION",
            message: "A recording session is already in progress.",
          });
          return;
        }

        if (!isDeepgramConfigured()) {
          sendJson({
            type: "error",
            code: "DEEPGRAM_NOT_CONFIGURED",
            message: "Voice transcription is not configured on the server.",
          });
          return;
        }

        const mimeType = typeof msg.mimeType === "string" ? msg.mimeType : "";
        if (!isSupportedAudioMimeType(mimeType)) {
          sendJson({
            type: "error",
            code: "UNSUPPORTED_AUDIO_FORMAT",
            message: `Unsupported browser audio format: ${mimeType}`,
          });
          return;
        }

        isStarting = true;
        isClosing = false;
        hasReceivedAudio = false;
        pendingAudioQueue = [];

        try {
          const session = await createSession({
            mimeType,
            language: typeof msg.language === "string" ? msg.language : DEFAULT_LANGUAGE,
            onOpen: () => {
              sendJson({ type: "ready" });
            },
            onTranscript: (payload) => {
              sendJson({
                type: "transcript",
                transcript: payload.transcript,
                isFinal: payload.isFinal,
                speechFinal: payload.speechFinal,
                confidence: payload.confidence,
              });
            },
            onSpeechStarted: () => {
              sendJson({ type: "speech_started" });
            },
            onUtteranceEnd: () => {
              sendJson({ type: "utterance_end" });
            },
            onError: (errPayload) => {
              console.error(`[VoiceWS] Deepgram error for user ${user.id}:`, errPayload?.code || "ERROR");
              sendJson({
                type: "error",
                code: errPayload?.code || "DEEPGRAM_ERROR",
                message: errPayload?.message || "Voice transcription failed.",
              });
              cleanupSession();
            },
            onClose: () => {
              clearFinalizeTimer();
              dgSession = null;
              isStarting = false;
              if (!isClosing) {
                sendJson({ type: "closed" });
              }
            },
          });

          if (isClosing || ws.readyState !== WebSocket.OPEN) {
            session.close();
            isStarting = false;
            return;
          }

          dgSession = session;
          isStarting = false;

          // Flush any initial audio chunks captured while Deepgram was connecting
          while (pendingAudioQueue.length > 0 && dgSession && dgSession.isOpen()) {
            const nextChunk = pendingAudioQueue.shift();
            dgSession.sendAudio(nextChunk);
          }

          sendJson({ type: "ready" });
        } catch (err) {
          isStarting = false;
          pendingAudioQueue = [];
          const mapped = err?.code ? { code: err.code, message: err.message } : mapDeepgramError(err);
          console.error(`[VoiceWS] Failed to start session for user ${user.id}:`, mapped.code);
          sendJson({
            type: "error",
            code: mapped.code,
            message: mapped.message,
          });
        }
        return;
      }

      if (msg.type === "stop") {
        if (!hasReceivedAudio) {
          cleanupSession();
          sendJson({
            type: "empty_audio",
            message: "No audio was captured. Please speak clearly and try again.",
          });
          return;
        }

        if (dgSession) {
          dgSession.finalize();
          clearFinalizeTimer();
          finalizeTimer = setTimeout(() => {
            cleanupSession();
            sendJson({ type: "closed" });
          }, FINALIZE_TIMEOUT_MS);
        } else {
          cleanupSession();
          sendJson({ type: "closed" });
        }
        return;
      }

      if (msg.type === "cancel") {
        isClosing = true;
        cleanupSession();
        sendJson({ type: "cancelled" });
      }
    });

    ws.on("close", () => {
      isClosing = true;
      cleanupSession();
    });

    ws.on("error", () => {
      isClosing = true;
      cleanupSession();
    });
  });

  return wss;
}

module.exports = {
  router,
  attachVoiceWebSocketServer,
};

