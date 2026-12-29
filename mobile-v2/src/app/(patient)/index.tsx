import React, { useCallback, useEffect, useRef, useState } from 'react';
import {
  KeyboardAvoidingView,
  Modal,
  Platform,
  Pressable,
  ScrollView,
  Text,
  TextInput,
  View,
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { useRouter } from 'expo-router';
import Constants from 'expo-constants';
import * as Haptics from 'expo-haptics';
import {
  AlertTriangle,
  Calendar,
  CalendarClock,
  MessageCircle,
  MessageSquare,
  Mic,
  PhoneCall,
  PhoneOff,
  RotateCcw,
  Send,
  ShieldCheck,
  Sliders,
  Volume2,
  VolumeX,
  Wrench,
  X,
} from 'lucide-react-native';
import {
  createJourney,
  fetchIncomingRtcCall,
  fetchVoiceConfig,
  updateVoiceConfig,
} from '../../api/client';
import type { TurnDialogue, VoiceConfig } from '../../api/types';
import { ActiveCallOverlay } from '../../components/ActiveCallOverlay';
import { CoveHeaderBar } from '../../components/CoveHeaderBar';
import { HexBackdrop } from '../../components/HexBackdrop';
import { SignalOrb, type SignalOrbState } from '../../components/SignalOrb';
import { useGeminiLive } from '../../hooks/useGeminiLive';
import { useVoiceReceptionist } from '../../hooks/useVoiceReceptionist';
import { useWebRtcCall } from '../../hooks/useWebRtcCall';
import { useAuthStore } from '../../store/useAuthStore';

const LANGUAGES: Array<{ code: 'en' | 'auto' | 'hi' | 'kn'; label: string }> = [
  { code: 'en', label: 'EN' },
  { code: 'auto', label: 'EN / हिं / क' },
  { code: 'hi', label: 'हिंदी' },
  { code: 'kn', label: 'ಕನ್ನಡ' },
];

export default function PatientVoiceScreen() {
  const router = useRouter();
  const { user, health } = useAuthStore();
  const isExpoGo = Constants.executionEnvironment === 'storeClient';

  const [journeyId, setJourneyId] = useState<string | null>(null);
  const [dialogue, setDialogue] = useState<TurnDialogue[]>([]);
  const [liveCaption, setLiveCaption] = useState<string>(
    'Tap the orb to speak with Asha, your hospital concierge.'
  );
  const [interimIn, setInterimIn] = useState('');
  const [interimOut, setInterimOut] = useState('');
  const [safetyAlert, setSafetyAlert] = useState<string | null>(null);

  const [language, setLanguage] = useState<'en' | 'hi' | 'kn' | 'auto'>('auto');
  const [ttsEnabled, setTtsEnabled] = useState(true);
  const [channel, setChannel] = useState<'voice' | 'whatsapp'>('voice');
  const [textInput, setTextInput] = useState('');

  // Modals matching website bottom action buttons
  const [chatModalOpen, setChatModalOpen] = useState(false);
  const [whatsAppModalOpen, setWhatsAppModalOpen] = useState(false);
  const [voiceModalOpen, setVoiceModalOpen] = useState(false);

  // Voice provider settings (Gemini Live + Sarvam AI; no ElevenLabs)
  const [voiceConfig, setVoiceConfig] = useState<VoiceConfig | null>(null);
  const [liveVoice, setLiveVoice] = useState('Aoede');
  const [sarvamSpeaker, setSarvamSpeaker] = useState('priya');
  const [useGeminiLiveMode, setUseGeminiLiveMode] = useState(true);

  const [incomingCall, setIncomingCall] = useState<{
    journeyId: string;
    staffName: string;
  } | null>(null);

  const scrollRef = useRef<React.ComponentRef<typeof ScrollView>>(null);
  const rtc = useWebRtcCall('patient');

  const appendBubble = useCallback((item: Omit<TurnDialogue, 'id' | 'timestamp'>) => {
    setDialogue((prev) => [
      ...prev,
      {
        ...item,
        id: `${Date.now()}_${Math.random().toString(36).slice(2, 7)}`,
        timestamp: new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }),
      },
    ]);
  }, []);

  const initNewJourney = useCallback(async () => {
    try {
      const res = await createJourney({
        channel: 'voice',
        language,
        patient_id: user?.patient_id ?? null,
      });
      const jid = res.journey_id;
      if (!jid) throw new Error('Journey ID missing from server response');
      setJourneyId(jid);
      setSafetyAlert(null);
      const greeting =
        res.greeting ||
        `Namaste ${user?.full_name?.split(' ')[0] || ''}! I am Asha, your hospital concierge. How can I help you today?`;
      setLiveCaption(greeting);
      setDialogue([
        {
          id: 'greet-1',
          speaker: 'cove',
          speakerName: 'Asha · Cove Voice',
          text: greeting,
          timestamp: new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }),
        },
      ]);
      return jid;
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Unable to connect to hospital database.';
      setLiveCaption(msg);
      return null;
    }
  }, [language, user?.full_name, user?.patient_id]);

  useEffect(() => {
    void initNewJourney();
    fetchVoiceConfig()
      .then((cfg) => {
        setVoiceConfig(cfg);
        if (cfg.gemini_live_voice) setLiveVoice(cfg.gemini_live_voice);
        setUseGeminiLiveMode(Boolean(cfg.gemini_live_configured) && !isExpoGo);
      })
      .catch(() => {});
  }, [initNewJourney, isExpoGo]);

  // Poll /api/rtc/incoming for incoming staff WebRTC calls
  useEffect(() => {
    if (rtc.callState !== 'idle') return;
    const poll = () => {
      fetchIncomingRtcCall({
        journeyId: journeyId || undefined,
        patientId: user?.patient_id || undefined,
      })
        .then((res) => {
          if (res.incoming && res.incoming.status === 'ringing') {
            setIncomingCall({
              journeyId: res.incoming.journey_id,
              staffName: res.incoming.staff_name || 'Hospital Triage Desk',
            });
          }
        })
        .catch(() => {});
    };
    const timer = setInterval(poll, 4000);
    return () => clearInterval(timer);
  }, [journeyId, rtc.callState, user?.patient_id]);

  const geminiLive = useGeminiLive({
    ttsEnabled,
    onInputTranscript: (txt, finished) => {
      setInterimIn(txt);
      if (txt.trim()) setLiveCaption(txt.trim());
      if (finished && txt.trim()) {
        appendBubble({ speaker: 'patient', speakerName: user?.full_name || 'You', text: txt.trim() });
        setInterimIn('');
      }
    },
    onOutputTranscript: (txt, finished) => {
      setInterimOut(txt);
      if (txt.trim()) setLiveCaption(txt.trim());
      if (finished && txt.trim()) {
        appendBubble({ speaker: 'cove', speakerName: 'Asha · Gemini Live', text: txt.trim() });
        setInterimOut('');
      }
    },
    onTurnComplete: (payload) => {
      if (interimIn.trim()) {
        appendBubble({ speaker: 'patient', speakerName: user?.full_name || 'You', text: interimIn.trim() });
        setInterimIn('');
      }
      if (interimOut.trim()) {
        appendBubble({
          speaker: 'cove',
          speakerName: 'Asha · Gemini Live',
          text: interimOut.trim(),
          latencyMs: payload.latency_ms,
        });
        setLiveCaption(interimOut.trim());
        setInterimOut('');
      }
    },
    onToolEvent: (tc) => {
      appendBubble({
        speaker: 'system',
        speakerName: 'Hospital Tool',
        text: `Executed ${String(tc.tool_name || tc.name || 'tool')}`,
        toolCalls: [String(tc.tool_name || tc.name || 'tool')],
      });
    },
    onEscalation: (esc) => {
      const reason = String(esc.trigger_reason || esc.reason || 'Please stay on the line, help is coming shortly.');
      setSafetyAlert(reason);
      setLiveCaption('Please stay on the line, help is coming shortly.');
    },
    onError: (errMsg) => {
      if (errMsg.includes('NATIVE_AUDIO_UNAVAILABLE')) {
        setUseGeminiLiveMode(false);
        setLiveCaption('Classic Voice ready · Tap the orb to speak.');
      } else {
        setLiveCaption(errMsg);
      }
    },
    onRtcIncomingCall: (payload) => {
      if (payload.journey_id) {
        setIncomingCall({
          journeyId: payload.journey_id,
          staffName: payload.staff_name || 'Front-Desk Staff',
        });
      }
    },
    onRtcCallEnded: () => {
      setIncomingCall(null);
      rtc.endCall();
    },
  });

  const classicVoice = useVoiceReceptionist({
    journeyId,
    language,
    ttsEnabled,
    voiceId: sarvamSpeaker,
    onUserSpeech: (spokenText) => {
      setLiveCaption(spokenText);
      appendBubble({
        speaker: 'patient',
        speakerName: user?.full_name || 'You',
        text: spokenText,
      });
    },
    onTurnComplete: (res) => {
      setLiveCaption(res.reply);
      appendBubble({
        speaker: 'cove',
        speakerName: 'Asha · Cove Voice',
        text: res.reply,
        language: res.language,
        latencyMs: res.latency_ms,
        isSafetyAlert: Boolean(res.escalation),
        toolCalls: res.tool_calls?.map((t) => t.tool_name),
      });
      if (res.escalation) {
        setSafetyAlert(res.escalation.trigger_reason || res.escalation.reason || 'Escalated to staff');
      }
    },
    onEscalation: (esc) => {
      setSafetyAlert(String(esc.trigger_reason || esc.reason || 'Escalated to staff'));
      setLiveCaption('Please stay on the line, help is coming shortly.');
    },
    onRtcIncomingCall: (payload) => {
      if (payload.journey_id) {
        setIncomingCall({
          journeyId: payload.journey_id,
          staffName: payload.staff_name || 'Front-Desk Staff',
        });
      }
    },
    onRtcCallEnded: () => {
      setIncomingCall(null);
      rtc.endCall();
    },
  });

  const geminiCanRun = Boolean(health?.gemini_live_configured || voiceConfig?.gemini_live_configured) && !isExpoGo;
  const isLiveActive = geminiLive.state === 'live' || geminiLive.state === 'connecting';

  const orbState: SignalOrbState =
    geminiLive.state === 'error' || classicVoice.error
      ? 'error'
      : geminiLive.aiSpeaking || classicVoice.isSpeaking
      ? 'speaking'
      : geminiLive.state === 'connecting' || classicVoice.isThinking || classicVoice.isTranscribing
      ? 'thinking'
      : geminiLive.state === 'live' || classicVoice.isRecording
      ? 'listening'
      : 'idle';

  const orbPillLabel =
    orbState === 'speaking'
      ? 'TAP TO INTERRUPT'
      : orbState === 'listening'
      ? 'LISTENING…'
      : orbState === 'thinking'
      ? 'THINKING…'
      : 'TAP TO SPEAK';

  const handleOrbPress = async () => {
    if (Platform.OS !== 'web') {
      void Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Medium);
    }
    let activeJid = journeyId;
    if (!activeJid) {
      activeJid = await initNewJourney();
      if (!activeJid) return;
    }

    if (useGeminiLiveMode && geminiCanRun) {
      if (geminiLive.aiSpeaking) {
        geminiLive.interrupt();
        return;
      }
      if (isLiveActive) {
        await geminiLive.stop();
      } else {
        await geminiLive.start(activeJid, language, liveVoice);
      }
      return;
    }

    if (classicVoice.isSpeaking) {
      await classicVoice.bargeIn();
      return;
    }
    if (classicVoice.isRecording) {
      await classicVoice.stopRecordingAndSend();
    } else {
      await classicVoice.startRecording();
    }
  };

  const handleSendText = async () => {
    const clean = textInput.trim();
    if (!clean || !journeyId) return;
    setTextInput('');

    if (useGeminiLiveMode && geminiLive.state === 'live' && channel === 'voice') {
      appendBubble({ speaker: 'patient', speakerName: user?.full_name || 'You', text: clean });
      geminiLive.sendText(clean);
      return;
    }

    appendBubble({
      speaker: 'patient',
      speakerName: `${user?.full_name || 'You'} (${channel === 'whatsapp' ? 'WhatsApp' : 'Text'})`,
      text: clean,
    });
    await classicVoice.sendTextTurn(clean, channel);
  };

  const handleReset = async () => {
    await geminiLive.stop();
    classicVoice.stopPlayback();
    await initNewJourney();
  };

  const handleAnswerIncoming = async () => {
    if (!incomingCall) return;
    await geminiLive.stop();
    classicVoice.stopPlayback();
    const targetJid = incomingCall.journeyId;
    setIncomingCall(null);
    await rtc.answerCall(targetJid);
  };

  const handleSaveVoiceSettings = async () => {
    try {
      const updated = await updateVoiceConfig({
        live_voice: liveVoice,
        sarvam_speaker: sarvamSpeaker,
        provider: 'sarvam',
      });
      setVoiceConfig(updated);
      setVoiceModalOpen(false);
    } catch {}
  };

  const maskedPhone = user?.phone ? `••••••${user.phone.slice(-4)}` : '••••••';

  return (
    <SafeAreaView className="flex-1 bg-cove-noir" edges={['top']}>
      <CoveHeaderBar
        liveConnected={geminiLive.state === 'live' || Boolean(journeyId)}
        rightSlot={
          <>
            <Pressable
              onPress={() => setTtsEnabled((v) => !v)}
              className="w-8 h-8 rounded-full bg-cove-noir-subtle border border-cove-plum/40 items-center justify-center"
            >
              {ttsEnabled ? (
                <Volume2 size={14} color="#FAF4EC" />
              ) : (
                <VolumeX size={14} color="#8A6C86" />
              )}
            </Pressable>
            <Pressable
              onPress={() => setVoiceModalOpen(true)}
              className="w-8 h-8 rounded-full bg-cove-noir-subtle border border-cove-plum/40 items-center justify-center"
            >
              <Sliders size={14} color="#FAF4EC" />
            </Pressable>
          </>
        }
      />

      {/* Active WebRTC Call Bar */}
      <ActiveCallOverlay
        callState={rtc.callState}
        peerLabel="Hospital Front Desk"
        journeyId={rtc.activeJourneyId}
        isMuted={rtc.isMuted}
        usingRelay={rtc.usingRelay}
        errorMsg={rtc.errorMsg}
        onToggleMute={rtc.toggleMute}
        onEndCall={rtc.endCall}
      />

      {/* Main Website-Matched Dark Aubergine Voice AI Stage */}
      <View className="flex-1 bg-cove-noir justify-between px-4 py-3">
        <HexBackdrop color="#E6C8B2" opacity={0.045} />

        {/* Top Meta Row: Profile Recognized + Asha Live Badge + Language Switcher */}
        <View className="gap-2.5">
          <View className="flex-row items-center justify-between">
            <View className="flex-row items-center gap-1.5 flex-1 pr-2">
              <ShieldCheck size={14} color="#2E7D5B" />
              <Text className="text-xs text-cove-sand/90 font-medium" numberOfLines={1}>
                Profile Recognized: {user?.full_name?.split(' ')[0] || 'Patient'} ({maskedPhone})
              </Text>
            </View>
            <View className="px-2.5 py-1 rounded-full bg-white/10 border border-white/15">
              <Text className="text-[10px] font-semibold text-cove-sand">
                {useGeminiLiveMode && geminiCanRun
                  ? 'Asha Live · Speech-to-Speech'
                  : 'Asha · Auto-VAD Voice'}
              </Text>
            </View>
          </View>

          {/* Language Pill Bar matching website */}
          <View className="self-center flex-row items-center bg-cove-noir-subtle border border-cove-plum/60 rounded-full p-1 gap-1">
            {LANGUAGES.map((l) => {
              const active = language === l.code;
              return (
                <Pressable
                  key={l.code}
                  onPress={() => setLanguage(l.code)}
                  className={`px-3 py-1 rounded-full ${
                    active ? 'bg-cove-sand' : 'bg-transparent'
                  }`}
                >
                  <Text
                    className={`text-[11px] font-bold ${
                      active ? 'text-cove-noir' : 'text-cove-sand/85'
                    }`}
                  >
                    {l.label}
                  </Text>
                </Pressable>
              );
            })}
          </View>
        </View>

        {/* Center Hero: SignalOrb + Overlapping TAP TO SPEAK Pill + Live Caption + New Voice Call */}
        <View className="items-center justify-center my-auto px-2">
          <View className="items-center justify-center">
            <SignalOrb
              state={orbState}
              size={164}
              energy={isLiveActive ? geminiLive.micEnergy : classicVoice.micEnergy}
              onPress={handleOrbPress}
            />
            <Pressable
              onPress={handleOrbPress}
              className="-mt-5 px-4 py-1.5 rounded-full bg-cove-ivory border border-cove-sand flex-row items-center gap-1.5 shadow-lg"
            >
              <Mic size={13} color="#1B0B1E" />
              <Text className="text-[11px] font-extrabold tracking-wider text-cove-noir uppercase">
                {orbPillLabel}
              </Text>
            </Pressable>
          </View>

          {safetyAlert && (
            <View className="mt-3 px-3.5 py-2 rounded-2xl bg-cove-alert/20 border border-cove-alert/50 flex-row items-center gap-2">
              <AlertTriangle size={14} color="#FCA5A5" />
              <Text className="text-xs font-semibold text-red-200 flex-1">{safetyAlert}</Text>
            </View>
          )}

          <Text
            className="mt-4 text-center text-base font-medium text-cove-ivory leading-6 px-2"
            numberOfLines={3}
          >
            {interimIn || interimOut || liveCaption}
          </Text>

          {(geminiLive.error || classicVoice.error) && (
            <Text className="mt-2 text-center text-xs text-red-300 px-3">
              {geminiLive.error || classicVoice.error}
            </Text>
          )}

          <Pressable
            onPress={handleReset}
            className="mt-4 px-4 py-2 rounded-full bg-white/10 border border-white/15 flex-row items-center gap-1.5"
          >
            <RotateCcw size={13} color="#FAF4EC" />
            <Text className="text-xs font-semibold text-cove-ivory">New Voice Call</Text>
          </Pressable>
        </View>

        {/* Bottom Website-Matched 4-Pill Action Bar */}
        <View className="pt-3 border-t border-white/10 flex-row flex-wrap justify-center gap-2">
          <Pressable
            onPress={() => setChatModalOpen(true)}
            className="px-3.5 py-2 rounded-full bg-white/10 border border-white/15 flex-row items-center gap-1.5"
          >
            <MessageSquare size={13} color="#FAF4EC" />
            <Text className="text-xs font-semibold text-cove-ivory">
              Text Chat ({dialogue.length})
            </Text>
          </Pressable>

          <Pressable
            onPress={() => router.push('/(patient)/records')}
            className="px-3.5 py-2 rounded-full bg-white/10 border border-white/15 flex-row items-center gap-1.5"
          >
            <Calendar size={13} color="#FAF4EC" />
            <Text className="text-xs font-semibold text-cove-ivory">Visits &amp; Reports</Text>
          </Pressable>

          <Pressable
            onPress={() => router.push('/(patient)/appointments')}
            className="px-3.5 py-2 rounded-full bg-white/10 border border-white/15 flex-row items-center gap-1.5"
          >
            <CalendarClock size={13} color="#FAF4EC" />
            <Text className="text-xs font-semibold text-cove-ivory">Reschedule / Cancel</Text>
          </Pressable>

          <Pressable
            onPress={() => setWhatsAppModalOpen(true)}
            className="px-3.5 py-2 rounded-full bg-cove-sand flex-row items-center gap-1.5"
          >
            <MessageCircle size={13} color="#1B0B1E" />
            <Text className="text-xs font-bold text-cove-noir">WhatsApp / TG</Text>
          </Pressable>
        </View>
      </View>

      {/* Text Chat Drawer Modal */}
      <Modal visible={chatModalOpen} transparent animationType="slide">
        <KeyboardAvoidingView
          behavior={Platform.OS === 'ios' ? 'padding' : undefined}
          className="flex-1 bg-black/60 justify-end"
        >
          <View className="bg-cove-ivory rounded-t-3xl h-[80%] border-t border-cove-mauve/30 overflow-hidden">
            <View className="px-5 py-3.5 bg-cove-noir flex-row items-center justify-between">
              <Text className="text-base font-bold text-cove-ivory">
                Conversation with Asha
              </Text>
              <Pressable onPress={() => setChatModalOpen(false)}>
                <X size={20} color="#FAF4EC" />
              </Pressable>
            </View>

            <ScrollView
              ref={scrollRef}
              onContentSizeChange={() => scrollRef.current?.scrollToEnd({ animated: true })}
              contentContainerStyle={{ padding: 16, gap: 10 }}
              className="flex-1"
            >
              {dialogue.map((item) => {
                const isPatient = item.speaker === 'patient';
                const isSystem = item.speaker === 'system';
                if (isSystem) {
                  return (
                    <View
                      key={item.id}
                      className="self-center px-3 py-1 rounded-full bg-cove-warm border border-cove-mauve/20 flex-row items-center gap-1.5"
                    >
                      <Wrench size={11} color="#4C324B" />
                      <Text className="text-[11px] font-medium text-cove-plum">{item.text}</Text>
                    </View>
                  );
                }
                return (
                  <View
                    key={item.id}
                    className={`max-w-[85%] rounded-2xl px-3.5 py-2.5 ${
                      isPatient
                        ? 'self-end bg-cove-noir'
                        : 'self-start bg-white border border-cove-mauve/25'
                    }`}
                  >
                    <Text
                      className={`text-[10px] font-semibold mb-0.5 ${
                        isPatient ? 'text-cove-sand/80' : 'text-cove-mauve'
                      }`}
                    >
                      {item.speakerName} · {item.timestamp}
                    </Text>
                    <Text
                      className={`text-sm leading-5 ${
                        isPatient ? 'text-cove-ivory' : 'text-cove-noir'
                      }`}
                    >
                      {item.text}
                    </Text>
                  </View>
                );
              })}
            </ScrollView>

            <View className="px-3 py-2.5 bg-white border-t border-cove-mauve/20 flex-row items-center gap-2">
              <Pressable
                onPress={() => setChannel((c) => (c === 'voice' ? 'whatsapp' : 'voice'))}
                className={`px-2.5 py-2 rounded-xl border ${
                  channel === 'whatsapp'
                    ? 'bg-emerald-50 border-emerald-300'
                    : 'bg-cove-ivory border-cove-mauve/25'
                }`}
              >
                <Text className="text-[10px] font-bold text-cove-noir uppercase">
                  {channel === 'whatsapp' ? 'WA' : 'Chat'}
                </Text>
              </Pressable>

              <TextInput
                value={textInput}
                onChangeText={setTextInput}
                onSubmitEditing={handleSendText}
                placeholder="Type symptoms, booking request, or question…"
                placeholderTextColor="#8A6C86"
                className="flex-1 bg-cove-ivory border border-cove-mauve/25 rounded-xl px-3 py-2 text-sm text-cove-noir"
              />

              <Pressable
                onPress={handleSendText}
                className="w-10 h-10 rounded-xl bg-cove-noir items-center justify-center"
              >
                <Send size={16} color="#FAF4EC" />
              </Pressable>
            </View>
          </View>
        </KeyboardAvoidingView>
      </Modal>

      {/* Incoming Staff WebRTC Call Modal */}
      <Modal visible={Boolean(incomingCall)} transparent animationType="fade">
        <View className="flex-1 bg-black/60 items-center justify-center px-6">
          <View className="w-full bg-cove-noir rounded-3xl p-6 border border-cove-plum items-center">
            <View className="w-16 h-16 rounded-full bg-emerald-500/20 items-center justify-center mb-3">
              <PhoneCall size={30} color="#2E7D5B" />
            </View>
            <Text className="text-xs font-bold uppercase tracking-widest text-emerald-400 mb-1">
              Incoming Hospital Call
            </Text>
            <Text className="text-xl font-bold text-cove-ivory mb-1">
              {incomingCall?.staffName}
            </Text>
            <Text className="text-xs text-cove-sand/75 mb-6 text-center">
              Live WebRTC voice connection from hospital triage desk
            </Text>
            <View className="flex-row gap-4 w-full">
              <Pressable
                onPress={() => setIncomingCall(null)}
                className="flex-1 py-3.5 rounded-2xl bg-cove-alert items-center flex-row justify-center gap-2"
              >
                <PhoneOff size={18} color="#FFFFFF" />
                <Text className="text-sm font-bold text-white">Decline</Text>
              </Pressable>
              <Pressable
                onPress={handleAnswerIncoming}
                className="flex-1 py-3.5 rounded-2xl bg-cove-success items-center flex-row justify-center gap-2"
              >
                <PhoneCall size={18} color="#FFFFFF" />
                <Text className="text-sm font-bold text-white">Answer</Text>
              </Pressable>
            </View>
          </View>
        </View>
      </Modal>

      {/* WhatsApp / Telegram Companion Modal */}
      <Modal visible={whatsAppModalOpen} transparent animationType="slide">
        <View className="flex-1 bg-black/50 justify-end">
          <View className="bg-cove-ivory rounded-t-3xl max-h-[75%] p-5 border-t border-cove-mauve/25">
            <View className="flex-row items-center justify-between mb-3">
              <View className="flex-row items-center gap-2">
                <MessageCircle size={18} color="#2E7D5B" />
                <Text className="text-lg font-bold text-cove-noir">WhatsApp &amp; Telegram</Text>
              </View>
              <Pressable onPress={() => setWhatsAppModalOpen(false)}>
                <X size={20} color="#4C324B" />
              </Pressable>
            </View>
            <ScrollView contentContainerStyle={{ gap: 10, paddingBottom: 16 }}>
              <View className="bg-emerald-50 border border-emerald-200 rounded-2xl p-3.5">
                <Text className="text-xs font-bold text-emerald-900 mb-1">
                  ArogyaCare Digital Reception
                </Text>
                <Text className="text-xs text-emerald-800 leading-5">
                  Verified appointment cards, OPD tokens, and prep checklists are delivered here automatically.
                </Text>
              </View>
              {dialogue
                .filter((d) => d.speaker !== 'system')
                .slice(-6)
                .map((d) => (
                  <View key={d.id} className="bg-white rounded-2xl p-3 border border-cove-mauve/20">
                    <Text className="text-[10px] font-bold text-cove-mauve mb-0.5">
                      {d.speakerName} · {d.timestamp}
                    </Text>
                    <Text className="text-xs text-cove-noir">{d.text}</Text>
                  </View>
                ))}
            </ScrollView>
          </View>
        </View>
      </Modal>

      {/* Voice Settings Modal (Gemini Live + Sarvam AI only) */}
      <Modal visible={voiceModalOpen} transparent animationType="slide">
        <View className="flex-1 bg-black/50 justify-end">
          <View className="bg-cove-ivory rounded-t-3xl p-5 border-t border-cove-mauve/25">
            <View className="flex-row items-center justify-between mb-4">
              <Text className="text-lg font-bold text-cove-noir">Voice AI Settings</Text>
              <Pressable onPress={() => setVoiceModalOpen(false)}>
                <X size={20} color="#4C324B" />
              </Pressable>
            </View>

            <Text className="text-xs font-bold text-cove-plum uppercase mb-2">
              Gemini Live Persona
            </Text>
            <View className="flex-row flex-wrap gap-2 mb-4">
              {(voiceConfig?.gemini_live_voices || [
                { voice_id: 'Aoede', name: 'Asha · Warm' },
                { voice_id: 'Kore', name: 'Asha · Calm' },
                { voice_id: 'Puck', name: 'Rohan · Friendly' },
                { voice_id: 'Charon', name: 'Vikram · Deep' },
              ]).map((v) => (
                <Pressable
                  key={v.voice_id}
                  onPress={() => setLiveVoice(v.voice_id)}
                  className={`px-3 py-2 rounded-xl border ${
                    liveVoice === v.voice_id
                      ? 'bg-cove-noir border-cove-noir'
                      : 'bg-white border-cove-mauve/25'
                  }`}
                >
                  <Text
                    className={`text-xs font-semibold ${
                      liveVoice === v.voice_id ? 'text-cove-ivory' : 'text-cove-noir'
                    }`}
                  >
                    {v.name}
                  </Text>
                </Pressable>
              ))}
            </View>

            <Text className="text-xs font-bold text-cove-plum uppercase mb-2">
              Sarvam Indian Voice (Classic Mode)
            </Text>
            <View className="flex-row flex-wrap gap-2 mb-4">
              {(voiceConfig?.sarvam_speakers || [
                { speaker: 'priya', name: 'Priya · Warm Receptionist' },
                { speaker: 'kavya', name: 'Kavya · Calm Clinical' },
                { speaker: 'ritu', name: 'Ritu · Multilingual' },
                { speaker: 'aditya', name: 'Aditya · Reassuring' },
              ]).map((s) => (
                <Pressable
                  key={s.speaker}
                  onPress={() => setSarvamSpeaker(s.speaker)}
                  className={`px-3 py-2 rounded-xl border ${
                    sarvamSpeaker === s.speaker
                      ? 'bg-cove-noir border-cove-noir'
                      : 'bg-white border-cove-mauve/25'
                  }`}
                >
                  <Text
                    className={`text-xs font-semibold ${
                      sarvamSpeaker === s.speaker ? 'text-cove-ivory' : 'text-cove-noir'
                    }`}
                  >
                    {s.name}
                  </Text>
                </Pressable>
              ))}
            </View>

            <Pressable
              onPress={handleSaveVoiceSettings}
              className="bg-cove-noir rounded-2xl py-3.5 items-center"
            >
              <Text className="text-sm font-bold text-cove-ivory">Save Voice Settings</Text>
            </Pressable>
          </View>
        </View>
      </Modal>
    </SafeAreaView>
  );
}
