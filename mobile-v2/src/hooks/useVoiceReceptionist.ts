import { useCallback, useEffect, useRef, useState } from 'react';
import { Platform } from 'react-native';
import {
  RecordingPresets,
  createAudioPlayer,
  requestRecordingPermissionsAsync,
  setAudioModeAsync,
  useAudioRecorder,
  useAudioRecorderState,
  type AudioPlayer,
} from 'expo-audio';
import { File, Paths } from 'expo-file-system';
import * as Speech from 'expo-speech';
import {
  sendBargeIn,
  sendJourneyTurn,
  synthesizeTtsAudio,
  transcribeAudioFile,
  wsUrl,
} from '../api/client';
import type { TurnResponse } from '../api/types';

interface UseVoiceReceptionistOptions {
  journeyId: string | null;
  language: 'en' | 'hi' | 'kn' | 'auto';
  ttsEnabled: boolean;
  voiceId?: string;
  onUserSpeech?: (text: string) => void;
  onTurnComplete?: (res: TurnResponse) => void;
  onToolEvent?: (payload: Record<string, unknown>) => void;
  onEscalation?: (payload: Record<string, unknown>) => void;
  onRtcIncomingCall?: (payload: { journey_id?: string; staff_name?: string }) => void;
  onRtcCallEnded?: () => void;
}

