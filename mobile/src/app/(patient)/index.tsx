import React, { useState } from 'react';
import { Linking, Pressable, ScrollView, View, useWindowDimensions } from 'react-native';
import { router } from 'expo-router';
import {
  AudioLines,
  Ear,
  MessageSquare,
  Mic,
  MicOff,
  RotateCcw,
  Send,
  ShieldCheck,
  Volume2,
  Zap,
} from 'lucide-react-native';
import Svg, { Defs, LinearGradient, Rect, Stop } from 'react-native-svg';
import { useShallow } from 'zustand/react/shallow';

import { voiceAudio } from '@/audio/voiceSession';
import { HexGridBackdrop } from '@/components/HexGridBackdrop';
import { SignalOrb, type OrbState } from '@/components/SignalOrb';
import { PatientBanners, PatientHeader } from '@/patient/PatientHeader';
import { usePatientStore } from '@/patient/PatientSession';
import { VoicePicker } from '@/patient/VoicePicker';
import { usePatientSession } from '@/patient/context';
import { LANGUAGES, QUICK_ASKS, VOICE_TEXT, activeLanguage } from '@/patient/strings';
import { useAuthStore } from '@/store/useAuthStore';
import { Button, CONTENT, Notice, Segmented, Text, tapFeedback } from '@/ui/kit';

const NO_VOICE = 'Voice with Asha is available in the Android app. You can type to her in Chat.';

