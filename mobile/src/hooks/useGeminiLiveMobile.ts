import { useCallback, useEffect, useRef, useState } from 'react';
import { Platform } from 'react-native';
import { useAudioPlayer, useAudioPlayerStatus, setAudioModeAsync } from 'expo-audio';
import { File, Paths } from 'expo-file-system';

import { getGeminiLiveWsUrl } from '@/api/client';

export type GeminiLiveState = 'disconnected' | 'connecting' | 'ready' | 'live' | 'error';

export interface GeminiLiveCallbacks {
  ttsEnabled?: boolean;
  onInputTranscript?: (text: string, finished: boolean) => void;
  onOutputTranscript?: (text: string, finished: boolean) => void;
  onTurnComplete?: (payload: {
    input_text?: string;
    output_text?: string;
    latency_ms?: number;
    journey?: Record<string, unknown>;
  }) => void;
  onToolEvent?: (payload: Record<string, unknown>) => void;
  onEscalation?: (payload: Record<string, unknown>) => void;
  onJourneyUpdate?: (journey: Record<string, unknown>) => void;
  onInterrupted?: () => void;
  onError?: (err: string) => void;
}

// Fast base64 -> Uint8Array lookup
const B64_CHARS = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/';
const B64_LOOKUP = new Uint8Array(256);
for (let i = 0; i < B64_CHARS.length; i++) {
  B64_LOOKUP[B64_CHARS.charCodeAt(i)] = i;
}

function base64ToBytes(b64: string): Uint8Array {
  const clean = b64.replace(/=+$/, '');
  const len = clean.length;
  const outLen = (len * 3) >> 2;
  const out = new Uint8Array(outLen);
  let p = 0;
  for (let i = 0; i < len; i += 4) {
    const c1 = B64_LOOKUP[clean.charCodeAt(i)];
    const c2 = B64_LOOKUP[clean.charCodeAt(i + 1)];
    const c3 = B64_LOOKUP[clean.charCodeAt(i + 2)];
    const c4 = B64_LOOKUP[clean.charCodeAt(i + 3)];
    out[p++] = (c1 << 2) | (c2 >> 4);
    if (i + 2 < len) out[p++] = ((c2 & 15) << 4) | (c3 >> 2);
    if (i + 3 < len) out[p++] = ((c3 & 3) << 6) | c4;
  }
  return out;
}

function computePcm16Rms(bytes: Uint8Array): number {
  const sampleCount = Math.floor(bytes.byteLength / 2);
  if (sampleCount === 0) return 0;
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  let sumSq = 0;
  for (let i = 0; i < sampleCount; i++) {
    const s = view.getInt16(i * 2, true) / 32768;
    sumSq += s * s;
  }
  return Math.sqrt(sumSq / sampleCount);
}

/** Prepend a 44-byte RIFF/WAVE header to 24kHz mono 16-bit PCM bytes. */
function wrapPcm24kAsWav(pcmChunks: Uint8Array[]): Uint8Array {
  let dataLen = 0;
  for (const c of pcmChunks) dataLen += c.byteLength;
  const wav = new Uint8Array(44 + dataLen);
  const view = new DataView(wav.buffer);

  // "RIFF"
  wav[0] = 0x52; wav[1] = 0x49; wav[2] = 0x46; wav[3] = 0x46;
  view.setUint32(4, 36 + dataLen, true);
  // "WAVE"
  wav[8] = 0x57; wav[9] = 0x41; wav[10] = 0x56; wav[11] = 0x45;
  // "fmt "
  wav[12] = 0x66; wav[13] = 0x6d; wav[14] = 0x74; wav[15] = 0x20;
  view.setUint32(16, 16, true); // PCM chunk size
  view.setUint16(20, 1, true); // PCM format
  view.setUint16(22, 1, true); // Mono
  view.setUint32(24, 24000, true); // Sample rate 24kHz
  view.setUint32(28, 24000 * 2, true); // Byte rate
  view.setUint16(32, 2, true); // Block align
  view.setUint16(34, 16, true); // Bits per sample
  // "data"
  wav[36] = 0x64; wav[37] = 0x61; wav[38] = 0x74; wav[39] = 0x61;
  view.setUint32(40, dataLen, true);

  let offset = 44;
  for (const c of pcmChunks) {
    wav.set(c, offset);
    offset += c.byteLength;
  }
  return wav;
}

type AudioStudioHookResult = {
  startRecording: (config: Record<string, unknown>) => Promise<unknown>;
  stopRecording: () => Promise<unknown>;
  isRecording: boolean;
};

