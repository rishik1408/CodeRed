import React, { useRef, useState, type ComponentRef } from 'react';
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
import * as Haptics from 'expo-haptics';
import {
  ChevronUp,
  MessageSquare,
  Mic,
  MicOff,
  PhoneCall,
  PhoneOff,
  RotateCcw,
  Send,
  ShieldCheck,
  Sparkles,
  Volume2,
  VolumeX,
  X,
  Zap,
} from 'lucide-react-native';
import { SafeAreaView } from 'react-native-safe-area-context';

import { CoveLogo } from '@/components/CoveLogo';
import { EmergencyBanner } from '@/components/EmergencyBanner';
import { HeroVoiceOrb } from '@/components/HeroVoiceOrb';
import { HexGridBackdrop } from '@/components/HexGridBackdrop';
import { WakingUpBanner } from '@/components/WakingUpBanner';
import { useAshaVoice } from '@/hooks/useAshaVoice';
import { useWebRtcCall } from '@/hooks/useWebRtcCall';
import { useAuthStore, type LanguagePref } from '@/store/useAuthStore';

const QUICK_PROMPTS = [
  'When is my appointment?',
  'Check my lab report status',
  'Fasting prep instructions',
  'Book Orthopedics tomorrow 10:30 AM',
];

const LANG_CYCLE: LanguagePref[] = ['auto', 'en', 'hi', 'kn'];