export default function TalkScreen() {
  const session = usePatientSession();
  const user = useAuthStore((s) => s.user);
  const language = useAuthStore((s) => s.preferredLanguage);
  const { width, height } = useWindowDimensions();
  const [pickVoice, setPickVoice] = useState(false);
  const s = usePatientStore(
    useShallow((st) => ({
      live: st.live,
      turn: st.turnVoice,
      call: st.call.phase,
      messages: st.messages,
      thinking: st.thinking,
      reading: st.readingAloud,
      starting: st.starting,
      startError: st.startError,
      config: st.config,
    }))
  );

  const usesLive = Boolean(s.config?.gemini_live_configured);
  const phase = s.live.phase;
  const liveOn = phase === 'live' || phase === 'connecting' || phase === 'reconnecting' || phase === 'held';
  const micOn = liveOn || s.turn.phase !== 'off';
  const connecting = phase === 'connecting' || s.turn.phase === 'starting';
  const speaking = s.live.aiSpeaking || s.turn.phase === 'speaking' || s.reading;
  const working =
    s.thinking || s.starting || s.turn.phase === 'transcribing' || s.turn.phase === 'waiting';
  const listening =
    (phase === 'live' && !s.live.muted) || s.turn.phase === 'listening';
  const orb: OrbState =
    connecting || working || phase === 'reconnecting'
      ? 'thinking'
      : speaking
        ? 'speaking'
        : listening
          ? 'listening'
          : 'idle';

  const latest = s.messages[s.messages.length - 1]?.text ?? '';
  const t = VOICE_TEXT[activeLanguage(language, latest)];
  const onCall = s.call !== 'idle' && s.call !== 'error';
  const pill = onCall
    ? t.call
    : phase === 'live' && s.live.muted
      ? t.muted
      : orb === 'speaking'
        ? t.speaking
        : orb === 'listening'
          ? t.listening
          : orb === 'thinking'
            ? t.processing
            : t.tap;
  const status = connecting
    ? t.connecting
    : phase === 'reconnecting'
      ? t.reconnecting
      : phase === 'held'
        ? t.held
        : working
          ? t.executing
          : null;
  const lastAsha = [...s.messages].reverse().find((m) => m.from === 'asha')?.text;
  const lastYou = [...s.messages].reverse().find((m) => m.from === 'you')?.text;
  const error = s.live.error ?? s.turn.error ?? s.startError;
  const onSpeaker = s.live.route === 'speaker';
  const orbSize = Math.round(Math.max(116, Math.min(200, width * 0.46, height * 0.23)));
  const first = user?.full_name.split(' ')[0] ?? '';
  const mode = usesLive
    ? phase === 'live'
      ? 'Asha Live · Duplex'
      : phase === 'ready'
        ? 'Asha Live · Ready'
        : 'Asha Live'
    : 'Asha';

  return (
    <View className="flex-1 bg-ivory">
      <HexGridBackdrop />
      <PatientHeader />
      <PatientBanners />
      <ScrollView
        className="flex-1"
        contentContainerClassName={`${CONTENT} grow gap-3 px-4 py-4`}
      >
        <View className="grow overflow-hidden rounded-3xl bg-noir-elevated">
          <View className="absolute inset-0">
            <Svg width="100%" height="100%">
              <Defs>
                <LinearGradient id="stage" x1="0" y1="0" x2="1" y2="1">
                  <Stop offset="0" stopColor="#1B0B1E" />
                  <Stop offset="0.5" stopColor="#28152B" />
                  <Stop offset="1" stopColor="#4C324B" />
                </LinearGradient>
              </Defs>
              <Rect width="100%" height="100%" fill="url(#stage)" />
            </Svg>
          </View>

          <View className="grow items-center justify-between gap-4 p-4">
            <View className="w-full gap-3">
              <View className="flex-row items-center justify-between gap-2">
                <View className="shrink flex-row items-center gap-1.5">
                  <ShieldCheck size={14} color="#7FC8A6" />
                  <Text
                    numberOfLines={1}
                    accessibilityLabel={`Verified profile: ${first}`}
                    className="shrink font-mono text-[12px] text-sand"
                  >
                    {width < 350 ? first : `Verified: ${first}`}
                  </Text>
                </View>
                <Pressable
                  onPress={() => {
                    tapFeedback();
                    setPickVoice(true);
                  }}
                  disabled={!usesLive}
                  hitSlop={8}
                  accessibilityRole="button"
                  accessibilityLabel="Choose Asha's voice"
                  className="flex-row items-center gap-1.5 rounded-full bg-white/10 px-3 py-1.5 active:opacity-70"
                >
                  {usesLive ? <AudioLines size={13} color="#E6C8B2" /> : null}
                  <Text className="font-mono text-[12px] text-ivory">{mode}</Text>
                </Pressable>
              </View>
              <Segmented
                dark
                label="Voice language"
                options={LANGUAGES}
                value={language}
                onChange={(id) => void session.setLanguage(id)}
              />
            </View>

            <View className="items-center">
              <SignalOrb
                state={orb}
                level={Math.min(1, Math.max(s.live.micEnergy, s.turn.micEnergy) * 4)}
                size={orbSize}
                disabled={onCall}
                accessibilityLabel={micOn ? 'Turn microphone off' : 'Speak with Asha'}
                onPress={() => {
                  tapFeedback();
                  void session.toggleMic();
                }}
              />
              <View
                className={`-mt-3 flex-row items-center gap-1.5 rounded-full px-3.5 py-1.5 ${
                  orb === 'listening' ? 'bg-alert' : orb === 'speaking' ? 'bg-sand' : 'bg-white'
                }`}
              >
                <Mic size={13} color={orb === 'listening' ? '#FFFFFF' : '#4C324B'} />
                <Text
                  accessibilityLiveRegion="polite"
                  className={`font-semibold text-[13px] ${orb === 'listening' ? 'text-white' : 'text-plum'}`}
                >
                  {pill}
                </Text>
              </View>
            </View>

            <View className="w-full items-center gap-2">
              {micOn && lastYou ? (
                <Text numberOfLines={2} className="text-center text-[13px] text-sand">
                  “{lastYou}”
                </Text>
              ) : null}
              <Text
                numberOfLines={6}
                className={`max-w-[560px] text-center text-[15px] leading-6 ${
                  status ? 'font-medium text-sand' : 'text-ivory'
                }`}
              >
                {status ?? lastAsha ?? ''}
              </Text>
            </View>

            <View className="w-full flex-row flex-wrap items-center justify-center gap-2">
              {speaking ? (
                <Button size="sm" tone="danger" icon={Zap} label="Interrupt" onPress={() => session.interrupt()} />
              ) : null}
              {s.turn.phase === 'listening' ? (
                <Button size="sm" tone="success" icon={Send} label="Send Now" onPress={() => session.sendSpeechNow()} />
              ) : null}
              {phase === 'live' ? (
                <>
                  <Button
                    size="sm"
                    tone={s.live.muted ? 'sand' : 'glass'}
                    icon={s.live.muted ? Mic : MicOff}
                    label={s.live.muted ? 'Unmute' : 'Mute'}
                    onPress={() => session.toggleMute()}
                  />
                  <Button
                    size="sm"
                    tone="glass"
                    icon={onSpeaker ? Ear : Volume2}
                    label={onSpeaker ? 'Earpiece' : 'Speaker'}
                    onPress={() => session.setSpeaker(!onSpeaker)}
                  />
                </>
              ) : null}
              {micOn ? (
                <Button size="sm" tone="danger" icon={MicOff} label="End" accessibilityLabel="End voice conversation" onPress={() => void session.toggleMic()} />
              ) : (
                <>
                  <Button
                    size="sm"
                    tone="glass"
                    icon={RotateCcw}
                    label="New Voice Call"
                    disabled={s.starting}
                    onPress={() => void session.newJourney()}
                  />
                  <Button
                    size="sm"
                    tone="glass"
                    icon={MessageSquare}
                    label="Text Chat"
                    onPress={() => router.navigate('/(patient)/chat')}
                  />
                </>
              )}
            </View>
          </View>
        </View>

        {error ? (
          <Notice
            tone="error"
            text={error}
            onClose={s.startError ? undefined : () => session.dismissVoiceError()}
            action={
              s.startError
                ? { label: 'Try again', onPress: () => void session.newJourney() }
                : /Settings/.test(error)
                  ? { label: 'Open', onPress: () => void Linking.openSettings() }
                  : undefined
            }
          />
        ) : null}
        {!voiceAudio.supported ? <Notice tone="info" text={NO_VOICE} /> : null}

        {!micOn ? (
          <ScrollView
            horizontal
            showsHorizontalScrollIndicator={false}
            className="-mx-4 grow-0"
            contentContainerClassName="gap-2 px-4"
          >
            {QUICK_ASKS.map((ask) => (
              <Button
                key={ask.label}
                size="sm"
                tone="ghost"
                label={ask.label}
                disabled={s.thinking}
                onPress={() => {
                  router.navigate('/(patient)/chat');
                  void session.sendText(ask.text);
                }}
              />
            ))}
          </ScrollView>
        ) : null}
      </ScrollView>
      <VoicePicker open={pickVoice} onClose={() => setPickVoice(false)} />
    </View>
  );
}
