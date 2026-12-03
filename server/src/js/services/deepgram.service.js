const { DeepgramClient } = require("@deepgram/sdk");

const DEFAULT_LANGUAGE = "en-IN";
const ALLOWED_LANGUAGES = new Set(["en-IN", "en-US", "en-GB", "en"]);

// Browser MediaRecorder containerized MIME types supported by Deepgram auto-detection.
// Never pass encoding=linear16 or manual sample_rate for these containerized streams.
const SUPPORTED_CONTAINER_MIME_PREFIXES = [
  "audio/webm",
  "audio/ogg",
  "audio/mp4",
  "audio/mpeg",
  "audio/wav",
  "audio/x-wav",
  "audio/flac",
];

// Domain keyterms to boost accuracy for natural-language database queries in Nova-3
const DATABASE_KEYTERMS = [
  "SQL",
  "PostgreSQL",
  "MySQL",
  "SQLite",
  "Supabase",
  "SELECT",
  "JOIN",
  "GROUP BY",
  "ORDER BY",
  "WHERE",
  "COUNT",
  "SUM",
  "AVG",
  "revenue",
  "customers",
  "orders",
  "sales",
  "schema",
  "table",
  "column",
  "database",
];

function isDeepgramConfigured() {
  return Boolean(process.env.DEEPGRAM_API_KEY && process.env.DEEPGRAM_API_KEY.trim());
}

function isSupportedAudioMimeType(mimeType) {
  if (!mimeType || typeof mimeType !== "string") {
    return true; // Allow omission so Deepgram auto-detects container format
  }
  const normalized = mimeType.toLowerCase().split(";")[0].trim();
  return SUPPORTED_CONTAINER_MIME_PREFIXES.some((prefix) => normalized === prefix);
}

function normalizeLanguage(language) {
  if (typeof language === "string" && ALLOWED_LANGUAGES.has(language.trim())) {
    return language.trim();
  }
  return DEFAULT_LANGUAGE;
}

/**
 * Builds the Deepgram Nova-3 /v1/listen WebSocket configuration.
 * Intentionally omits encoding and sample_rate for MediaRecorder containerized audio
 * so Deepgram reads the container header automatically.
 */
function buildDeepgramListenConfig({ mimeType, language } = {}) {
  if (!isSupportedAudioMimeType(mimeType)) {
    const err = new Error(`Unsupported browser audio format: ${mimeType}`);
    err.code = "UNSUPPORTED_AUDIO_FORMAT";
    throw err;
  }

  return {
    model: "nova-3",
    language: normalizeLanguage(language),
    interim_results: true,
    punctuate: true,
    smart_format: true,
    vad_events: true,
    endpointing: 300,
    reconnectAttempts: 0,
    connectionTimeoutInSeconds: 15,
    queryParams: {
      keyterm: DATABASE_KEYTERMS,
    },
  };
}

/**
 * Maps Deepgram SDK/API errors into safe, user-facing error payloads without leaking secrets.
 */
function mapDeepgramError(err) {
  const statusCode = err?.statusCode || err?.status || null;
  const rawMessage = String(err?.message || err?.err_msg || err?.description || "Deepgram transcription error");
  const lower = rawMessage.toLowerCase();

  if (statusCode === 401 || statusCode === 403 || lower.includes("invalid credentials") || lower.includes("unauthorized")) {
    return {
      code: "DEEPGRAM_AUTH_ERROR",
      message: "Voice transcription service authentication failed. Please verify server configuration.",
    };
  }

  if (
    statusCode === 402 ||
    statusCode === 429 ||
    lower.includes("quota") ||
    lower.includes("insufficient") ||
    lower.includes("credit") ||
    lower.includes("rate limit")
  ) {
    return {
      code: "DEEPGRAM_QUOTA_EXCEEDED",
      message: "Voice transcription quota or rate limit exceeded. Please try again later.",
    };
  }

  if (statusCode === 400 || lower.includes("corrupt") || lower.includes("unsupported")) {
    return {
      code: "UNSUPPORTED_AUDIO_FORMAT",
      message: "Unsupported or invalid audio stream format.",
    };
  }

  return {
    code: "DEEPGRAM_ERROR",
    message: "Live transcription encountered an error. Please try again.",
  };
}

/**
 * Opens a real-time Deepgram Nova-3 WebSocket session using wss://api.deepgram.com/v1/listen.
 */
async function createLiveTranscriptionSession({
  mimeType,
  language = DEFAULT_LANGUAGE,
  onOpen,
  onTranscript,
  onSpeechStarted,
  onUtteranceEnd,
  onError,
  onClose,
}) {
  if (!isDeepgramConfigured()) {
    const err = new Error("DEEPGRAM_API_KEY is not configured on the server.");
    err.code = "DEEPGRAM_NOT_CONFIGURED";
    throw err;
  }

  const apiKey = process.env.DEEPGRAM_API_KEY.trim();
  const listenConfig = buildDeepgramListenConfig({ mimeType, language });
  const client = new DeepgramClient({ apiKey });

  const dgSocket = await client.listen.v1.connect({
    ...listenConfig,
    Authorization: `Token ${apiKey}`,
  });

  let closed = false;

  dgSocket.on("open", () => {
    onOpen?.();
  });

  dgSocket.on("message", (msg) => {
    if (!msg || typeof msg !== "object") return;

    if (msg.type === "Results") {
      const alt = msg.channel?.alternatives?.[0];
      const transcript = typeof alt?.transcript === "string" ? alt.transcript : "";
      onTranscript?.({
        transcript,
        isFinal: Boolean(msg.is_final),
        speechFinal: Boolean(msg.speech_final),
        confidence: typeof alt?.confidence === "number" ? alt.confidence : null,
      });
      return;
    }

    if (msg.type === "SpeechStarted") {
      onSpeechStarted?.();
      return;
    }

    if (msg.type === "UtteranceEnd") {
      onUtteranceEnd?.();
      return;
    }

    if (msg.type === "Error") {
      onError?.(mapDeepgramError(msg));
    }
  });

  dgSocket.on("error", (err) => {
    onError?.(mapDeepgramError(err));
  });

  dgSocket.on("close", (event) => {
    closed = true;
    onClose?.(event);
  });

  dgSocket.connect();
  await dgSocket.waitForOpen();

  return {
    isOpen() {
      return !closed && dgSocket.readyState === 1;
    },
    sendAudio(chunk) {
      if (closed || dgSocket.readyState !== 1) return false;
      if (!chunk || chunk.length === 0) return false;
      dgSocket.sendMedia(chunk);
      return true;
    },
    finalize() {
      if (closed || dgSocket.readyState !== 1) return;
      try {
        dgSocket.sendFinalize({ type: "Finalize" });
      } catch (_) {}
      try {
        dgSocket.sendCloseStream({ type: "CloseStream" });
      } catch (_) {}
    },
    close() {
      if (closed) return;
      closed = true;
      try {
        dgSocket.close();
      } catch (_) {}
    },
  };
}

module.exports = {
  DEFAULT_LANGUAGE,
  DATABASE_KEYTERMS,
  isDeepgramConfigured,
  isSupportedAudioMimeType,
  buildDeepgramListenConfig,
  mapDeepgramError,
  createLiveTranscriptionSession,
};