let useStudioRecorderSafe: (() => AudioStudioHookResult) | null = null;
let hasNativeAudioStudio = false;
try {
  // eslint-disable-next-line @typescript-eslint/no-require-imports
  const mod = require('@siteed/audio-studio') as {
    useAudioRecorder?: () => AudioStudioHookResult;
    AudioStudioModule?: unknown;
  };
  if (typeof mod?.useAudioRecorder === 'function' && Platform.OS !== 'web' && Boolean(mod?.AudioStudioModule)) {
    useStudioRecorderSafe = mod.useAudioRecorder;
    hasNativeAudioStudio = true;
  }
} catch {
  hasNativeAudioStudio = false;
}

function useNoopRecorder(): AudioStudioHookResult {
  return {
    startRecording: async () => {
      throw new Error('Native PCM audio module not available in Expo Go');
    },
    stopRecording: async () => ({}),
    isRecording: false,
  };
}

export function useGeminiLiveMobile(callbacks: GeminiLiveCallbacks) {
  const [liveState, setLiveState] = useState<GeminiLiveState>('disconnected');
  const [aiSpeaking, setAiSpeaking] = useState(false);
  const [micEnergy, setMicEnergy] = useState(0);

  const cbRef = useRef(callbacks);
  cbRef.current = callbacks;

  const wsRef = useRef<WebSocket | null>(null);
  const liveStateRef = useRef<GeminiLiveState>('disconnected');
  const aiSpeakingRef = useRef(false);
  const noiseFloorRef = useRef(0.01);
  const gateOpenRef = useRef(false);
  const hangoverFramesRef = useRef(0);
  const silenceTailRef = useRef(0);
  const keepaliveRef = useRef(0);
  const pcmQueueRef = useRef<Uint8Array[]>([]);
  const pcmBytesBufferedRef = useRef(0);
  const flushTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const wavFileQueueRef = useRef<File[]>([]);
  const isPlayingWavRef = useRef(false);
  const wavSeqRef = useRef(0);
  const activeJourneyRef = useRef<string | null>(null);
  const activeLangRef = useRef<string>('auto');
  const activeVoiceRef = useRef<string>('Aoede');
  const readyWaitersRef = useRef<Array<() => void>>([]);

  const studioRecorder = (useStudioRecorderSafe ?? useNoopRecorder)();
  const player = useAudioPlayer(null, { updateInterval: 80 });
  const playerStatus = useAudioPlayerStatus(player);

  useEffect(() => {
    liveStateRef.current = liveState;
  }, [liveState]);

  const clearPlaybackQueue = useCallback(() => {
    if (flushTimerRef.current) {
      clearTimeout(flushTimerRef.current);
      flushTimerRef.current = null;
    }
    pcmQueueRef.current = [];
    pcmBytesBufferedRef.current = 0;
    const files = wavFileQueueRef.current;
    wavFileQueueRef.current = [];
    for (const f of files) {
      try {
        f.delete();
      } catch {
        // ignore
      }
    }
    isPlayingWavRef.current = false;
    aiSpeakingRef.current = false;
    setAiSpeaking(false);
    try {
      player.pause();
    } catch {
      // ignore
    }
  }, [player]);

  const playNextWav = useCallback(() => {
    if (isPlayingWavRef.current) return;
    const nextFile = wavFileQueueRef.current.shift();
    if (!nextFile) {
      aiSpeakingRef.current = false;
      setAiSpeaking(false);
      return;
    }
    isPlayingWavRef.current = true;
    aiSpeakingRef.current = true;
    setAiSpeaking(true);
    try {
      player.replace(nextFile.uri);
      player.play();
    } catch {
      isPlayingWavRef.current = false;
      playNextWav();
    }
  }, [player]);

  useEffect(() => {
    if (isPlayingWavRef.current && playerStatus.didJustFinish && !playerStatus.playing) {
      isPlayingWavRef.current = false;
      playNextWav();
    }
  }, [playerStatus.didJustFinish, playerStatus.playing, playNextWav]);

  const flushPcmToWav = useCallback(async () => {
    if (flushTimerRef.current) {
      clearTimeout(flushTimerRef.current);
      flushTimerRef.current = null;
    }
    if (pcmQueueRef.current.length === 0) return;
    const chunks = pcmQueueRef.current;
    pcmQueueRef.current = [];
    pcmBytesBufferedRef.current = 0;

    try {
      const wavBytes = wrapPcm24kAsWav(chunks);
      const file = new File(Paths.cache, `gl_out_${++wavSeqRef.current}.wav`);
      file.create({ overwrite: true });
      await file.write(wavBytes);
      wavFileQueueRef.current.push(file);
      playNextWav();
    } catch {
      // ignore transient write errors
    }
  }, [playNextWav]);

  const enqueuePcm24k = useCallback(
    (bytes: Uint8Array) => {
      if (cbRef.current.ttsEnabled === false) return;
      pcmQueueRef.current.push(bytes);
      pcmBytesBufferedRef.current += bytes.byteLength;

      // Flush every ~56KB (~1.16s @ 24kHz mono 16-bit) or on turn_complete for smooth playback
      if (pcmBytesBufferedRef.current >= 57600) {
        void flushPcmToWav();
      } else if (!flushTimerRef.current) {
        flushTimerRef.current = setTimeout(() => {
          void flushPcmToWav();
        }, 700);
      }
    },
    [flushPcmToWav]
  );

  const ensureSocket = useCallback(
    (journeyId: string, language = 'auto', voice = 'Aoede'): Promise<void> => {
      const existing = wsRef.current;
      if (
        existing &&
        (existing.readyState === WebSocket.OPEN || existing.readyState === WebSocket.CONNECTING) &&
        activeJourneyRef.current === journeyId &&
        activeLangRef.current === language
      ) {
        if (liveStateRef.current === 'ready' || liveStateRef.current === 'live') {
          return Promise.resolve();
        }
        return new Promise((resolve) => {
          readyWaitersRef.current.push(resolve);
        });
      }

      try {
        existing?.close();
      } catch {
        // ignore
      }
      wsRef.current = null;
      activeJourneyRef.current = journeyId;
      activeLangRef.current = language;
      activeVoiceRef.current = voice;
      setLiveState('connecting');

      return new Promise((resolve, reject) => {
        const ws = new WebSocket(getGeminiLiveWsUrl(journeyId, language, voice));
        ws.binaryType = 'arraybuffer';
        wsRef.current = ws;

        const timeout = setTimeout(() => {
          if (liveStateRef.current === 'connecting') {
            setLiveState('error');
            reject(new Error('Gemini Live connection timed out'));
          }
        }, 12000);

        ws.onmessage = (ev) => {
          if (ev.data instanceof ArrayBuffer) {
            enqueuePcm24k(new Uint8Array(ev.data));
            return;
          }
          try {
            const msg = JSON.parse(String(ev.data)) as {
              type?: string;
              payload?: Record<string, unknown>;
              error?: string;
            };
            switch (msg.type) {
              case 'live_ready': {
                clearTimeout(timeout);
                setLiveState((prev) => (prev === 'live' ? 'live' : 'ready'));
                const waiters = readyWaitersRef.current.splice(0);
                waiters.forEach((w) => w());
                resolve();
                break;
              }
              case 'input_transcript': {
                const p = msg.payload || {};
                cbRef.current.onInputTranscript?.(String(p.text || ''), Boolean(p.finished));
                break;
              }
              case 'output_transcript': {
                const p = msg.payload || {};
                cbRef.current.onOutputTranscript?.(String(p.text || ''), Boolean(p.finished));
                break;
              }
              case 'interrupted': {
                clearPlaybackQueue();
                cbRef.current.onInterrupted?.();
                break;
              }
              case 'turn_complete': {
                void flushPcmToWav();
                cbRef.current.onTurnComplete?.((msg.payload || {}) as {
                  input_text?: string;
                  output_text?: string;
                  latency_ms?: number;
                  journey?: Record<string, unknown>;
                });
                break;
              }
              case 'tool_event': {
                if (msg.payload) cbRef.current.onToolEvent?.(msg.payload);
                break;
              }
              case 'escalation_alert': {
                if (msg.payload) cbRef.current.onEscalation?.(msg.payload);
                break;
              }
              case 'journey_update': {
                if (msg.payload) cbRef.current.onJourneyUpdate?.(msg.payload);
                break;
              }
              case 'live_error': {
                clearTimeout(timeout);
                const errText = msg.error || 'Gemini Live error';
                setLiveState('error');
                cbRef.current.onError?.(errText);
                reject(new Error(errText));
                break;
              }
            }
          } catch {
            // ignore malformed packet
          }
        };

        ws.onerror = () => {
          clearTimeout(timeout);
          setLiveState('error');
          cbRef.current.onError?.('Gemini Live WebSocket error');
          reject(new Error('Gemini Live WebSocket error'));
        };

        ws.onclose = () => {
          clearTimeout(timeout);
          wsRef.current = null;
          setLiveState('disconnected');
        };
      });
    },
    [clearPlaybackQueue, enqueuePcm24k, flushPcmToWav]
  );

  const prewarm = useCallback(
    async (journeyId: string, language = 'auto', voice = 'Aoede') => {
      if (!hasNativeAudioStudio) return;
      try {
        await ensureSocket(journeyId, language, voice);
      } catch {
        // non-fatal prewarm
      }
    },
    [ensureSocket]
  );

  const startLiveMic = useCallback(
    async (journeyId: string, language = 'auto', voice = 'Aoede') => {
      if (!hasNativeAudioStudio) {
        throw new Error('Native PCM streaming is unavailable in Expo Go');
      }
      await ensureSocket(journeyId, language, voice);
      await setAudioModeAsync({
        allowsRecording: true,
        playsInSilentMode: true,
        shouldRouteThroughEarpiece: false,
      }).catch(() => {});

      await studioRecorder.startRecording({
        sampleRate: 16000,
        channels: 1,
        encoding: 'pcm_16bit',
        interval: 60,
        keepAwake: true,
        output: { primary: { enabled: false } },
        ios: {
          audioSession: {
            category: 'PlayAndRecord',
            mode: 'VoiceChat',
            categoryOptions: ['DefaultToSpeaker', 'AllowBluetooth'],
          },
        },
        android: {
          audioFocusStrategy: 'communication',
        },
        onAudioStream: async (event: { data?: string | Float32Array | Int16Array }) => {
          const ws = wsRef.current;
          if (!ws || ws.readyState !== WebSocket.OPEN) return;
          if (typeof event.data !== 'string' || !event.data) return;

          const bytes = base64ToBytes(event.data);
          const rms = computePcm16Rms(bytes);
          setMicEnergy(Math.min(1, rms * 5));

          // Echo & background noise gate with hangover + silence tail so Gemini VAD detects end-of-speech
          const gateThresh = aiSpeakingRef.current
            ? Math.max(0.055, noiseFloorRef.current * 2.8)
            : Math.max(0.012, noiseFloorRef.current * 2.0);

          if (rms >= gateThresh) {
            gateOpenRef.current = true;
            hangoverFramesRef.current = 4;
            silenceTailRef.current = 0;
            ws.send(
              JSON.stringify({
                type: 'audio',
                data: event.data,
                mimeType: 'audio/pcm;rate=16000',
              })
            );
          } else if (gateOpenRef.current && hangoverFramesRef.current > 0) {
            hangoverFramesRef.current -= 1;
            ws.send(
              JSON.stringify({
                type: 'audio',
                data: event.data,
                mimeType: 'audio/pcm;rate=16000',
              })
            );
          } else {
            if (gateOpenRef.current) {
              gateOpenRef.current = false;
              silenceTailRef.current = 6; // 360ms silence tail triggers Gemini server VAD
            }
            if (!aiSpeakingRef.current) {
              noiseFloorRef.current = noiseFloorRef.current * 0.94 + rms * 0.06;
            }
            if (silenceTailRef.current > 0) {
              silenceTailRef.current -= 1;
              // Send attenuated/quiet frame so Gemini VAD sees clean silence
              ws.send(
                JSON.stringify({
                  type: 'audio',
                  data: event.data,
                  mimeType: 'audio/pcm;rate=16000',
                })
              );
            } else {
              keepaliveRef.current += 1;
              if (keepaliveRef.current >= 15) {
                keepaliveRef.current = 0;
                ws.send(
                  JSON.stringify({
                    type: 'audio',
                    data: event.data,
                    mimeType: 'audio/pcm;rate=16000',
                  })
                );
              }
            }
          }
        },
      });

      setLiveState('live');
    },
    [ensureSocket, studioRecorder]
  );

  const stopLiveMic = useCallback(async () => {
    try {
      await studioRecorder.stopRecording();
    } catch {
      // ignore
    }
    setMicEnergy(0);
    if (wsRef.current && wsRef.current.readyState === WebSocket.OPEN) {
      setLiveState('ready');
    } else {
      setLiveState('disconnected');
    }
  }, [studioRecorder]);

  const sendLiveText = useCallback(
    async (journeyId: string, text: string, language = 'auto', voice = 'Aoede') => {
      await ensureSocket(journeyId, language, voice);
      const ws = wsRef.current;
      if (ws && ws.readyState === WebSocket.OPEN) {
        ws.send(JSON.stringify({ type: 'text', text }));
      }
    },
    [ensureSocket]
  );

  const interrupt = useCallback(() => {
    clearPlaybackQueue();
    const ws = wsRef.current;
    if (ws && ws.readyState === WebSocket.OPEN) {
      ws.send(JSON.stringify({ type: 'interrupt' }));
    }
  }, [clearPlaybackQueue]);

  const disconnect = useCallback(async () => {
    await stopLiveMic();
    clearPlaybackQueue();
    try {
      wsRef.current?.close();
    } catch {
      // ignore
    }
    wsRef.current = null;
    setLiveState('disconnected');
  }, [clearPlaybackQueue, stopLiveMic]);

  useEffect(() => {
    return () => {
      void disconnect();
    };
  }, [disconnect]);

  return {
    isNativePcmSupported: hasNativeAudioStudio,
    liveState,
    aiSpeaking,
    micEnergy,
    prewarm,
    startLiveMic,
    stopLiveMic,
    sendLiveText,
    interrupt,
    disconnect,
  };
}
