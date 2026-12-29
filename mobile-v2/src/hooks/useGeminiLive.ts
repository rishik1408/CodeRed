import { useCallback, useEffect, useRef, useState } from 'react';
import { PermissionsAndroid, Platform } from 'react-native';
import { requireOptionalNativeModule } from 'expo-modules-core';
import {
  createAudioPlayer,
  requestRecordingPermissionsAsync,
  setAudioModeAsync,
  type AudioPlayer,
} from 'expo-audio';
import { File, Paths } from 'expo-file-system';
import { wsUrl } from '../api/client';

export type LiveConnectionState = 'disconnected' | 'connecting' | 'ready' | 'live' | 'error';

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
  onEscalationUpdated?: (payload: Record<string, unknown>) => void;
  onJourneyUpdate?: (journey: Record<string, unknown>) => void;
  onRtcIncomingCall?: (payload: { journey_id?: string; staff_name?: string }) => void;
  onRtcCallEnded?: () => void;
  onInterrupted?: () => void;
  onError?: (err: string) => void;
}

type StudioRecorderHook = () => {
  startRecording: (config: Record<string, unknown>) => Promise<unknown>;
  stopRecording: () => Promise<unknown>;
  isRecording: boolean;
};

const hasNativeAudioStudio =
  Platform.OS !== 'web' && Boolean(requireOptionalNativeModule('AudioStudio'));

let useStudioRecorderSafe: StudioRecorderHook | null = null;
if (hasNativeAudioStudio) {
  try {
    // eslint-disable-next-line @typescript-eslint/no-require-imports
    const mod = require('@siteed/audio-studio') as { useAudioRecorder?: StudioRecorderHook };
    if (typeof mod?.useAudioRecorder === 'function') {
      useStudioRecorderSafe = mod.useAudioRecorder;
    }
  } catch {
    useStudioRecorderSafe = null;
  }
}

function useNoopStudioRecorder() {
  return {
    startRecording: async () => {
      throw new Error(
        'NATIVE_AUDIO_UNAVAILABLE: Gemini Live 16kHz PCM requires the Android APK or Dev Build.'
      );
    },
    stopRecording: async () => ({}),
    isRecording: false,
  };
}

function buildWavHeader(
  pcmByteLength: number,
  sampleRate = 24000,
  channels = 1,
  bitsPerSample = 16
): Uint8Array {
  const header = new ArrayBuffer(44);
  const view = new DataView(header);
  const writeStr = (offset: number, str: string) => {
    for (let i = 0; i < str.length; i++) {
      view.setUint8(offset + i, str.charCodeAt(i));
    }
  };
  writeStr(0, 'RIFF');
  view.setUint32(4, 36 + pcmByteLength, true);
  writeStr(8, 'WAVE');
  writeStr(12, 'fmt ');
  view.setUint32(16, 16, true);
  view.setUint16(20, 1, true);
  view.setUint16(22, channels, true);
  view.setUint32(24, sampleRate, true);
  view.setUint32(28, (sampleRate * channels * bitsPerSample) / 8, true);
  view.setUint16(32, (channels * bitsPerSample) / 8, true);
  view.setUint16(34, bitsPerSample, true);
  writeStr(36, 'data');
  view.setUint32(40, pcmByteLength, true);
  return new Uint8Array(header);
}

function computeBase64PcmRms(base64Str: string): number {
  try {
    const bin = atob(base64Str);
    const sampleCount = Math.floor(bin.length / 2);
    if (sampleCount === 0) return 0;
    let sumSq = 0;
    for (let i = 0; i < sampleCount; i++) {
      const lo = bin.charCodeAt(i * 2);
      const hi = bin.charCodeAt(i * 2 + 1);
      let val = (hi << 8) | lo;
      if (val >= 0x8000) val -= 0x10000;
      const norm = val / 32768;
      sumSq += norm * norm;
    }
    return Math.sqrt(sumSq / sampleCount);
  } catch {
    return 0;
  }
}

