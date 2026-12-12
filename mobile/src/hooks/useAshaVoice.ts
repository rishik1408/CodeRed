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
  const [wsConnected, setWsConnected] = useState(false);
  const [messages, setMessages] = useState<VoiceChatMessage[]>([]);
  const [activeEscalation, setActiveEscalation] = useState<Escalation | null>(null);
  const [errorBanner, setErrorBanner] = useState<string | null>(null);
  const [initializing, setInitializing] = useState(true);

  const wsRef = useRef<WebSocket | null>(null);
  const pendingRestResolveRef = useRef<((res: TurnResponse) => void) | null>(null);
  const interruptedNextTurnRef = useRef(false);
  const currentTtsFileRef = useRef<File | null>(null);

  const recorder = useAudioRecorder({
    ...RecordingPresets.HIGH_QUALITY,
    isMeteringEnabled: true,
  });
  const recorderState = useAudioRecorderState(recorder, 100);
  const player = useAudioPlayer(null, { updateInterval: 150 });
  const playerStatus = useAudioPlayerStatus(player);

  // Normalize dB metering (-60..0) -> 0..1 for HeroVoiceOrb animation
  const meteringLevel =
    orbStatus === 'listening' && typeof recorderState.metering === 'number'
      ? Math.max(0, Math.min(1, (recorderState.metering + 55) / 50))
      : 0;

  // Detect playback completion cleanly
  useEffect(() => {
    if (orbStatus === 'speaking' && playerStatus.didJustFinish) {
      setOrbStatus('idle');
    }
  }, [playerStatus.didJustFinish, orbStatus]);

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

  const speakReply = useCallback(
    async (rawText: string, language?: string) => {
      if (!voiceRepliesEnabled || !rawText.trim()) {
        setOrbStatus('idle');
        return;
      }

      const spoken = cleanSpokenText(rawText);
      setOrbStatus('speaking');

      try {
        await setAudioModeAsync({
          allowsRecording: false,
          playsInSilentMode: true,
        });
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
          onDone: () => setOrbStatus('idle'),
          onStopped: () => setOrbStatus('idle'),
          onError: () => setOrbStatus('idle'),
        });
      }
    },
    [player, voiceRepliesEnabled]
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

  const startFreshJourney = useCallback(async () => {
    setInitializing(true);
    setErrorBanner(null);
    setActiveEscalation(null);
    await stopPlayback();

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
  }, [connectVoiceSocket, preferredLanguage, stopPlayback, user?.full_name, user?.patient_id]);

  useEffect(() => {
    void startFreshJourney();
    return () => {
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
  }, [startFreshJourney, stopPlayback]);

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

      const patientMsgId = `p-${Date.now()}`;
      setMessages((prev) => [
        ...prev,
        {
          id: patientMsgId,
          speaker: 'patient',
          text: cleaned,
          timestamp: new Date().toISOString(),
        },
      ]);
      setOrbStatus('thinking');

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

  const startRecordingTurn = useCallback(async () => {
    setErrorBanner(null);
    const perm = await requestRecordingPermissionsAsync();
    if (!perm.granted) {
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
    await Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Medium);
  }, [recorder, stopPlayback]);

  const stopRecordingAndSend = useCallback(async () => {
    setOrbStatus('thinking');
    await Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light);
    try {
      await recorder.stop();
      const uri = recorder.uri;
      if (!uri) {
        setOrbStatus('idle');
        setErrorBanner('No audio captured. Please try speaking again.');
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
    }
  }, [preferredLanguage, recorder, sendTextTurn]);

  const handleOrbPress = useCallback(async () => {
    if (orbStatus === 'thinking') return;

    if (orbStatus === 'speaking') {
      // Immediate Barge-In: stop Asha playback, notify backend, start mic recording
      interruptedNextTurnRef.current = true;
      await stopPlayback();
      if (journeyId) {
        void coveApi.reportBargeIn(journeyId).catch(() => {});
      }
      await startRecordingTurn();
      return;
    }

    if (orbStatus === 'listening') {
      await stopRecordingAndSend();
      return;
    }

    await startRecordingTurn();
  }, [journeyId, orbStatus, startRecordingTurn, stopPlayback, stopRecordingAndSend]);

  return {
    journeyId,
    journeyState,
    orbStatus,
    meteringLevel,
    wsConnected,
    messages,
    activeEscalation,
    errorBanner,
    initializing,
    clearError: () => setErrorBanner(null),
    handleOrbPress,
    sendTextTurn,
    startFreshJourney,
    stopPlayback,
  };
}