export default function PatientVoiceScreen() {
  const user = useAuthStore((s) => s.user);
  const preferredLanguage = useAuthStore((s) => s.preferredLanguage);
  const setPreferredLanguage = useAuthStore((s) => s.setPreferredLanguage);
  const voiceRepliesEnabled = useAuthStore((s) => s.voiceRepliesEnabled);
  const setVoiceRepliesEnabled = useAuthStore((s) => s.setVoiceRepliesEnabled);

  const {
    journeyId,
    journeyState,
    orbStatus,
    handsFreeEnabled,
    isCallActive,
    meteringLevel,
    wsConnected,
    messages,
    interimTranscript,
    activeEscalation,
    incomingStaffCall,
    dismissIncomingCall,
    errorBanner,
    voiceProviderLabel,
    assistantName,
    clearError,
    handleOrbPress,
    stopRecordingAndSend,
    triggerBargeIn,
    toggleHandsFree,
    endVoiceCall,
    sendTextTurn,
    startFreshJourney,
  } = useAshaVoice();

  const firstName = user?.full_name?.split(' ')[0] || user?.full_name || 'Patient';

  const patientCall = useWebRtcCall('patient');

  const [inputText, setInputText] = useState('');
  const [drawerOpen, setDrawerOpen] = useState(false);
  const scrollRef = useRef<ComponentRef<typeof ScrollView> | null>(null);

  const latestMessage = messages[messages.length - 1];

  const handleSendText = async () => {
    const val = inputText.trim();
    if (!val) return;
    setInputText('');
    await Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light);
    await sendTextTurn(val);
  };

  const cycleLanguage = async () => {
    const idx = LANG_CYCLE.indexOf(preferredLanguage);
    const next = LANG_CYCLE[(idx + 1) % LANG_CYCLE.length];
    await Haptics.selectionAsync();
    await setPreferredLanguage(next);
  };

  return (
    <View className="flex-1 bg-alabaster">
      <HexGridBackdrop variant="light" />
      <SafeAreaView className="flex-1" edges={['top']}>
        <KeyboardAvoidingView
          behavior={Platform.OS === 'ios' ? 'padding' : 'height'}
          className="flex-1"
        >
          {/* Header Bar */}
          <View className="px-4 pt-2 pb-3 flex-row items-center justify-between bg-white/95 border-b border-mauve/15">
            <View className="flex-1">
              <View className="flex-row items-center gap-2.5">
                <CoveLogo theme="light" size="sm" showTagline={false} />
                <View className="flex-row items-center gap-1 bg-emerald-50 border border-emerald/30 px-2 py-0.5 rounded-full">
                  <ShieldCheck size={11} color="#10B981" />
                  <Text className="text-[10px] font-bold text-emerald-700">
                    {user?.patient_id || 'VERIFIED'}
                  </Text>
                </View>
              </View>
              <Text className="text-[11px] text-mauve mt-1">
                {user?.full_name} · {wsConnected ? 'Live WS' : 'REST Sync'} ·{' '}
                {journeyState.replace(/_/g, ' ')}
              </Text>
            </View>

            <View className="flex-row items-center gap-1.5">
              <Pressable
                onPress={cycleLanguage}
                className="px-2.5 py-1.5 rounded-xl bg-ivory border border-mauve/25"
              >
                <Text className="text-[11px] font-bold uppercase text-plum">
                  {preferredLanguage}
                </Text>
              </Pressable>

              <Pressable
                onPress={() => {
                  void Haptics.selectionAsync();
                  void setVoiceRepliesEnabled(!voiceRepliesEnabled);
                }}
                className="p-2 rounded-xl bg-ivory border border-mauve/25"
              >
                {voiceRepliesEnabled ? (
                  <Volume2 size={16} color="#4C324B" />
                ) : (
                  <VolumeX size={16} color="#8A7385" />
                )}
              </Pressable>

              <Pressable
                onPress={() => {
                  void Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light);
                  void startFreshJourney();
                }}
                className="p-2 rounded-xl bg-ivory border border-mauve/25"
              >
                <RotateCcw size={16} color="#1B0B1E" />
              </Pressable>
            </View>
          </View>

          <WakingUpBanner />

          {/* Incoming or Active 2-Way Live Voice Call from Hospital Staff */}
          {(incomingStaffCall || patientCall.callState !== 'idle') && (
            <View className="mx-4 mt-2 rounded-2xl bg-noir border-2 border-sand/60 p-3.5 shadow-md">
              <View className="flex-row items-center gap-2.5">
                <View
                  className={`w-2.5 h-2.5 rounded-full ${
                    patientCall.callState === 'connected'
                      ? 'bg-emerald-400'
                      : patientCall.callState === 'error'
                      ? 'bg-rose-400'
                      : 'bg-amber-400'
                  }`}
                />
                <View className="flex-1">
                  <Text className="text-sm font-bold text-alabaster">
                    {patientCall.callState === 'connected'
                      ? `Live 2-Way Call with ${incomingStaffCall?.staffName || 'Hospital Staff'}`
                      : patientCall.callState === 'connecting'
                      ? 'Connecting live audio…'
                      : patientCall.callState === 'error'
                      ? patientCall.errorMsg || 'Call connection failed'
                      : `Incoming live call from ${incomingStaffCall?.staffName || 'Hospital Staff'}`}
                  </Text>
                  {patientCall.callState === 'idle' && incomingStaffCall && (
                    <Text className="text-[11px] text-sand/90 mt-0.5">
                      A hospital triage nurse / front-desk supervisor is calling you now — tap Answer Call to speak live.
                    </Text>
                  )}
                </View>
              </View>

              <View className="flex-row items-center gap-2 mt-3">
                {patientCall.callState === 'idle' && incomingStaffCall && (
                  <>
                    <Pressable
                      onPress={() => {
                        void Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Medium);
                        void endVoiceCall();
                        void patientCall.answerCall(incomingStaffCall.journeyId);
                      }}
                      className="flex-1 py-2 rounded-xl bg-emerald-600 flex-row items-center justify-center gap-1.5"
                    >
                      <PhoneCall size={14} color="#FFFFFF" />
                      <Text className="text-xs font-bold text-white">Answer Call</Text>
                    </Pressable>
                    <Pressable
                      onPress={() => {
                        void Haptics.selectionAsync();
                        dismissIncomingCall();
                      }}
                      className="px-4 py-2 rounded-xl bg-white/15 flex-row items-center justify-center gap-1.5"
                    >
                      <PhoneOff size={14} color="#FAF4EC" />
                      <Text className="text-xs font-semibold text-alabaster">Decline</Text>
                    </Pressable>
                  </>
                )}

                {patientCall.callState !== 'idle' && (
                  <>
                    {patientCall.supportsNativeWebRtc && (
                      <Pressable
                        onPress={patientCall.toggleMute}
                        className="flex-1 py-2 rounded-xl bg-white/15 flex-row items-center justify-center gap-1.5"
                      >
                        {patientCall.isMuted ? (
                          <MicOff size={14} color="#FAF4EC" />
                        ) : (
                          <Mic size={14} color="#FAF4EC" />
                        )}
                        <Text className="text-xs font-semibold text-alabaster">
                          {patientCall.isMuted ? 'Unmute' : 'Mute'}
                        </Text>
                      </Pressable>
                    )}
                    <Pressable
                      onPress={() => {
                        dismissIncomingCall();
                        patientCall.endCall();
                      }}
                      className="flex-1 py-2 rounded-xl bg-rose-600 flex-row items-center justify-center gap-1.5"
                    >
                      <PhoneOff size={14} color="#FFFFFF" />
                      <Text className="text-xs font-bold text-white">End Call</Text>
                    </Pressable>
                  </>
                )}
              </View>
            </View>
          )}

          {/* Emergency Safety Banner */}
          {activeEscalation && <EmergencyBanner escalation={activeEscalation} />}

          {errorBanner && (
            <Pressable
              onPress={clearError}
              className="mx-4 mt-2 px-3.5 py-2.5 rounded-xl bg-amber-50 border border-amber/40 flex-row items-center justify-between"
            >
              <Text className="flex-1 text-xs font-medium text-amber-900">
                {errorBanner}
              </Text>
              <X size={14} color="#92400E" />
            </Pressable>
          )}

          {/* Main Voice Hero Stage + Transcript Canvas */}
          <ScrollView
            className="flex-1"
            contentContainerClassName="flex-grow justify-between pb-3"
          >
            {/* Dark Aubergine Voice Hero Stage matching website */}
            <View className="mx-4 mt-3 rounded-3xl bg-noir border border-plum/50 p-4 items-center shadow-md">
              <View className="w-full flex-row items-center justify-between mb-1">
                <View className="flex-row items-center gap-1.5 flex-1">
                  <ShieldCheck size={13} color="#2E7D5B" />
                  <Text className="text-[10px] font-mono text-sand/90" numberOfLines={1}>
                    Profile Recognized: {firstName}
                  </Text>
                </View>
                <View className="px-2.5 py-0.5 rounded-full bg-white/10">
                  <Text className="text-[10px] font-semibold text-sand">
                    {voiceProviderLabel}
                  </Text>
                </View>
              </View>

              <HeroVoiceOrb
                status={orbStatus}
                meteringLevel={meteringLevel}
                onPress={handleOrbPress}
                darkStage
              />

              <Text className="text-base font-bold text-white text-center mt-1">
                {orbStatus === 'thinking'
                  ? `${assistantName} is checking hospital records…`
                  : orbStatus === 'speaking'
                  ? `${assistantName} is speaking (tap to interrupt)…`
                  : orbStatus === 'listening'
                  ? 'Listening · Speak naturally'
                  : `Namaste ${firstName}! Tap the orb to speak`}
              </Text>
              <Text className="text-[11px] text-ivory/75 text-center mt-0.5 px-2">
                Because you are logged in, {assistantName} already knows your name, phone, and profile.
              </Text>

              {/* Voice Control Action Row */}
              <View className="flex-row flex-wrap items-center justify-center gap-2 mt-3">
                <Pressable
                  onPress={() => void toggleHandsFree()}
                  className={`px-3.5 py-1.5 rounded-full border flex-row items-center gap-1.5 active:opacity-80 ${
                    handsFreeEnabled
                      ? 'bg-plum border-sand/50'
                      : 'bg-white/10 border-white/15'
                  }`}
                >
                  <Sparkles size={12} color="#E6C8B2" />
                  <Text className="text-xs font-semibold text-ivory">
                    {handsFreeEnabled ? 'Hands-Free: ON' : 'Hands-Free'}
                  </Text>
                </Pressable>

                {orbStatus === 'listening' && (
                  <Pressable
                    onPress={() => void stopRecordingAndSend()}
                    className="px-3.5 py-1.5 rounded-full bg-emerald flex-row items-center gap-1.5 active:opacity-85"
                  >
                    <Send size={12} color="#FFFFFF" />
                    <Text className="text-xs font-semibold text-white">
                      Send Speech Now
                    </Text>
                  </Pressable>
                )}

                {orbStatus === 'speaking' && (
                  <Pressable
                    onPress={() => void triggerBargeIn()}
                    className="px-3.5 py-1.5 rounded-full bg-crimson flex-row items-center gap-1.5 active:opacity-85"
                  >
                    <Zap size={12} color="#FFFFFF" />
                    <Text className="text-xs font-semibold text-white">
                      Interrupt / Barge-In
                    </Text>
                  </Pressable>
                )}

                {(isCallActive || handsFreeEnabled) && (
                  <Pressable
                    onPress={() => void endVoiceCall()}
                    className="px-3.5 py-1.5 rounded-full bg-white/10 border border-crimson/50 flex-row items-center gap-1.5 active:opacity-80"
                  >
                    <PhoneOff size={12} color="#F87171" />
                    <Text className="text-xs font-semibold text-red-300">
                      Mic Off
                    </Text>
                  </Pressable>
                )}
              </View>
            </View>

            {/* Quick Suggestions */}
            <ScrollView
              horizontal
              showsHorizontalScrollIndicator={false}
              contentContainerClassName="px-4 gap-2 mt-3"
            >
              {QUICK_PROMPTS.map((prompt) => (
                <Pressable
                  key={prompt}
                  onPress={() => {
                    void Haptics.selectionAsync();
                    void sendTextTurn(prompt);
                  }}
                  className="px-3.5 py-2 rounded-full bg-white border border-mauve/25 shadow-sm active:bg-ivory"
                >
                  <Text className="text-xs font-medium text-noir">{prompt}</Text>
                </Pressable>
              ))}
            </ScrollView>

            {/* Latest Turn Preview Card + Slide-up Transcript Trigger */}
            <View className="px-4 mt-4">
              <Pressable
                onPress={() => {
                  void Haptics.selectionAsync();
                  setDrawerOpen(true);
                }}
                className="bg-white rounded-3xl border border-mauve/20 p-4 shadow-sm"
              >
                <View className="flex-row items-center justify-between mb-1.5">
                  <View className="flex-row items-center gap-1.5">
                    <Sparkles size={13} color="#4C324B" />
                    <Text className="text-[11px] font-bold uppercase tracking-wider text-plum">
                      {latestMessage?.speaker === 'patient'
                        ? 'You asked'
                        : 'Asha · Live Transcript'}
                    </Text>
                  </View>
                  <View className="flex-row items-center gap-1 bg-ivory px-2.5 py-1 rounded-full">
                    <MessageSquare size={11} color="#4C324B" />
                    <Text className="text-[11px] font-semibold text-plum">
                      {messages.length} turns
                    </Text>
                    <ChevronUp size={12} color="#4C324B" />
                  </View>
                </View>

                <Text className="text-sm text-noir leading-5" numberOfLines={4}>
                  {interimTranscript
                    ? `“${interimTranscript}…”`
                    : latestMessage?.text ||
                      'Tap the orb above to start speaking with Asha, or open the chat drawer to type.'}
                </Text>

                {latestMessage?.citations && latestMessage.citations.length > 0 && (
                  <View className="mt-2 flex-row flex-wrap gap-1.5">
                    {latestMessage.citations.map((c) => (
                      <View
                        key={c.kb_id}
                        className="px-2 py-0.5 rounded-full bg-ivory border border-plum/20"
                      >
                        <Text className="text-[10px] font-semibold text-plum">
                          {c.kb_id} · {c.title}
                        </Text>
                      </View>
                    ))}
                  </View>
                )}
              </Pressable>
            </View>
          </ScrollView>

          {/* Compact Text Chat Bar */}
          <View className="px-4 py-2.5 bg-white border-t border-mauve/15 flex-row items-center gap-2">
            <Pressable
              onPress={() => setDrawerOpen(true)}
              className="p-2.5 rounded-xl bg-ivory border border-mauve/20"
            >
              <MessageSquare size={18} color="#4C324B" />
            </Pressable>
            <TextInput
              value={inputText}
              onChangeText={setInputText}
              onSubmitEditing={handleSendText}
              placeholder="Or type to Asha (EN / HI)…"
              placeholderTextColor="#8A7385"
              returnKeyType="send"
              className="flex-1 bg-alabaster border border-mauve/25 rounded-2xl px-3.5 py-2.5 text-sm text-noir"
            />
            <Pressable
              onPress={handleSendText}
              className="p-2.5 rounded-2xl bg-plum active:opacity-85"
            >
              <Send size={18} color="#FFFFFF" />
            </Pressable>
          </View>
        </KeyboardAvoidingView>
      </SafeAreaView>

      {/* Full Slide-Up Bilingual Transcript Modal */}
      <Modal
        visible={drawerOpen}
        animationType="slide"
        presentationStyle="pageSheet"
        onRequestClose={() => setDrawerOpen(false)}
      >
        <SafeAreaView className="flex-1 bg-alabaster">
          <KeyboardAvoidingView
            behavior={Platform.OS === 'ios' ? 'padding' : 'height'}
            className="flex-1"
          >
            <View className="px-5 py-3.5 bg-white border-b border-mauve/20 flex-row items-center justify-between">
              <View>
                <Text className="text-base font-bold text-noir">
                  Conversation Transcript
                </Text>
                <Text className="text-xs text-mauve">
                  Journey {journeyId || 'Initializing'} · Zero-Repeat Verified
                </Text>
              </View>
              <Pressable
                onPress={() => setDrawerOpen(false)}
                className="p-2 rounded-full bg-ivory"
              >
                <X size={18} color="#1B0B1E" />
              </Pressable>
            </View>

            <ScrollView
              ref={scrollRef}
              onContentSizeChange={() => scrollRef.current?.scrollToEnd({ animated: true })}
              keyboardShouldPersistTaps="handled"
              className="flex-1 px-4"
              contentContainerClassName="py-4 gap-3"
            >
              {messages.map((m) => {
                const isPatient = m.speaker === 'patient';
                return (
                  <View
                    key={m.id}
                    className={`max-w-[85%] rounded-2xl px-4 py-3 ${
                      isPatient
                        ? 'self-end bg-noir'
                        : 'self-start bg-white border border-mauve/20 shadow-sm'
                    }`}
                  >
                    <Text
                      className={`text-[10px] font-bold uppercase tracking-wider mb-1 ${
                        isPatient ? 'text-sand/80' : 'text-plum'
                      }`}
                    >
                      {isPatient ? 'You' : 'Asha'}
                      {m.latencyMs ? ` · ${Math.round(m.latencyMs)}ms` : ''}
                    </Text>
                    <Text
                      className={`text-sm leading-5 ${
                        isPatient ? 'text-alabaster' : 'text-noir'
                      }`}
                    >
                      {m.text}
                    </Text>
                  </View>
                );
              })}
            </ScrollView>

            <View className="px-4 py-3 bg-white border-t border-mauve/20 flex-row items-center gap-2">
              <TextInput
                value={inputText}
                onChangeText={setInputText}
                onSubmitEditing={handleSendText}
                placeholder="Message Asha in English or Hinglish…"
                placeholderTextColor="#8A7385"
                returnKeyType="send"
                className="flex-1 bg-alabaster border border-mauve/25 rounded-2xl px-3.5 py-2.5 text-sm text-noir"
              />
              <Pressable
                onPress={handleSendText}
                className="p-2.5 rounded-2xl bg-plum active:opacity-85"
              >
                <Send size={18} color="#FFFFFF" />
              </Pressable>
            </View>
          </KeyboardAvoidingView>
        </SafeAreaView>
      </Modal>
    </View>
  );
}