export function useGeminiLive(callbacks: GeminiLiveCallbacks) {
  const [state, setState] = useState<LiveConnectionState>('disconnected');
  const [aiSpeaking, setAiSpeaking] = useState(false);
  const [micEnergy, setMicEnergy] = useState(0);
  const [error, setError] = useState<string | null>(null);

  const cbRef = useRef(callbacks);
  cbRef.current = callbacks;

  const studioRecorder = (useStudioRecorderSafe ?? useNoopStudioRecorder)();

  const wsRef = useRef<WebSocket | null>(null);
  const keepaliveRef = useRef<ReturnType<typeof setInterval> | null>(null);
  const activeRef = useRef(false);
  const aiSpeakingRef = useRef(false);

  // Foreground noise-gate state
  const noiseFloorRef = useRef(0.01);
  const gateOpenRef = useRef(false);
  const hangoverFramesRef = useRef(0);
  const silenceSentRef = useRef(false);

  // Native audio playback queue refs
  const pcmBufferQueueRef = useRef<Uint8Array[]>([]);
  const pcmFlushTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const wavPlaybackQueueRef = useRef<string[]>([]);
  const isPlayingNativeRef = useRef(false);
  const currentNativePlayerRef = useRef<AudioPlayer | null>(null);
  const wavCounterRef = useRef(0);

  // Web audio refs
  const webCtxRef = useRef<AudioContext | null>(null);
  const webStreamRef = useRef<MediaStream | null>(null);
  const webProcRef = useRef<ScriptProcessorNode | null>(null);
  const webNextPlayRef = useRef(0);
  const webActiveSourcesRef = useRef<AudioBufferSourceNode[]>([]);

  const updateAiSpeaking = useCallback((val: boolean) => {
    aiSpeakingRef.current = val;
    setAiSpeaking(val);
  }, []);

  const clearPlayback = useCallback(() => {
    pcmBufferQueueRef.current = [];
    if (pcmFlushTimerRef.current) {
      clearTimeout(pcmFlushTimerRef.current);
      pcmFlushTimerRef.current = null;
    }
    wavPlaybackQueueRef.current = [];
    if (currentNativePlayerRef.current) {
      try {
        currentNativePlayerRef.current.pause();
        currentNativePlayerRef.current.remove();
      } catch {}
      currentNativePlayerRef.current = null;
    }
    isPlayingNativeRef.current = false;

    webActiveSourcesRef.current.forEach((src) => {
      try {
        src.stop();
      } catch {}
    });
    webActiveSourcesRef.current = [];
    if (webCtxRef.current) {
      webNextPlayRef.current = webCtxRef.current.currentTime;
    }
    updateAiSpeaking(false);
  }, [updateAiSpeaking]);

  const playNextNativeWav = useCallback(async () => {
    if (isPlayingNativeRef.current) return;
    const nextUri = wavPlaybackQueueRef.current.shift();
    if (!nextUri) {
      updateAiSpeaking(false);
      return;
    }
    isPlayingNativeRef.current = true;
    updateAiSpeaking(true);
    try {
      const player = createAudioPlayer({ uri: nextUri });
      currentNativePlayerRef.current = player;
      const sub = player.addListener('playbackStatusUpdate', (status) => {
        if (status.didJustFinish) {
          sub.remove();
          try {
            player.remove();
          } catch {}
          if (currentNativePlayerRef.current === player) {
            currentNativePlayerRef.current = null;
          }
          isPlayingNativeRef.current = false;
          void playNextNativeWav();
        }
      });
      player.play();
    } catch {
      isPlayingNativeRef.current = false;
      void playNextNativeWav();
    }
  }, [updateAiSpeaking]);

  const flushNativePcmBatch = useCallback(() => {
    if (pcmFlushTimerRef.current) {
      clearTimeout(pcmFlushTimerRef.current);
      pcmFlushTimerRef.current = null;
    }
    const chunks = pcmBufferQueueRef.current;
    if (chunks.length === 0) return;
    pcmBufferQueueRef.current = [];

    const totalLen = chunks.reduce((acc, c) => acc + c.byteLength, 0);
    const header = buildWavHeader(totalLen, 24000, 1, 16);
    const wavBytes = new Uint8Array(header.byteLength + totalLen);
    wavBytes.set(header, 0);
    let offset = header.byteLength;
    for (const c of chunks) {
      wavBytes.set(c, offset);
      offset += c.byteLength;
    }

    try {
      wavCounterRef.current += 1;
      const file = new File(Paths.cache, `cove_live_${Date.now()}_${wavCounterRef.current}.wav`);
      file.create({ overwrite: true });
      file.write(wavBytes);
      wavPlaybackQueueRef.current.push(file.uri);
      void playNextNativeWav();
    } catch {}
  }, [playNextNativeWav]);

  const enqueueAudioPcm = useCallback(
    (arrayBuf: ArrayBuffer) => {
      if (cbRef.current.ttsEnabled === false) return;

      if (Platform.OS === 'web') {
        const ctx = webCtxRef.current;
        if (!ctx || ctx.state === 'closed') return;
        if (ctx.state === 'suspended') {
          void ctx.resume().catch(() => {});
        }
        const int16 = new Int16Array(arrayBuf);
        if (int16.length === 0) return;
        const floats = new Float32Array(int16.length);
        for (let i = 0; i < int16.length; i++) {
          floats[i] = int16[i] / 32768;
        }
        const audioBuf = ctx.createBuffer(1, floats.length, 24000);
        audioBuf.getChannelData(0).set(floats);
        const src = ctx.createBufferSource();
        src.buffer = audioBuf;
        src.connect(ctx.destination);
        const startAt = Math.max(ctx.currentTime, webNextPlayRef.current);
        src.start(startAt);
        webNextPlayRef.current = startAt + audioBuf.duration;
        webActiveSourcesRef.current.push(src);
        updateAiSpeaking(true);
        src.onended = () => {
          webActiveSourcesRef.current = webActiveSourcesRef.current.filter((s) => s !== src);
          if (webActiveSourcesRef.current.length === 0) {
            updateAiSpeaking(false);
          }
        };
        return;
      }

      pcmBufferQueueRef.current.push(new Uint8Array(arrayBuf));
      const bufferedBytes = pcmBufferQueueRef.current.reduce((a, b) => a + b.byteLength, 0);
      if (bufferedBytes >= 10560) {
        flushNativePcmBatch();
      } else if (!pcmFlushTimerRef.current) {
        pcmFlushTimerRef.current = setTimeout(flushNativePcmBatch, 180);
      }
    },
    [flushNativePcmBatch, updateAiSpeaking]
  );

  const stop = useCallback(async () => {
    activeRef.current = false;
    if (keepaliveRef.current) {
      clearInterval(keepaliveRef.current);
      keepaliveRef.current = null;
    }
    if (wsRef.current) {
      const ws = wsRef.current;
      wsRef.current = null;
      try {
        if (ws.readyState === WebSocket.OPEN) {
          ws.send(JSON.stringify({ type: 'audio_end' }));
        }
        ws.close();
      } catch {}
    }
    try {
      await studioRecorder.stopRecording();
    } catch {}
    if (webProcRef.current) {
      try {
        webProcRef.current.disconnect();
      } catch {}
      webProcRef.current = null;
    }
    if (webStreamRef.current) {
      webStreamRef.current.getTracks().forEach((t) => t.stop());
      webStreamRef.current = null;
    }
    if (webCtxRef.current) {
      webCtxRef.current.close().catch(() => {});
      webCtxRef.current = null;
    }
    clearPlayback();
    setMicEnergy(0);
    setState('disconnected');
  }, [clearPlayback, studioRecorder]);

  useEffect(() => {
    return () => {
      void stop();
    };
  }, [stop]);

  const startMicCapture = useCallback(
    async (ws: WebSocket) => {
      if (Platform.OS === 'web') {
        const stream = await navigator.mediaDevices.getUserMedia({
          audio: {
            channelCount: 1,
            echoCancellation: true,
            noiseSuppression: true,
            autoGainControl: true,
          },
        });
        webStreamRef.current = stream;
        const AudioCtx =
          window.AudioContext ||
          (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
        const ctx = new AudioCtx({ sampleRate: 16000 });
        webCtxRef.current = ctx;
        webNextPlayRef.current = ctx.currentTime;
        const src = ctx.createMediaStreamSource(stream);
        const proc = ctx.createScriptProcessor(1024, 1, 1);
        const silent = ctx.createGain();
        silent.gain.value = 0;

        proc.onaudioprocess = (ev) => {
          if (!activeRef.current || ws.readyState !== WebSocket.OPEN) return;
          const ch = ev.inputBuffer.getChannelData(0);
          const pcm = new Int16Array(ch.length);
          let sq = 0;
          for (let i = 0; i < ch.length; i++) {
            const s = Math.max(-1, Math.min(1, ch[i]));
            sq += s * s;
            pcm[i] = s < 0 ? s * 0x8000 : s * 0x7fff;
          }
          setMicEnergy(Math.min(1, Math.sqrt(sq / ch.length) * 4));
          ws.send(pcm.buffer);
        };

        src.connect(proc);
        proc.connect(silent);
        silent.connect(ctx.destination);
        webProcRef.current = proc;
        setState('live');
        return;
      }

      if (!hasNativeAudioStudio || !useStudioRecorderSafe) {
        throw new Error(
          'NATIVE_AUDIO_UNAVAILABLE: Gemini Live 16kHz PCM requires the Android APK or Dev Build.'
        );
      }

      if (Platform.OS === 'android') {
        const granted = await PermissionsAndroid.request(
          PermissionsAndroid.PERMISSIONS.RECORD_AUDIO
        );
        if (granted !== PermissionsAndroid.RESULTS.GRANTED) {
          throw new Error('Microphone permission denied. Please allow Microphone in Android Settings.');
        }
      } else {
        const perm = await requestRecordingPermissionsAsync();
        if (!perm.granted) {
          throw new Error('Microphone permission denied');
        }
      }

      await setAudioModeAsync({
        allowsRecording: true,
        playsInSilentMode: true,
        shouldRouteThroughEarpiece: false,
      }).catch(() => {});

      gateOpenRef.current = false;
      hangoverFramesRef.current = 0;
      silenceSentRef.current = false;

      await studioRecorder.startRecording({
        sampleRate: 16000,
        channels: 1,
        encoding: 'pcm_16bit',
        interval: 60,
        keepAwake: true,
        streamFormat: 'raw',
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
        onAudioStream: async (event: { data?: string | Float32Array }) => {
          if (!activeRef.current || ws.readyState !== WebSocket.OPEN) return;
          if (typeof event.data !== 'string' || !event.data) return;

          const rms = computeBase64PcmRms(event.data);
          setMicEnergy(Math.min(1, rms * 6));

          // Stream PCM directly to Gemini Live's server VAD while user isn't muted by AI echo
          if (!aiSpeakingRef.current || rms >= 0.03) {
            ws.send(
              JSON.stringify({
                type: 'audio',
                data: event.data,
                mimeType: 'audio/pcm;rate=16000',
              })
            );
          }
        },
      });
      setState('live');
    },
    [studioRecorder]
  );

  const start = useCallback(
    async (journeyId: string, language = 'auto', voice = 'Aoede') => {
      await stop();
      activeRef.current = true;
      setError(null);
      setState('connecting');

      try {
        const url = wsUrl(
          `/ws/live/${encodeURIComponent(journeyId)}?language=${encodeURIComponent(language)}&voice=${encodeURIComponent(voice)}`
        );
        const ws = new WebSocket(url);
        ws.binaryType = 'arraybuffer';
        wsRef.current = ws;

        ws.onopen = () => {
          if (!activeRef.current) return;
          keepaliveRef.current = setInterval(() => {
            if (ws.readyState === WebSocket.OPEN) {
              ws.send(JSON.stringify({ type: 'ping' }));
            }
          }, 15000);
        };

        ws.onmessage = (ev) => {
          if (!activeRef.current) return;
          if (ev.data instanceof ArrayBuffer) {
            enqueueAudioPcm(ev.data);
            return;
          }
          if (typeof ev.data !== 'string') return;
          try {
            const msg = JSON.parse(ev.data) as {
              type: string;
              payload?: unknown;
              text?: string;
              finished?: boolean;
              error?: string;
            };
            switch (msg.type) {
              case 'live_ready':
                setState('ready');
                void startMicCapture(ws).catch((micErr) => {
                  const m = micErr instanceof Error ? micErr.message : 'Microphone failed';
                  setError(m);
                  setState('error');
                  cbRef.current.onError?.(m);
                });
                break;
              case 'input_transcript':
                cbRef.current.onInputTranscript?.(msg.text || '', Boolean(msg.finished));
                break;
              case 'output_transcript':
                cbRef.current.onOutputTranscript?.(msg.text || '', Boolean(msg.finished));
                break;
              case 'interrupted':
                clearPlayback();
                cbRef.current.onInterrupted?.();
                break;
              case 'turn_complete':
                flushNativePcmBatch();
                cbRef.current.onTurnComplete?.((msg.payload as Record<string, unknown>) || {});
                break;
              case 'tool_event':
                cbRef.current.onToolEvent?.((msg.payload as Record<string, unknown>) || {});
                break;
              case 'escalation_alert':
                cbRef.current.onEscalation?.((msg.payload as Record<string, unknown>) || {});
                break;
              case 'escalation_updated':
                cbRef.current.onEscalationUpdated?.((msg.payload as Record<string, unknown>) || {});
                break;
              case 'journey_update':
                cbRef.current.onJourneyUpdate?.((msg.payload as Record<string, unknown>) || {});
                break;
              case 'rtc_incoming_call':
                cbRef.current.onRtcIncomingCall?.(
                  (msg.payload as { journey_id?: string; staff_name?: string }) || {}
                );
                break;
              case 'rtc_call_ended':
                cbRef.current.onRtcCallEnded?.();
                break;
              case 'live_error': {
                const errStr = msg.error || 'Gemini Live session error';
                setError(errStr);
                setState('error');
                cbRef.current.onError?.(errStr);
                break;
              }
            }
          } catch {}
        };

        ws.onerror = (ev) => {
          if (!activeRef.current) return;
          const detail = (ev as { message?: string })?.message;
          const errStr = detail
            ? `Gemini Live WS error: ${detail}`
            : `Gemini Live WS failed (${url})`;
          setError(errStr);
          setState('error');
          cbRef.current.onError?.(errStr);
        };

        ws.onclose = (ev) => {
          if (activeRef.current) {
            if (ev.code && ev.code !== 1000 && ev.code !== 1005) {
              const reason = `Gemini Live closed (${ev.code}${ev.reason ? `: ${ev.reason}` : ''})`;
              setError(reason);
              cbRef.current.onError?.(reason);
            }
            void stop();
          }
        };
      } catch (err) {
        const errStr = err instanceof Error ? err.message : 'Unable to start Gemini Live';
        setError(errStr);
        setState('error');
        cbRef.current.onError?.(errStr);
      }
    },
    [clearPlayback, enqueueAudioPcm, flushNativePcmBatch, startMicCapture, stop]
  );

  const sendText = useCallback((text: string) => {
    const clean = text.trim();
    if (!clean || !wsRef.current || wsRef.current.readyState !== WebSocket.OPEN) return false;
    wsRef.current.send(JSON.stringify({ type: 'text', text: clean }));
    return true;
  }, []);

  const interrupt = useCallback(() => {
    clearPlayback();
    if (wsRef.current && wsRef.current.readyState === WebSocket.OPEN) {
      wsRef.current.send(JSON.stringify({ type: 'interrupt' }));
    }
  }, [clearPlayback]);

  return {
    state,
    aiSpeaking,
    micEnergy,
    error,
    start,
    stop,
    sendText,
    interrupt,
  };
}
