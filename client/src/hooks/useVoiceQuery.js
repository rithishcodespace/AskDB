import { useState, useRef, useCallback, useEffect } from 'react';

const PREFERRED_MIME_TYPES = [
  'audio/webm;codecs=opus',
  'audio/webm',
  'audio/ogg;codecs=opus',
  'audio/ogg',
  'audio/mp4',
];

function getSupportedMimeType() {
  if (typeof window === 'undefined' || typeof MediaRecorder === 'undefined') {
    return null;
  }
  if (typeof MediaRecorder.isTypeSupported !== 'function') {
    return '';
  }
  for (const mime of PREFERRED_MIME_TYPES) {
    if (MediaRecorder.isTypeSupported(mime)) {
      return mime;
    }
  }
  return null;
}

function buildVoiceWebSocketUrl(apiUrl) {
  const base = (apiUrl || 'http://localhost:3000').replace(/\/+$/, '');
  const wsBase = base.replace(/^https:/i, 'wss:').replace(/^http:/i, 'ws:');
  return `${wsBase}/api/voice/stream`;
}

/**
 * Real-time Speech-to-Text voice query hook using MediaRecorder + Deepgram Nova-3 WebSocket proxy.
 * Populates the existing chat input via onTranscriptReady without auto-submitting.
 */
