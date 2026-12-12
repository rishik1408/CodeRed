import { useCallback, useEffect, useRef, useState } from 'react';
import {
  RecordingPresets,
  requestRecordingPermissionsAsync,
  setAudioModeAsync,
  useAudioPlayer,
  useAudioPlayerStatus,
  useAudioRecorder,
  useAudioRecorderState,
} from 'expo-audio';
import { File, Paths } from 'expo-file-system';
import * as Haptics from 'expo-haptics';
import * as Speech from 'expo-speech';

import { coveApi, getVoiceWsUrl } from '@/api/client';
import type { OrbStatus } from '@/components/HeroVoiceOrb';
import { useAuthStore } from '@/store/useAuthStore';
import type { Escalation, TurnResponse } from '@/types/api';

export interface VoiceChatMessage {
  id: string;
  speaker: 'patient' | 'assistant' | 'system';
  text: string;
  language?: string;
  latencyMs?: number;
  citations?: Array<{ kb_id: string; title: string; score: number }>;
  toolCalls?: Array<{ tool: string; result: Record<string, unknown> }>;
  timestamp: string;
}

function cleanSpokenText(text: string): string {
  return text.replace(/\s*\[KB-[A-Z0-9-]+\]/g, '').trim();
}

export function useAshaVoice() {
  const user = useAuthStore((s) => s.user);
  const preferredLanguage = useAuthStore((s) => s.preferredLanguage);
  const voiceRepliesEnabled = useAuthStore((s) => s.voiceRepliesEnabled);

  const [journeyId, setJourneyId] = useState<string | null>(null);
  const [journeyState, setJourneyState] = useState<string>('CALL_STARTED');
  const [orbStatus, setOrbStatus] = useState<OrbStatus>('idle');
  const [isCallActive, setIsCallActive] = useState(false);
  const [wsConnected, setWsConnected] = useState(false);
  const [messages, setMessages] = useState<VoiceChatMessage[]>([]);
  const [activeEscalation, setActiveEscalation] = useState<Escalation | null>(null);
  const [errorBanner, setErrorBanner] = useState<string | null>(null);
  const [initializing, setInitializing] = useState(true);

  const wsRef = useRef<WebSocket | null>(null);
  const pendingRestResolveRef = useRef<((res: TurnResponse) => void) | null>(null);
  const interruptedNextTurnRef = useRef(false);
  const currentTtsFileRef = useRef<File | null>(null);

  // Hands-free VAD & auto-relisten refs
  const isCallActiveRef = useRef(false);
  const orbStatusRef = useRef<OrbStatus>('idle');
  const speechFramesRef = useRef(0);
  const speechDetectedRef = useRef(false);
  const noiseFloorDbRef = useRef(-48);
  const silenceTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const relistenTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const sendingGuardRef = useRef(false);
  const calibratingUntilRef = useRef(0);
  const isRecordingRef = useRef(false);

  const recorder = useAudioRecorder({
    ...RecordingPresets.HIGH_QUALITY,
    isMeteringEnabled: true,
  });
  const recorderState = useAudioRecorderState(recorder, 100);
  const player = useAudioPlayer(null, { updateInterval: 120 });
  const playerStatus = useAudioPlayerStatus(player);

  useEffect(() => {
    orbStatusRef.current = orbStatus;
  }, [orbStatus]);

  useEffect(() => {
    isCallActiveRef.current = isCallActive;
  }, [isCallActive]);

  useEffect(() => {
    isRecordingRef.current = recorderState.isRecording;
  }, [recorderState.isRecording]);

  // Normalize dB metering (-60..0) -> 0..1 for HeroVoiceOrb animation
  const meteringLevel =
    orbStatus === 'listening' && typeof recorderState.metering === 'number'
      ? Math.max(0, Math.min(1, (recorderState.metering + 55) / 48))
      : 0;

  const clearTimers = useCallback(() => {
    if (silenceTimerRef.current) {
      clearTimeout(silenceTimerRef.current);
      silenceTimerRef.current = null;
    }
    if (relistenTimerRef.current) {
      clearTimeout(relistenTimerRef.current);
      relistenTimerRef.current = null;
    }
  }, []);

  const stopPlayback = useCallback(async () => {
    try {
      player.pause();
    } catch {
      // ignore if player not loaded
    }
    try {
      await Speech.stop();
    } catch {
      // ignore
    }
  }, [player]);

  const startRecordingTurn = useCallback(async () => {
    if (sendingGuardRef.current) return;
    setErrorBanner(null);
    clearTimers();
    speechFramesRef.current = 0;
    speechDetectedRef.current = false;
    noiseFloorDbRef.current = -48;
    calibratingUntilRef.current = Date.now() + 500;

    const perm = await requestRecordingPermissionsAsync();
    if (!perm.granted) {
      setIsCallActive(false);
      isCallActiveRef.current = false;
      setOrbStatus('idle');
      setErrorBanner('Microphone permission is required for voice chat. You can still type below.');
      return;
    }

    await stopPlayback();
    await setAudioModeAsync({
      allowsRecording: true,
      playsInSilentMode: true,
    });

    await recorder.prepareToRecordAsync();
    recorder.record();
    setOrbStatus('listening');
    orbStatusRef.current = 'listening';
    await Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light);
  }, [clearTimers, recorder, stopPlayback]);

  const scheduleAutoRelisten = useCallback(() => {
    if (relistenTimerRef.current) clearTimeout(relistenTimerRef.current);
    if (!isCallActiveRef.current) {
      setOrbStatus('idle');
      return;
    }
    setOrbStatus('idle');
    relistenTimerRef.current = setTimeout(() => {
      if (isCallActiveRef.current && orbStatusRef.current === 'idle') {
        void startRecordingTurn();
      }
    }, 400);
  }, [startRecordingTurn]);

  // Detect ElevenLabs MP3 playback completion cleanly -> auto-relisten if call active
  useEffect(() => {
    if (orbStatus === 'speaking' && playerStatus.didJustFinish && !playerStatus.playing) {
      scheduleAutoRelisten();
    }
  }, [playerStatus.didJustFinish, playerStatus.playing, orbStatus, scheduleAutoRelisten]);

  const speakReply = useCallback(
    async (rawText: string, language?: string) => {
      if (!voiceRepliesEnabled || !rawText.trim()) {
        scheduleAutoRelisten();
        return;
      }

      const spoken = cleanSpokenText(rawText);
      setOrbStatus('speaking');
      orbStatusRef.current = 'speaking';

      // Route audio to loudspeaker on iOS before playback
      try {
        await setAudioModeAsync({
          allowsRecording: false,
          playsInSilentMode: true,
        });
      } catch {
        // ignore audio mode warning
      }

      try {
        const mp3Buffer = await coveApi.synthesizeTtsBytes(spoken, language);
        try {
          currentTtsFileRef.current?.delete();
        } catch {
          // ignore cleanup
        }
        const cacheFile = new File(Paths.cache, `asha_tts_${Date.now()}.mp3`);
        cacheFile.create({ overwrite: true });
        await cacheFile.write(new Uint8Array(mp3Buffer));
        currentTtsFileRef.current = cacheFile;

        player.replace(cacheFile.uri);
        player.play();
      } catch {
        // Fallback to native device TTS if ElevenLabs isn't configured or offline
        Speech.speak(spoken, {
          language: language === 'hi' ? 'hi-IN' : 'en-IN',
          rate: 0.98,
          onDone: () => scheduleAutoRelisten(),
          onStopped: () => setOrbStatus('idle'),
          onError: () => scheduleAutoRelisten(),
        });
      }
    },
    [player, scheduleAutoRelisten, voiceRepliesEnabled]
  );

  const connectVoiceSocket = useCallback((jid: string) => {
    try {
      wsRef.current?.close();
    } catch {
      // ignore
    }
    const ws = new WebSocket(getVoiceWsUrl(jid));
    wsRef.current = ws;

    ws.onopen = () => setWsConnected(true);
    ws.onclose = () => setWsConnected(false);
    ws.onerror = () => setWsConnected(false);
    ws.onmessage = (event) => {
      try {
        const packet = JSON.parse(String(event.data)) as {
          type: string;
          payload: TurnResponse | Record<string, unknown>;
        };
        if (packet.type === 'turn_complete' && pendingRestResolveRef.current) {
          const resolve = pendingRestResolveRef.current;
          pendingRestResolveRef.current = null;
          resolve(packet.payload as TurnResponse);
        }
      } catch {
        // ignore malformed packet
      }
    };
  }, []);

  const endVoiceCall = useCallback(async () => {
    setIsCallActive(false);
    isCallActiveRef.current = false;
    clearTimers();
    if (isRecordingRef.current) {
      try {
        await recorder.stop();
      } catch {
        // ignore
      }
    }
    await stopPlayback();
    setOrbStatus('idle');
    await Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light);
  }, [clearTimers, recorder, stopPlayback]);

  const startFreshJourney = useCallback(async () => {
    setInitializing(true);
    setErrorBanner(null);
    setActiveEscalation(null);
    await endVoiceCall();

    try {
      const journey = await coveApi.createJourney({
        channel: 'voice',
        language: preferredLanguage,
        patient_id: user?.patient_id || null,
      });
      setJourneyId(journey.journey_id);
      setJourneyState(journey.current_state);
      connectVoiceSocket(journey.journey_id);

      const firstName = user?.full_name?.split(' ')[0] || 'there';
      const welcome =
        preferredLanguage === 'hi'
          ? `Namaste ${user?.full_name || ''} ji! Main Asha hoon, ArogyaCare se. Aapki profile verified hai — batayein main appointment, test prep, ya report mein kya madad karoon?`
          : `Hello ${firstName}! I'm Asha from ArogyaCare Multispecialty Hospital. Your profile is verified, so you won't need to repeat your phone or DOB — how can I assist you today?`;

      setMessages([
        {
          id: `welcome-${journey.journey_id}`,
          speaker: 'assistant',
          text: welcome,
          language: preferredLanguage,
          timestamp: new Date().toISOString(),
        },
      ]);
      setOrbStatus('idle');
    } catch (err) {
      setErrorBanner(err instanceof Error ? err.message : 'Unable to start session with Asha');
    } finally {
      setInitializing(false);
    }
  }, [connectVoiceSocket, endVoiceCall, preferredLanguage, user?.full_name, user?.patient_id]);

  useEffect(() => {
    void startFreshJourney();
    return () => {
      clearTimers();
      try {
        wsRef.current?.close();
      } catch {
        // ignore
      }
      try {
        currentTtsFileRef.current?.delete();
      } catch {
        // ignore
      }
      void stopPlayback();
    };
    // Initialize once per patient/language session (not on recorder state changes)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [user?.patient_id]);

  const sendTextTurn = useCallback(
    async (text: string) => {
      const cleaned = text.trim();
      if (!cleaned) return;
      setErrorBanner(null);

      let activeJid = journeyId;
      if (!activeJid) {
        const j = await coveApi.createJourney({
          channel: 'voice',
          language: preferredLanguage,
          patient_id: user?.patient_id || null,
        });
        activeJid = j.journey_id;
        setJourneyId(activeJid);
        connectVoiceSocket(activeJid);
      }

      setMessages((prev) => [
        ...prev,
        {
          id: `p-${Date.now()}`,
          speaker: 'patient',
          text: cleaned,
          timestamp: new Date().toISOString(),
        },
      ]);
      setOrbStatus('thinking');
      orbStatusRef.current = 'thinking';

      const wasInterrupted = interruptedNextTurnRef.current;
      interruptedNextTurnRef.current = false;

      try {
        let response: TurnResponse;
        const ws = wsRef.current;
        if (ws && ws.readyState === WebSocket.OPEN) {
          response = await new Promise<TurnResponse>((resolve, reject) => {
            const fallbackTimer = setTimeout(async () => {
              pendingRestResolveRef.current = null;
              try {
                const restRes = await coveApi.postTurn(activeJid!, {
                  text: cleaned,
                  channel: 'voice',
                  language: preferredLanguage,
                  interrupted_previous: wasInterrupted,
                });
                resolve(restRes);
              } catch (e) {
                reject(e);
              }
            }, 6000);

            pendingRestResolveRef.current = (wsRes) => {
              clearTimeout(fallbackTimer);
              resolve(wsRes);
            };

            ws.send(
              JSON.stringify({
                type: 'turn',
                text: cleaned,
                channel: 'voice',
                language: preferredLanguage,
                interrupted_previous: wasInterrupted,
              })
            );
          });
        } else {
          response = await coveApi.postTurn(activeJid, {
            text: cleaned,
            channel: 'voice',
            language: preferredLanguage,
            interrupted_previous: wasInterrupted,
          });
        }

        setJourneyState(response.state);
        if (response.escalation?.urgency === 'CRITICAL') {
          setActiveEscalation(response.escalation);
          await Haptics.notificationAsync(Haptics.NotificationFeedbackType.Error);
        }

        setMessages((prev) => [
          ...prev,
          {
            id: `a-${Date.now()}`,
            speaker: 'assistant',
            text: response.reply,
            language: response.language,
            latencyMs: response.latency_ms,
            citations: response.citations,
            toolCalls: response.tool_calls,
            timestamp: new Date().toISOString(),
          },
        ]);

        await speakReply(response.reply, response.language);
      } catch (err) {
        setOrbStatus('idle');
        setErrorBanner(err instanceof Error ? err.message : 'Failed to send turn to Asha');
      }
    },
    [connectVoiceSocket, journeyId, preferredLanguage, speakReply, user?.patient_id]
  );

  const stopRecordingAndSend = useCallback(async () => {
    if (sendingGuardRef.current) return;
    sendingGuardRef.current = true;
    clearTimers();
    setOrbStatus('thinking');
    orbStatusRef.current = 'thinking';
    await Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light);

    try {
      await recorder.stop();
      const uri = recorder.uri || recorderState.url;
      if (!uri) {
        scheduleAutoRelisten();
        return;
      }

      const stt = await coveApi.transcribeAudio(uri, preferredLanguage);
      const transcript = (stt.text || '').trim();
      if (!transcript) {
        setOrbStatus('idle');
        setErrorBanner("Didn't catch clear speech — tap the orb to speak again or type below.");
        return;
      }
      await sendTextTurn(transcript);
    } catch (err) {
      setOrbStatus('idle');
      setErrorBanner(
        err instanceof Error
          ? err.message
          : 'Voice transcription failed. You can also use text chat below.'
      );
    } finally {
      sendingGuardRef.current = false;
    }
  }, [clearTimers, preferredLanguage, recorder, recorderState.url, scheduleAutoRelisten, sendTextTurn]);

  // Adaptive VAD Silence Detection while recording (matches website useVoice.ts)
  useEffect(() => {
    if (orbStatus !== 'listening' || typeof recorderState.metering !== 'number') {
      return;
    }

    const db = recorderState.metering;
    if (Date.now() < calibratingUntilRef.current) {
      // Calibrate ambient room floor during the first 500ms without triggering speech
      if (db > -120 && db < -15) {
        noiseFloorDbRef.current = noiseFloorDbRef.current * 0.8 + db * 0.2;
      }
      return;
    }

    const threshold = Math.min(-16, Math.max(-32, noiseFloorDbRef.current + 14));

    if (db < threshold && db > -120) {
      noiseFloorDbRef.current = noiseFloorDbRef.current * 0.94 + db * 0.06;
    }

    if (db >= threshold) {
      speechFramesRef.current += 1;
      if (speechFramesRef.current >= 4) {
        speechDetectedRef.current = true;
      }
      if (silenceTimerRef.current) {
        clearTimeout(silenceTimerRef.current);
        silenceTimerRef.current = null;
      }
    } else if (speechDetectedRef.current && !silenceTimerRef.current) {
      silenceTimerRef.current = setTimeout(() => {
        silenceTimerRef.current = null;
        if (orbStatusRef.current === 'listening') {
          void stopRecordingAndSend();
        }
      }, 1500);
    }
  }, [orbStatus, recorderState.metering, stopRecordingAndSend]);

  const handleOrbPress = useCallback(async () => {
    if (orbStatus === 'thinking') return;

    if (orbStatus === 'speaking') {
      // Immediate Barge-In: stop Asha playback, notify backend, start mic recording
      interruptedNextTurnRef.current = true;
      await stopPlayback();
      if (journeyId) {
        void coveApi.reportBargeIn(journeyId).catch(() => {});
      }
      setIsCallActive(true);
      isCallActiveRef.current = true;
      await startRecordingTurn();
      return;
    }

    if (orbStatus === 'listening') {
      await stopRecordingAndSend();
      return;
    }

    setIsCallActive(true);
    isCallActiveRef.current = true;
    await startRecordingTurn();
  }, [journeyId, orbStatus, startRecordingTurn, stopPlayback, stopRecordingAndSend]);

  return {
    journeyId,
    journeyState,
    orbStatus,
    isCallActive,
    meteringLevel,
    wsConnected,
    messages,
    activeEscalation,
    errorBanner,
    initializing,
    clearError: () => setErrorBanner(null),
    handleOrbPress,
    endVoiceCall,
    sendTextTurn,
    startFreshJourney,
    stopPlayback,
  };
}
