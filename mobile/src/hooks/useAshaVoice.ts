import { useCallback, useEffect, useRef, useState } from 'react';
import { AppState, Platform } from 'react-native';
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
import { useGeminiLiveMobile } from '@/hooks/useGeminiLiveMobile';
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
  const [handsFreeEnabled, setHandsFreeEnabled] = useState(false);
  const [isCallActive, setIsCallActive] = useState(false);
  const [wsConnected, setWsConnected] = useState(false);
  const [messages, setMessages] = useState<VoiceChatMessage[]>([]);
  const [activeEscalation, setActiveEscalation] = useState<Escalation | null>(null);
  const [incomingStaffCall, setIncomingStaffCall] = useState<{
    journeyId: string;
    staffName: string;
  } | null>(null);
  const [errorBanner, setErrorBanner] = useState<string | null>(null);
  const [initializing, setInitializing] = useState(true);
  const [voiceProviderLabel, setVoiceProviderLabel] = useState<string>('Asha Voice');
  const [assistantName, setAssistantName] = useState<string>('Asha');
  const [geminiLiveConfigured, setGeminiLiveConfigured] = useState(false);
  const [geminiLiveVoice, setGeminiLiveVoice] = useState('Aoede');
  const [interimTranscript, setInterimTranscript] = useState('');

  const wsRef = useRef<WebSocket | null>(null);
  const pendingRestResolveRef = useRef<((res: TurnResponse) => void) | null>(null);
  const interruptedNextTurnRef = useRef(false);
  const currentTtsFileRef = useRef<File | null>(null);

  // Hands-free VAD & auto-relisten refs
  const handsFreeEnabledRef = useRef(false);
  const isCallActiveRef = useRef(false);
  const orbStatusRef = useRef<OrbStatus>('idle');
  const speechFramesRef = useRef(0);
  const speechDetectedRef = useRef(false);
  const noiseFloorDbRef = useRef(-48);
  const peakSpeechDbRef = useRef(-48);
  const silenceTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const relistenTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const sendingGuardRef = useRef(false);
  const calibratingUntilRef = useRef(0);
  const recordingStartedAtRef = useRef(0);
  const isRecordingRef = useRef(false);
  const journeyIdRef = useRef<string | null>(null);
  const hasStartedCurrentPlaybackRef = useRef(false);
  const playbackSessionRef = useRef(0);
  const geminiLiveStopMicRef = useRef<(() => Promise<void>) | null>(null);

  const geminiLive = useGeminiLiveMobile({
    ttsEnabled: voiceRepliesEnabled,
    onInputTranscript: (text, finished) => {
      if (!finished) {
        setInterimTranscript(text);
      } else {
        setInterimTranscript('');
      }
    },
    onOutputTranscript: (text, finished) => {
      if (!finished && text) {
        setInterimTranscript(text);
      } else if (finished) {
        setInterimTranscript('');
      }
    },
    onTurnComplete: (payload) => {
      setInterimTranscript('');
      const inText = (payload.input_text || '').trim();
      const outText = (payload.output_text || '').trim();
      const isClosingSpeech =
        /\b(goodbye|bye for now|have a great day|have a wonderful day|take care,?\s*bye|ending (?:the|this) call)\b|अलविदा|ವಿದಾಯ/i.test(
          outText
        );
      if (isClosingSpeech) {
        setHandsFreeEnabled(false);
        handsFreeEnabledRef.current = false;
        setIsCallActive(false);
        isCallActiveRef.current = false;
        void geminiLiveStopMicRef.current?.();
      }
      setMessages((prev) => {
        const next = [...prev];
        if (inText) {
          next.push({
            id: `gl-p-${Date.now()}`,
            speaker: 'patient',
            text: inText,
            timestamp: new Date().toISOString(),
          });
        }
        if (outText) {
          next.push({
            id: `gl-a-${Date.now() + 1}`,
            speaker: 'assistant',
            text: outText,
            latencyMs: payload.latency_ms,
            timestamp: new Date().toISOString(),
          });
        }
        return next;
      });
    },
    onEscalation: (esc) => {
      const typed = esc as unknown as Escalation;
      if (typed?.urgency === 'CRITICAL') {
        setActiveEscalation(typed);
        void Haptics.notificationAsync(Haptics.NotificationFeedbackType.Error);
      }
      setHandsFreeEnabled(false);
      handsFreeEnabledRef.current = false;
      setIsCallActive(false);
      isCallActiveRef.current = false;
      void geminiLiveStopMicRef.current?.();
    },
    onJourneyUpdate: (j) => {
      if (typeof j.current_state === 'string') {
        setJourneyState(j.current_state);
        if (j.current_state === 'COMPLETED' || j.current_state === 'ESCALATED_TO_HUMAN') {
          setHandsFreeEnabled(false);
          handsFreeEnabledRef.current = false;
          setIsCallActive(false);
          isCallActiveRef.current = false;
          void geminiLiveStopMicRef.current?.();
        }
      }
    },
    onError: (err) => {
      setErrorBanner(err);
    },
  });

  const useGeminiLiveActive = geminiLiveConfigured && geminiLive.isNativePcmSupported;
  geminiLiveStopMicRef.current = geminiLive.stopLiveMic;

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
    handsFreeEnabledRef.current = handsFreeEnabled;
  }, [handsFreeEnabled]);

  useEffect(() => {
    isCallActiveRef.current = isCallActive;
  }, [isCallActive]);

  useEffect(() => {
    isRecordingRef.current = recorderState.isRecording;
  }, [recorderState.isRecording]);

  useEffect(() => {
    journeyIdRef.current = journeyId;
  }, [journeyId]);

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
    playbackSessionRef.current += 1;
    hasStartedCurrentPlaybackRef.current = false;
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
    peakSpeechDbRef.current = -48;
    calibratingUntilRef.current = Date.now() + 400;

    const perm = await requestRecordingPermissionsAsync();
    if (!perm.granted) {
      setIsCallActive(false);
      isCallActiveRef.current = false;
      setOrbStatus('idle');
      setErrorBanner('Microphone permission is required for voice chat. You can still type below.');
      return;
    }

    await stopPlayback();
    if (isRecordingRef.current) {
      try {
        await recorder.stop();
      } catch {
        // ignore
      }
    }

    try {
      await setAudioModeAsync({
        allowsRecording: true,
        playsInSilentMode: true,
        shouldRouteThroughEarpiece: false,
      });

      await recorder.prepareToRecordAsync();
      recorder.record();
      const now = Date.now();
      recordingStartedAtRef.current = now;
      calibratingUntilRef.current = now + 650;
      setOrbStatus('listening');
      orbStatusRef.current = 'listening';
      await Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light);
    } catch (err) {
      setIsCallActive(false);
      isCallActiveRef.current = false;
      setOrbStatus('idle');
      orbStatusRef.current = 'idle';
      setErrorBanner(
        err instanceof Error
          ? `Microphone error: ${err.message}`
          : 'Could not start microphone recording. Check mic permissions and try again.'
      );
    }
  }, [clearTimers, recorder, stopPlayback]);

  const scheduleAutoRelisten = useCallback(async () => {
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
    }, 600);
  }, [startRecordingTurn]);

  // Track when the CURRENT TTS clip actually begins playing, so a stale didJustFinish
  // from the previous turn can never prematurely start the mic while Asha is speaking.
  useEffect(() => {
    if (orbStatus === 'speaking' && playerStatus.playing) {
      hasStartedCurrentPlaybackRef.current = true;
    }
  }, [orbStatus, playerStatus.playing]);

  // Detect ElevenLabs MP3 playback completion cleanly -> auto-relisten after echo decay
  useEffect(() => {
    if (
      orbStatus === 'speaking' &&
      hasStartedCurrentPlaybackRef.current &&
      playerStatus.didJustFinish &&
      !playerStatus.playing
    ) {
      hasStartedCurrentPlaybackRef.current = false;
      void scheduleAutoRelisten();
    }
  }, [playerStatus.didJustFinish, playerStatus.playing, orbStatus, scheduleAutoRelisten]);

  const speakReply = useCallback(
    async (rawText: string, language?: string) => {
      if (!voiceRepliesEnabled || !rawText.trim()) {
        await scheduleAutoRelisten();
        return;
      }

      // Reset playback-started guard BEFORE switching orbStatus to 'speaking'
      hasStartedCurrentPlaybackRef.current = false;
      const mySession = ++playbackSessionRef.current;

      // Stop mic recording completely while Asha speaks so loudspeaker output never echoes into mic
      if (isRecordingRef.current) {
        try {
          await recorder.stop();
        } catch {
          // ignore
        }
      }

      const spoken = cleanSpokenText(rawText);
      setOrbStatus('speaking');
      orbStatusRef.current = 'speaking';

      // Pure loudspeaker playback mode (allowsRecording: false)
      try {
        await setAudioModeAsync({
          allowsRecording: false,
          playsInSilentMode: true,
          shouldRouteThroughEarpiece: false,
        });
      } catch {
        // ignore audio mode warning
      }

      // Use device Speech.speak when Gemini Live native audio stream isn't active (no ElevenLabs/Sarvam)
      const speechLang =
        language === 'hi' ? 'hi-IN' : language === 'kn' ? 'kn-IN' : 'en-IN';
      Speech.speak(spoken, {
        language: speechLang,
        rate: 0.98,
        onDone: () => {
          if (playbackSessionRef.current === mySession) {
            void scheduleAutoRelisten();
          }
        },
        onStopped: () => {
          if (playbackSessionRef.current === mySession && orbStatusRef.current === 'speaking') {
            setOrbStatus('idle');
          }
        },
        onError: () => {
          if (playbackSessionRef.current === mySession) {
            void scheduleAutoRelisten();
          }
        },
      });
    },
    [recorder, scheduleAutoRelisten, voiceRepliesEnabled]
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
        } else if (packet.type === 'rtc_incoming_call') {
          const p = packet.payload as { journey_id?: string; staff_name?: string };
          setIncomingStaffCall({
            journeyId: p.journey_id || jid,
            staffName: p.staff_name || 'Hospital Staff',
          });
          void Haptics.notificationAsync(Haptics.NotificationFeedbackType.Warning);
        } else if (packet.type === 'rtc_call_ended') {
          setIncomingStaffCall(null);
        } else if (packet.type === 'staff_message') {
          const p = packet.payload as { text?: string; staff_name?: string; timestamp?: string };
          if (p.text) {
            setMessages((prev) => [
              ...prev,
              {
                id: `staff-${Date.now()}`,
                speaker: 'assistant',
                text: `${p.staff_name ? `[${p.staff_name}] ` : ''}${p.text}`,
                timestamp: p.timestamp || new Date().toISOString(),
              },
            ]);
          }
        }
      } catch {
        // ignore malformed packet
      }
    };
  }, []);

  const geminiLiveDisconnect = geminiLive.disconnect;
  const endVoiceCall = useCallback(async () => {
    setHandsFreeEnabled(false);
    handsFreeEnabledRef.current = false;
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
    await geminiLiveDisconnect();
    setOrbStatus('idle');
    await Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light);
  }, [clearTimers, geminiLiveDisconnect, recorder, stopPlayback]);

  const endVoiceCallRef = useRef(endVoiceCall);
  endVoiceCallRef.current = endVoiceCall;

  // Close hands-free immediately on logout, app background/close, or unmount
  useEffect(() => {
    if (!user) {
      void endVoiceCallRef.current();
    }
  }, [user]);

  useEffect(() => {
    const sub = AppState.addEventListener('change', (nextState) => {
      if (nextState !== 'active' && (handsFreeEnabledRef.current || isCallActiveRef.current)) {
        void endVoiceCallRef.current();
      }
    });
    const handleBeforeUnload = () => {
      if (handsFreeEnabledRef.current || isCallActiveRef.current) {
        void endVoiceCallRef.current();
      }
    };
    if (Platform.OS === 'web' && typeof window !== 'undefined') {
      window.addEventListener('beforeunload', handleBeforeUnload);
      window.addEventListener('pagehide', handleBeforeUnload);
    }
    return () => {
      sub.remove();
      if (Platform.OS === 'web' && typeof window !== 'undefined') {
        window.removeEventListener('beforeunload', handleBeforeUnload);
        window.removeEventListener('pagehide', handleBeforeUnload);
      }
      void endVoiceCallRef.current();
    };
  }, []);

  const startFreshJourney = useCallback(async () => {
    setInitializing(true);
    setErrorBanner(null);
    setActiveEscalation(null);
    await endVoiceCall();

    try {
      const [journey, vCfg] = await Promise.all([
        coveApi.createJourney({
          channel: 'voice',
          language: preferredLanguage,
          patient_id: user?.patient_id || null,
        }),
        coveApi.voiceConfig().catch(() => null),
      ]);
      if (vCfg) {
        if (vCfg.assistant_name) setAssistantName(vCfg.assistant_name);
        const glCfg = Boolean(vCfg.gemini_live_configured);
        const glVoice = vCfg.gemini_live_voice || 'Aoede';
        setGeminiLiveConfigured(glCfg);
        setGeminiLiveVoice(glVoice);

        if (glCfg) {
          setVoiceProviderLabel(
            geminiLive.isNativePcmSupported ? 'Gemini Live · Speech-to-Speech' : 'Gemini Live'
          );
          void geminiLive.prewarm(journey.journey_id, preferredLanguage, glVoice);
        } else {
          setVoiceProviderLabel('Gemini Live');
        }
      }
      setJourneyId(journey.journey_id);
      journeyIdRef.current = journey.journey_id;
      setJourneyState(journey.current_state);
      connectVoiceSocket(journey.journey_id);

      const firstName = user?.full_name?.split(' ')[0] || 'there';
      const welcome =
        preferredLanguage === 'hi'
          ? `Namaste ${user?.full_name || ''} ji! Main Asha hoon, ArogyaCare se. Aapki profile verified hai — batayein main appointment, test prep, ya report mein kya madad karoon?`
          : preferredLanguage === 'kn'
          ? `Namaskara ${firstName}! Naanu Asha, ArogyaCare Hospital ninda. Nimma profile verified aagide — appointment, test prep athava report bagge naanu hege sahaya maadabahudu?`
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

      setInitializing(false);

      // Play welcome greeting if voice replies are enabled, without hijacking the microphone
      // into an auto-listen loop while the user might want to type.
      void speakReply(welcome, preferredLanguage);
    } catch (err) {
      setErrorBanner(err instanceof Error ? err.message : 'Unable to start session with Asha');
      setInitializing(false);
    }
  }, [connectVoiceSocket, endVoiceCall, preferredLanguage, speakReply, user?.full_name, user?.patient_id]);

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
    // Initialize once per patient session (not on recorder/player state changes)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [user?.patient_id]);

  const sendTextTurn = useCallback(
    async (text: string) => {
      const cleaned = text.trim();
      if (!cleaned) return;
      setErrorBanner(null);

      // Typing stops any active voice playback/recording cleanly so mic loop never clashes with text
      if (orbStatusRef.current === 'speaking') {
        interruptedNextTurnRef.current = true;
      }
      await stopPlayback();
      if (isRecordingRef.current) {
        try {
          await recorder.stop();
        } catch {
          // ignore
        }
      }

      let activeJid = journeyIdRef.current;
      if (!activeJid) {
        const j = await coveApi.createJourney({
          channel: 'voice',
          language: preferredLanguage,
          patient_id: user?.patient_id || null,
        });
        activeJid = j.journey_id;
        setJourneyId(activeJid);
        journeyIdRef.current = activeJid;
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
            }, 4000);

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
        const isConversationOver =
          response.state === 'COMPLETED' ||
          response.state === 'ESCALATED_TO_HUMAN' ||
          response.escalation?.urgency === 'CRITICAL';
        if (isConversationOver) {
          setHandsFreeEnabled(false);
          handsFreeEnabledRef.current = false;
          setIsCallActive(false);
          isCallActiveRef.current = false;
          void geminiLiveStopMicRef.current?.();
        }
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
            latencyMs:
              response.latency?.orchestration_ms ??
              response.latency?.total_ms ??
              response.latency_ms,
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
    [connectVoiceSocket, preferredLanguage, recorder, speakReply, stopPlayback, user?.patient_id]
  );

  const stopRecordingAndSend = useCallback(async () => {
    if (sendingGuardRef.current) return;
    sendingGuardRef.current = true;
    clearTimers();
    setOrbStatus('thinking');
    orbStatusRef.current = 'thinking';
    await Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light);

    try {
      try {
        await recorder.stop();
      } catch {}
      setOrbStatus('idle');
      setErrorBanner(
        'Gemini Live native mic streaming requires a Development Build. Please type your message below — Gemini Live will reply with voice.'
      );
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

  const triggerBargeIn = useCallback(async () => {
    interruptedNextTurnRef.current = true;
    await stopPlayback();
    if (journeyIdRef.current) {
      void coveApi.reportBargeIn(journeyIdRef.current).catch(() => {});
    }
    const keepHandsFree = handsFreeEnabledRef.current;
    setIsCallActive(keepHandsFree);
    isCallActiveRef.current = keepHandsFree;
    await Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Medium);
    await startRecordingTurn();
  }, [startRecordingTurn, stopPlayback]);

  // Adaptive Peak-Hysteresis VAD Stop-Detection (only active in Hands-Free mode while listening)
  useEffect(() => {
    if (!handsFreeEnabledRef.current || orbStatus !== 'listening' || typeof recorderState.metering !== 'number') {
      return;
    }

    const db = recorderState.metering;
    if (db === 0 || db <= -120) return;
    if (Date.now() < calibratingUntilRef.current) {
      if (db > -120 && db < -12) {
        noiseFloorDbRef.current = noiseFloorDbRef.current * 0.8 + db * 0.2;
      }
      return;
    }

    const startThreshold = Math.min(-16, Math.max(-38, noiseFloorDbRef.current + 10));

    if (!speechDetectedRef.current) {
      if (db < startThreshold && db > -120) {
        noiseFloorDbRef.current = noiseFloorDbRef.current * 0.94 + db * 0.06;
      }
      if (db >= startThreshold) {
        speechFramesRef.current += 1;
        peakSpeechDbRef.current = Math.max(peakSpeechDbRef.current, db);
        if (speechFramesRef.current >= 4) {
          speechDetectedRef.current = true;
        }
      }
      return;
    }

    // Once user has started speaking, track peak voice level and use hysteresis to detect pause cleanly
    if (db > peakSpeechDbRef.current) {
      peakSpeechDbRef.current = db;
    }
    const continueThreshold = Math.max(
      startThreshold,
      Math.min(-14, peakSpeechDbRef.current - 14)
    );

    if (db >= continueThreshold) {
      if (silenceTimerRef.current) {
        clearTimeout(silenceTimerRef.current);
        silenceTimerRef.current = null;
      }
    } else if (!silenceTimerRef.current) {
      silenceTimerRef.current = setTimeout(() => {
        silenceTimerRef.current = null;
        if (orbStatusRef.current === 'listening') {
          void stopRecordingAndSend();
        }
      }, 1100);
    }
  }, [orbStatus, recorderState.metering, stopRecordingAndSend]);

  const toggleHandsFree = useCallback(async () => {
    if (handsFreeEnabledRef.current) {
      await Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light);
      await endVoiceCall();
      return;
    }
    setHandsFreeEnabled(true);
    handsFreeEnabledRef.current = true;
    setIsCallActive(true);
    isCallActiveRef.current = true;
    await Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Medium);
    if (useGeminiLiveActive && journeyIdRef.current) {
      try {
        await stopPlayback();
        await geminiLive.startLiveMic(
          journeyIdRef.current,
          preferredLanguage,
          geminiLiveVoice
        );
        return;
      } catch {
        // Fall through to turn-based recording
      }
    }
    if (orbStatusRef.current === 'idle') {
      await startRecordingTurn();
    }
  }, [
    endVoiceCall,
    geminiLive,
    geminiLiveVoice,
    preferredLanguage,
    startRecordingTurn,
    stopPlayback,
    useGeminiLiveActive,
  ]);

  const handleOrbPress = useCallback(async () => {
    if (useGeminiLiveActive && journeyIdRef.current) {
      if (geminiLive.liveState === 'connecting') return;
      if (geminiLive.aiSpeaking) {
        await Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Medium);
        geminiLive.interrupt();
        return;
      }
      if (geminiLive.liveState === 'live') {
        await Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light);
        await geminiLive.stopLiveMic();
        setIsCallActive(false);
        isCallActiveRef.current = false;
        return;
      }
      try {
        await Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Medium);
        await stopPlayback();
        setIsCallActive(true);
        isCallActiveRef.current = true;
        await geminiLive.startLiveMic(
          journeyIdRef.current,
          preferredLanguage,
          geminiLiveVoice
        );
        return;
      } catch {
        // Fall through to standard expo-audio turn-based voice if PCM stream fails
      }
    }

    if (orbStatus === 'thinking') return;

    if (orbStatus === 'speaking') {
      await triggerBargeIn();
      return;
    }

    if (orbStatus === 'listening') {
      if (Date.now() - recordingStartedAtRef.current < 450) return;
      await stopRecordingAndSend();
      return;
    }

    // Single-turn voice capture unless Hands-Free toggle is explicitly turned ON
    const keepHandsFree = handsFreeEnabledRef.current;
    setIsCallActive(keepHandsFree);
    isCallActiveRef.current = keepHandsFree;
    await startRecordingTurn();
  }, [
    geminiLive,
    geminiLiveVoice,
    orbStatus,
    preferredLanguage,
    startRecordingTurn,
    stopPlayback,
    stopRecordingAndSend,
    triggerBargeIn,
    useGeminiLiveActive,
  ]);

  // Fallback polling for incoming staff WebRTC calls (catches calls after reload or on newer sessions)
  useEffect(() => {
    const pid = user?.patient_id;
    if (!pid || user?.role !== 'patient') return;
    let cancelled = false;

    const checkIncoming = async () => {
      try {
        const res = await coveApi.incomingRtcCall(pid);
        if (cancelled) return;
        if (res.incoming?.journey_id) {
          setIncomingStaffCall((prev) =>
            prev?.journeyId === res.incoming!.journey_id
              ? prev
              : {
                  journeyId: res.incoming!.journey_id,
                  staffName: res.incoming!.staff_name || 'Hospital Staff',
                }
          );
        } else {
          setIncomingStaffCall((prev) => (prev ? null : prev));
        }
      } catch {
        // ignore transient polling errors
      }
    };

    void checkIncoming();
    const timer = setInterval(() => {
      void checkIncoming();
    }, 3000);

    return () => {
      cancelled = true;
      clearInterval(timer);
    };
  }, [user?.patient_id, user?.role]);

  const effectiveOrbStatus: OrbStatus = useGeminiLiveActive
    ? geminiLive.aiSpeaking
      ? 'speaking'
      : geminiLive.liveState === 'live'
      ? 'listening'
      : geminiLive.liveState === 'connecting'
      ? 'thinking'
      : orbStatus
    : orbStatus;

  const effectiveMetering =
    useGeminiLiveActive && geminiLive.liveState === 'live'
      ? geminiLive.micEnergy
      : meteringLevel;

  const effectiveProviderLabel = useGeminiLiveActive
    ? geminiLive.liveState === 'live'
      ? 'Gemini Live · Duplex'
      : geminiLive.liveState === 'ready'
      ? 'Gemini Live · Pre-Warmed'
      : voiceProviderLabel
    : voiceProviderLabel;

  return {
    journeyId,
    journeyState,
    orbStatus: effectiveOrbStatus,
    handsFreeEnabled,
    isCallActive,
    meteringLevel: effectiveMetering,
    wsConnected: wsConnected || (useGeminiLiveActive && (geminiLive.liveState === 'ready' || geminiLive.liveState === 'live')),
    messages,
    interimTranscript,
    activeEscalation,
    incomingStaffCall,
    dismissIncomingCall: () => setIncomingStaffCall(null),
    errorBanner,
    initializing,
    voiceProviderLabel: effectiveProviderLabel,
    assistantName,
    clearError: () => setErrorBanner(null),
    handleOrbPress,
    stopRecordingAndSend,
    triggerBargeIn,
    toggleHandsFree,
    endVoiceCall,
    sendTextTurn,
    startFreshJourney,
    stopPlayback,
  };
}