export function useVoiceQuery({
  apiUrl,
  onLiveTranscript,
  onTranscriptReady,
  onCancel,
  language = 'en-IN',
}) {
  const [status, setStatus] = useState('idle'); // 'idle' | 'connecting' | 'recording' | 'transcribing' | 'completed' | 'cancelled'
  const [finalSegments, setFinalSegments] = useState([]);
  const [interimTranscript, setInterimTranscript] = useState('');
  const [error, setError] = useState(null);

  const wsRef = useRef(null);
  const mediaRecorderRef = useRef(null);
  const streamRef = useRef(null);
  const isActiveRef = useRef(false);
  const isStoppingRef = useRef(false);
  const isCancelledRef = useRef(false);
  const finalSegmentsRef = useRef([]);
  const interimRef = useRef('');
  const finalizeTimerRef = useRef(null);
  const onLiveTranscriptRef = useRef(onLiveTranscript);
  const onTranscriptReadyRef = useRef(onTranscriptReady);
  const onCancelRef = useRef(onCancel);

  useEffect(() => {
    onLiveTranscriptRef.current = onLiveTranscript;
    onTranscriptReadyRef.current = onTranscriptReady;
    onCancelRef.current = onCancel;
  }, [onLiveTranscript, onTranscriptReady, onCancel]);

  const releaseMediaResources = useCallback(() => {
    if (finalizeTimerRef.current) {
      clearTimeout(finalizeTimerRef.current);
      finalizeTimerRef.current = null;
    }

    const recorder = mediaRecorderRef.current;
    mediaRecorderRef.current = null;
    if (recorder && recorder.state !== 'inactive') {
      try {
        recorder.ondataavailable = null;
        recorder.onstop = null;
        recorder.onerror = null;
        recorder.stop();
      } catch { /* ignore cleanup error */ }
    }

    const stream = streamRef.current;
    streamRef.current = null;
    if (stream) {
      stream.getTracks().forEach((track) => {
        try {
          track.stop();
        } catch { /* ignore cleanup error */ }
      });
    }
  }, []);

  const closeWebSocket = useCallback(() => {
    const ws = wsRef.current;
    wsRef.current = null;
    if (ws) {
      try {
        ws.onopen = null;
        ws.onmessage = null;
        ws.onerror = null;
        ws.onclose = null;
        if (ws.readyState === WebSocket.OPEN || ws.readyState === WebSocket.CONNECTING) {
          ws.close();
        }
      } catch { /* ignore cleanup error */ }
    }
  }, []);

  const cleanupAll = useCallback(() => {
    isActiveRef.current = false;
    isStoppingRef.current = false;
    releaseMediaResources();
    closeWebSocket();
  }, [releaseMediaResources, closeWebSocket]);

  // Ensure microphone tracks and WebSocket are always released on unmount
  useEffect(() => {
    return () => {
      cleanupAll();
    };
  }, [cleanupAll]);

  const commitFinalTranscript = useCallback(() => {
    const parts = [...finalSegmentsRef.current];
    if (interimRef.current && interimRef.current.trim()) {
      parts.push(interimRef.current.trim());
    }
    const combined = parts.join(' ').replace(/\s+/g, ' ').trim();

    cleanupAll();

    if (!combined) {
      setError('No speech detected. Please try speaking again.');
      setStatus('idle');
      return;
    }

    setStatus('completed');
    onTranscriptReadyRef.current?.(combined);
  }, [cleanupAll]);

  const startRecording = useCallback(async () => {
    // Guard against duplicate recording sessions
    if (isActiveRef.current) {
      return;
    }

    setError(null);

    if (!navigator?.mediaDevices?.getUserMedia || typeof MediaRecorder === 'undefined') {
      setError('Voice recording is not supported in this browser.');
      return;
    }

    const mimeType = getSupportedMimeType();
    if (mimeType === null) {
      setError('No supported audio recording format found in this browser.');
      return;
    }

    isActiveRef.current = true;
    isStoppingRef.current = false;
    isCancelledRef.current = false;
    finalSegmentsRef.current = [];
    interimRef.current = '';
    setFinalSegments([]);
    setInterimTranscript('');
    setStatus('connecting');

    let stream;
    try {
      stream = await navigator.mediaDevices.getUserMedia({
        audio: {
          echoCancellation: true,
          noiseSuppression: true,
          autoGainControl: true,
        },
      });
    } catch (err) {
      isActiveRef.current = false;
      setStatus('idle');
      if (err?.name === 'NotAllowedError' || err?.name === 'PermissionDeniedError') {
        setError('Microphone permission denied. Please allow microphone access in your browser.');
      } else if (err?.name === 'NotFoundError' || err?.name === 'DevicesNotFoundError') {
        setError('No microphone device was found.');
      } else {
        setError('Unable to access microphone. Please check your audio device.');
      }
      return;
    }

    // In case cancel was triggered while waiting for permission prompt
    if (isCancelledRef.current || !isActiveRef.current) {
      stream.getTracks().forEach((t) => t.stop());
      return;
    }

    streamRef.current = stream;

    const wsUrl = buildVoiceWebSocketUrl(apiUrl);
    const ws = new WebSocket(wsUrl);
    ws.binaryType = 'arraybuffer';
    wsRef.current = ws;

    ws.onopen = () => {
      if (isCancelledRef.current || !isActiveRef.current) {
        cleanupAll();
        return;
      }

      ws.send(
        JSON.stringify({
          type: 'start',
          mimeType,
          language,
        })
      );

      try {
        const recorderOptions = mimeType ? { mimeType } : undefined;
        const recorder = new MediaRecorder(stream, recorderOptions);
        mediaRecorderRef.current = recorder;

        recorder.ondataavailable = async (event) => {
          if (
            event.data &&
            event.data.size > 0 &&
            wsRef.current &&
            wsRef.current.readyState === WebSocket.OPEN &&
            !isCancelledRef.current
          ) {
            try {
              const buffer = await event.data.arrayBuffer();
              if (wsRef.current && wsRef.current.readyState === WebSocket.OPEN) {
                wsRef.current.send(buffer);
              }
            } catch { /* ignore cleanup error */ }
          }
        };

        recorder.onerror = () => {
          setError('Audio capture error occurred.');
          cleanupAll();
          setStatus('idle');
        };

        recorder.start(250);
        setStatus('recording');
      } catch {
        setError('Unsupported audio recorder configuration in this browser.');
        cleanupAll();
        setStatus('idle');
      }
    };

    ws.onmessage = (event) => {
      if (isCancelledRef.current) return;

      let msg;
      try {
        msg = JSON.parse(event.data);
      } catch {
        return;
      }

      if (msg.type === 'transcript') {
        const text = typeof msg.transcript === 'string' ? msg.transcript.trim() : '';
        if (!text) return;

        setStatus((prev) => (prev === 'recording' ? 'transcribing' : prev));

        if (msg.isFinal) {
          finalSegmentsRef.current = [...finalSegmentsRef.current, text];
          interimRef.current = '';
          setFinalSegments([...finalSegmentsRef.current]);
          setInterimTranscript('');
        } else {
          interimRef.current = text;
          setInterimTranscript(text);
        }

        const finalText = finalSegmentsRef.current.join(' ').trim();
        const interimText = interimRef.current.trim();
        const combined = [finalText, interimText].filter(Boolean).join(' ').trim();
        onLiveTranscriptRef.current?.({ finalText, interimText, combined });
        return;
      }

      if (msg.type === 'empty_audio') {
        cleanupAll();
        setError(msg.message || 'No audio was captured. Please try again.');
        setStatus('idle');
        return;
      }

      if (msg.type === 'error') {
        cleanupAll();
        setError(msg.message || 'Voice transcription failed.');
        setStatus('idle');
        return;
      }

      if (msg.type === 'closed') {
        if (isStoppingRef.current) {
          commitFinalTranscript();
        } else {
          cleanupAll();
          setStatus('idle');
        }
      }
    };

    ws.onerror = () => {
      if (isCancelledRef.current) return;
      cleanupAll();
      setError('Connection to voice transcription service failed. Please try again.');
      setStatus('idle');
    };

    ws.onclose = (event) => {
      if (isCancelledRef.current) return;
      if (isStoppingRef.current) {
        commitFinalTranscript();
        return;
      }
      if (isActiveRef.current) {
        cleanupAll();
        if (event?.code === 1008 || event?.code === 4401) {
          setError('Authentication required for voice transcription.');
        } else if (!event?.wasClean) {
          setError('Voice connection disconnected unexpectedly.');
        }
        setStatus('idle');
      }
    };
  }, [apiUrl, language, cleanupAll, commitFinalTranscript]);

  const stopRecording = useCallback(() => {
    if (!isActiveRef.current || isStoppingRef.current) return;
    isStoppingRef.current = true;
    setStatus('transcribing');

    // Stop capturing new mic audio, flush final chunk, then tell backend to finalize
    const recorder = mediaRecorderRef.current;
    mediaRecorderRef.current = null;
    const stream = streamRef.current;
    streamRef.current = null;

    const sendStopControl = () => {
      if (wsRef.current && wsRef.current.readyState === WebSocket.OPEN) {
        try {
          wsRef.current.send(JSON.stringify({ type: 'stop' }));
        } catch { /* ignore cleanup error */ }
      }
      finalizeTimerRef.current = setTimeout(() => {
        if (isStoppingRef.current) {
          commitFinalTranscript();
        }
      }, 3500);
    };

    if (recorder && recorder.state !== 'inactive') {
      recorder.onstop = () => {
        if (stream) {
          stream.getTracks().forEach((t) => {
            try {
              t.stop();
            } catch { /* ignore cleanup error */ }
          });
        }
        sendStopControl();
      };
      try {
        recorder.stop();
      } catch {
        if (stream) {
          stream.getTracks().forEach((t) => t.stop());
        }
        sendStopControl();
      }
    } else {
      if (stream) {
        stream.getTracks().forEach((t) => t.stop());
      }
      sendStopControl();
    }
  }, [commitFinalTranscript]);

  const cancelRecording = useCallback(() => {
    if (!isActiveRef.current && status === 'idle') return;
    isCancelledRef.current = true;
    if (wsRef.current && wsRef.current.readyState === WebSocket.OPEN) {
      try {
        wsRef.current.send(JSON.stringify({ type: 'cancel' }));
      } catch { /* ignore cleanup error */ }
    }
    cleanupAll();
    finalSegmentsRef.current = [];
    interimRef.current = '';
    setFinalSegments([]);
    setInterimTranscript('');
    setError(null);
    setStatus('cancelled');
    onCancelRef.current?.();
  }, [cleanupAll, status]);

  const clearError = useCallback(() => setError(null), []);

  const isListening = status === 'connecting' || status === 'recording' || status === 'transcribing';

  return {
    status,
    isListening,
    finalSegments,
    interimTranscript,
    error,
    clearError,
    startRecording,
    stopRecording,
    cancelRecording,
  };
}