export function useVoiceReceptionist(opts: UseVoiceReceptionistOptions) {
  const [isRecording, setIsRecording] = useState(false);
  const [isTranscribing, setIsTranscribing] = useState(false);
  const [isThinking, setIsThinking] = useState(false);
  const [isSpeaking, setIsSpeaking] = useState(false);
  const [micEnergy, setMicEnergy] = useState(0);
  const [error, setError] = useState<string | null>(null);

  const optsRef = useRef(opts);
  optsRef.current = opts;

  const wsRef = useRef<WebSocket | null>(null);
  const playerRef = useRef<AudioPlayer | null>(null);
  const webAudioRef = useRef<HTMLAudioElement | null>(null);
  const recorder = useAudioRecorder({
    ...RecordingPresets.HIGH_QUALITY,
    isMeteringEnabled: true,
  });
  const recorderState = useAudioRecorderState(recorder, 120);

  // Auto-VAD state refs
  const speechDetectedRef = useRef(false);
  const silenceStartRef = useRef<number | null>(null);
  const recordingStartRef = useRef<number>(0);
  const stoppingRef = useRef(false);

  const stopPlayback = useCallback(() => {
    try {
      Speech.stop();
    } catch {}
    if (playerRef.current) {
      try {
        playerRef.current.pause();
        playerRef.current.remove();
      } catch {}
      playerRef.current = null;
    }
    if (webAudioRef.current) {
      try {
        webAudioRef.current.pause();
        webAudioRef.current.src = '';
      } catch {}
      webAudioRef.current = null;
    }
    setIsSpeaking(false);
  }, []);

  const speakText = useCallback(
    async (text: string, lang = 'en') => {
      if (!optsRef.current.ttsEnabled || !text.trim()) return;
      stopPlayback();
      setIsSpeaking(true);
      try {
        // Use Sarvam AI (never ElevenLabs) with device speech fallback
        const audioBuf = await synthesizeTtsAudio(text, {
          voice_id: optsRef.current.voiceId,
          language: lang === 'auto' ? 'en' : lang,
          provider: 'sarvam',
        });
        if (Platform.OS === 'web') {
          const blob = new Blob([audioBuf], { type: 'audio/mpeg' });
          const url = URL.createObjectURL(blob);
          const audio = new Audio(url);
          webAudioRef.current = audio;
          audio.onended = () => {
            URL.revokeObjectURL(url);
            setIsSpeaking(false);
          };
          audio.onerror = () => {
            URL.revokeObjectURL(url);
            setIsSpeaking(false);
          };
          await audio.play();
        } else {
          await setAudioModeAsync({ playsInSilentMode: true, allowsRecording: false });
          const file = new File(Paths.cache, `cove_tts_${Date.now()}.mp3`);
          file.write(new Uint8Array(audioBuf));
          const player = createAudioPlayer({ uri: file.uri });
          playerRef.current = player;
          const sub = player.addListener('playbackStatusUpdate', (st) => {
            if (st.didJustFinish) {
              sub.remove();
              try {
                player.remove();
              } catch {}
              if (playerRef.current === player) playerRef.current = null;
              setIsSpeaking(false);
            }
          });
          player.play();
        }
      } catch {
        Speech.speak(text, {
          language: lang === 'hi' ? 'hi-IN' : lang === 'kn' ? 'kn-IN' : 'en-IN',
          onDone: () => setIsSpeaking(false),
          onStopped: () => setIsSpeaking(false),
          onError: () => setIsSpeaking(false),
        });
      }
    },
    [stopPlayback]
  );

  // Connect /ws/voice/{journeyId}
  useEffect(() => {
    const jid = opts.journeyId;
    if (!jid) return;

    const ws = new WebSocket(wsUrl(`/ws/voice/${encodeURIComponent(jid)}`));
    wsRef.current = ws;
    const pingTimer = setInterval(() => {
      if (ws.readyState === WebSocket.OPEN) {
        ws.send(JSON.stringify({ type: 'ping' }));
      }
    }, 20000);

    ws.onmessage = (ev) => {
      if (typeof ev.data !== 'string') return;
      try {
        const msg = JSON.parse(ev.data) as { type: string; payload?: Record<string, unknown> };
        if (msg.type === 'turn_status' && msg.payload?.status === 'thinking') {
          setIsThinking(true);
        } else if (msg.type === 'tool_event' && msg.payload) {
          optsRef.current.onToolEvent?.(msg.payload);
        } else if (msg.type === 'turn_complete' && msg.payload) {
          setIsThinking(false);
          const res = msg.payload as unknown as TurnResponse;
          optsRef.current.onTurnComplete?.(res);
          if (res.reply) {
            void speakText(res.reply, res.language || optsRef.current.language);
          }
        } else if (msg.type === 'escalation_alert' && msg.payload) {
          optsRef.current.onEscalation?.(msg.payload);
        } else if (msg.type === 'rtc_incoming_call' && msg.payload) {
          optsRef.current.onRtcIncomingCall?.(
            msg.payload as { journey_id?: string; staff_name?: string }
          );
        } else if (msg.type === 'rtc_call_ended') {
          optsRef.current.onRtcCallEnded?.();
        }
      } catch {}
    };

    return () => {
      clearInterval(pingTimer);
      try {
        ws.close();
      } catch {}
      if (wsRef.current === ws) wsRef.current = null;
    };
  }, [opts.journeyId, speakText]);

  const sendTextTurn = useCallback(
    async (text: string, channel: 'voice' | 'whatsapp' = 'voice') => {
      const jid = optsRef.current.journeyId;
      const clean = text.trim();
      if (!jid || !clean) return;
      setError(null);
      setIsThinking(true);

      const ws = wsRef.current;
      if (ws && ws.readyState === WebSocket.OPEN && channel === 'voice') {
        ws.send(
          JSON.stringify({
            type: 'turn',
            text: clean,
            channel,
            language: optsRef.current.language,
          })
        );
        return;
      }

      try {
        const res = await sendJourneyTurn(jid, {
          text: clean,
          channel,
          language: optsRef.current.language,
        });
        setIsThinking(false);
        optsRef.current.onTurnComplete?.(res);
        if (channel === 'voice' && res.reply) {
          void speakText(res.reply, res.language || optsRef.current.language);
        }
      } catch (err) {
        setIsThinking(false);
        setError(err instanceof Error ? err.message : 'Failed to send message');
      }
    },
    [speakText]
  );

  const stopRecordingAndSend = useCallback(async () => {
    if (!isRecording || stoppingRef.current) return;
    stoppingRef.current = true;
    setIsRecording(false);
    setMicEnergy(0);
    setIsTranscribing(true);
    try {
      await recorder.stop();
      const uri = recorder.uri;
      if (!uri) throw new Error('No audio captured');
      const stt = await transcribeAudioFile(uri, optsRef.current.language);
      setIsTranscribing(false);
      if (stt.text && stt.text.trim()) {
        const spoken = stt.text.trim();
        optsRef.current.onUserSpeech?.(spoken);
        await sendTextTurn(spoken, 'voice');
      } else {
        setError('Could not hear speech clearly. Please try again.');
      }
    } catch (err) {
      setIsTranscribing(false);
      setError(err instanceof Error ? err.message : 'Transcription failed');
    } finally {
      stoppingRef.current = false;
    }
  }, [isRecording, recorder, sendTextTurn]);

  // Automatic End-of-Speech (VAD) using live metering (when supported by device)
  useEffect(() => {
    if (!isRecording) return;
    if (typeof recorderState.metering !== 'number' || recorderState.metering <= -120) {
      return;
    }
    const db = recorderState.metering;
    const norm = Math.max(0, Math.min(1, (db + 55) / 45));
    setMicEnergy(norm);

    const now = Date.now();
    const elapsed = now - recordingStartRef.current;

    if (db > -38) {
      speechDetectedRef.current = true;
      silenceStartRef.current = null;
    } else if (speechDetectedRef.current && db < -45) {
      if (silenceStartRef.current === null) {
        silenceStartRef.current = now;
      } else if (now - silenceStartRef.current >= 1100 && elapsed >= 600) {
        void stopRecordingAndSend();
      }
    } else if (elapsed >= 18000) {
      void stopRecordingAndSend();
    }
  }, [isRecording, recorderState.metering, stopRecordingAndSend]);

  const startRecording = useCallback(async () => {
    setError(null);
    stopPlayback();
    try {
      const perm = await requestRecordingPermissionsAsync();
      if (!perm.granted) {
        setError('Microphone permission denied');
        return;
      }
      await setAudioModeAsync({ allowsRecording: true, playsInSilentMode: true });
      await recorder.prepareToRecordAsync();
      speechDetectedRef.current = false;
      silenceStartRef.current = null;
      recordingStartRef.current = Date.now();
      stoppingRef.current = false;
      recorder.record();
      setIsRecording(true);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not start recording');
    }
  }, [recorder, stopPlayback]);

  const bargeIn = useCallback(async () => {
    stopPlayback();
    const jid = optsRef.current.journeyId;
    if (!jid) return;
    if (wsRef.current?.readyState === WebSocket.OPEN) {
      wsRef.current.send(JSON.stringify({ type: 'barge_in' }));
    } else {
      await sendBargeIn(jid).catch(() => {});
    }
  }, [stopPlayback]);

  useEffect(() => {
    return () => {
      stopPlayback();
    };
  }, [stopPlayback]);

  return {
    isRecording,
    isTranscribing,
    isThinking,
    isSpeaking,
    micEnergy,
    error,
    clearError: () => setError(null),
    startRecording,
    stopRecordingAndSend,
    sendTextTurn,
    bargeIn,
    stopPlayback,
  };
}
