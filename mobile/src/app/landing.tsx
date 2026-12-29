import React from 'react';
import { Pressable, ScrollView, View, useWindowDimensions } from 'react-native';
import { router } from 'expo-router';
import { StatusBar } from 'expo-status-bar';
import { ArrowUpRight, Check, Phone, ShieldAlert } from 'lucide-react-native';
import { SafeAreaView } from 'react-native-safe-area-context';

import { CoveLogo } from '@/components/CoveLogo';
import { HexGridBackdrop } from '@/components/HexGridBackdrop';
import { Button, CONTENT, Kicker, Span, Text } from '@/ui/kit';

const HOW_STEPS = [
  { title: 'Answer', body: 'Cove picks up on the first ring, at any hour, on as many lines as you need.' },
  {
    title: 'Understand',
    body: 'It works out what the patient needs and checks it against your hospital’s rules and schedules.',
  },
  {
    title: 'Resolve',
    body: 'Routine requests like bookings, changes and directions are completed on the call.',
  },
  {
    title: 'Hand off',
    body: 'Anything urgent or complex goes to the right person on your team, with a summary attached.',
  },
];

const RULES = [
  ['Booking rules', 'Follow-ups stay with the same doctor'],
  ['Departments', 'Cardiology OPD, Room 204'],
  ['Escalation paths', 'Chest pain goes straight to the triage nurse line'],
] as const;

const HOURS = [
  { window: '00:00 – 06:00', status: 'On-call triage & night queries' },
  { window: '06:00 – 09:00', status: 'Fasting lab prep & early OPD' },
  { window: '09:00 – 18:00', status: 'Peak OPD booking & overflow' },
  { window: '18:00 – 24:00', status: 'Report status & next-day prep' },
];

const HANDOFFS = [
  {
    title: 'Summary to Triage nurse line',
    who: 'Anita S. · Chest pain while booking',
    note: 'Transferred live. Symptoms and history passed on.',
  },
  {
    title: 'Summary to Billing & TPA desk',
    who: 'Ravi K. · MRI pre-approval',
    note: 'Callback requested before 5 PM. Policy number noted.',
  },
  {
    title: 'Summary to Diagnostics desk',
    who: 'Meera J. · Report not received',
    note: 'Test date and ordering doctor attached.',
  },
];

const openLogin = (mode: 'patient' | 'supervisor') =>
  router.push({ pathname: '/(auth)/login', params: { mode } });

export default function LandingScreen() {
  const { height } = useWindowDimensions();
  return (
    <View className="flex-1 bg-ivory">
      <StatusBar style="dark" />
      <HexGridBackdrop />
      <SafeAreaView className="flex-1" edges={['top', 'left', 'right']}>
        <ScrollView className="flex-1">
          <View className={`${CONTENT} justify-between px-6 pb-8`} style={{ minHeight: height * 0.82 }}>
            <Pressable
              onPress={() => openLogin('patient')}
              accessibilityRole="button"
              className="mt-3 min-h-[40px] flex-row items-center gap-2 self-center rounded-full border border-mauve/30 bg-white px-4 py-2 active:opacity-70"
            >
              <Phone size={13} color="#4C324B" />
              <Text className="shrink text-[12px] text-plum">
                <Span className="font-semibold text-noir">Introducing Cove</Span>: every hospital call answered
              </Text>
              <ArrowUpRight size={13} color="#4C324B" />
            </Pressable>

            <View className="items-center py-8">
              <CoveLogo theme="light" size="lg" showTagline={false} />
              <Text className="mt-3 text-center font-serif-italic text-[32px] leading-[40px] text-plum">
                your AI receptionist
              </Text>
              <Text className="mt-5 max-w-[440px] text-center text-[16px] leading-[26px]">
                Cove answers every call to your hospital on the first ring, books and reschedules appointments,
                and hands patients to your staff with the full context.
              </Text>
            </View>

            <LoginButtons />
          </View>

          <Band dark>
            <Heading dark kicker="Use cases" title="Everything patients call" accent="the front desk about" />
            <Body dark>
              Routine requests are completed on the call. Anything urgent or complex goes to the right person on
              your team, with a summary attached.
            </Body>
          </Band>

          <Band>
            <Heading kicker="How a call works" title="From first ring to resolved," accent="in one conversation" />
            <View className="mt-7 gap-5">
              {HOW_STEPS.map((step, i) => (
                <View key={step.title} className="flex-row gap-4">
                  <Text className="pt-0.5 font-mono text-[13px] text-mauve-text">0{i + 1}</Text>
                  <View className="flex-1">
                    <Text className="font-display-bold text-lg">{step.title}</Text>
                    <Text className="mt-1 text-[15px] leading-6">{step.body}</Text>
                  </View>
                </View>
              ))}
            </View>
            <SampleCall />
          </Band>

          <Band dark>
            <Heading dark kicker="Hospital context" title="Grounded in your hospital’s own rules" />
            <Body dark>
              Departments, doctors’ schedules, booking policies and escalation paths shape every answer, so
              patients hear what your staff would tell them.
            </Body>
            <View className="mt-6 rounded-2xl bg-white px-4">
              {RULES.map(([label, value], i) => (
                <View key={label} className={`gap-1 py-3 ${i ? 'border-t border-mauve/20' : ''}`}>
                  <Text className="font-mono text-[12px] text-mauve-text">{label}</Text>
                  <Text className="font-medium text-[15px]">{value}</Text>
                </View>
              ))}
            </View>

            <View className="my-10 h-px bg-ivory/20" />
            <Heading dark kicker="After hours" title="The front desk closes at night." accent="Cove doesn’t." />
            <Body dark>
              Patients don’t only call between nine and five. Cove answers every line at every hour, and still
              hands anything urgent to your on-call team.
            </Body>
            <View className="mt-6 rounded-2xl bg-white px-4">
              {HOURS.map((h, i) => (
                <View key={h.window} className={`gap-1 py-3 ${i ? 'border-t border-mauve/20' : ''}`}>
                  <Text className="font-mono text-[12px] text-mauve-text">{h.window}</Text>
                  <Text className="font-medium text-[15px]">{h.status}</Text>
                </View>
              ))}
            </View>
          </Band>

          <Band>
            <Heading kicker="Handoffs" title="Knows when to say" accent="“let me get someone for you”" />
            <Body>
              Cove hands the call to your staff along with a summary of the conversation, so the patient doesn’t
              have to repeat themselves.
            </Body>
            <View className="mt-6 gap-3">
              {HANDOFFS.map((h) => (
                <View key={h.title} className="gap-1 rounded-2xl border border-mauve/25 bg-white p-4">
                  <View className="flex-row items-center gap-1.5">
                    <ShieldAlert size={14} color="#4C324B" />
                    <Text className="font-mono text-[12px] text-mauve-text">{h.title}</Text>
                  </View>
                  <Text className="font-semibold text-[15px]">{h.who}</Text>
                  <Text className="text-[14px] leading-5">{h.note}</Text>
                </View>
              ))}
            </View>
          </Band>

          <View className="bg-ivory-dark">
            <View className={`${CONTENT} items-center px-6 pb-14 pt-12`}>
              <Text className="text-center font-display-bold text-[28px] leading-9">Ready when your lines are</Text>
              <Text className="mb-7 mt-1 font-serif-italic text-[24px] leading-8 text-plum">try Cove live</Text>
              <LoginButtons />
              <Text className="mt-8 text-center font-mono text-[12px] text-mauve-text">
                Safety gate active · Zero diagnosis policy
              </Text>
            </View>
          </View>
        </ScrollView>
      </SafeAreaView>
    </View>
  );
}

function LoginButtons() {
  return (
    <View className="w-full max-w-[440px] gap-3 self-center">
      <Button label="Patient Portal" onPress={() => openLogin('patient')} />
      <Button label="Staff / Supervisor Login" tone="ghost" onPress={() => openLogin('supervisor')} />
    </View>
  );
}

function Band({ dark, children }: { dark?: boolean; children: React.ReactNode }) {
  return (
    <View className={dark ? 'bg-noir' : 'border-y border-mauve/20 bg-ivory'}>
      <View className={`${CONTENT} px-6 py-12`}>{children}</View>
    </View>
  );
}

function Heading({
  kicker,
  title,
  accent,
  dark,
}: {
  kicker: string;
  title: string;
  accent?: string;
  dark?: boolean;
}) {
  return (
    <View>
      <Kicker className={dark ? 'text-sand' : ''}>{kicker}</Kicker>
      <Text
        accessibilityRole="header"
        className={`mt-2 font-display-bold text-[29px] leading-[35px] ${dark ? 'text-ivory' : ''}`}
      >
        {title}
      </Text>
      {accent ? (
        <Text className={`mt-1 font-serif-italic text-[27px] leading-[36px] ${dark ? 'text-sand' : 'text-plum'}`}>
          {accent}
        </Text>
      ) : null}
    </View>
  );
}

function Body({ dark, children }: { dark?: boolean; children: React.ReactNode }) {
  return <Text className={`mt-4 text-[16px] leading-[26px] ${dark ? 'text-ivory' : ''}`}>{children}</Text>;
}

function SampleCall() {
  return (
    <View className="mt-8 gap-3 rounded-2xl border border-mauve/25 bg-white p-4">
      <View className="flex-row flex-wrap justify-between gap-1 border-b border-mauve/20 pb-3">
        <Text className="font-mono text-[12px] text-mauve-text">Main line · ArogyaCare Hospital</Text>
        <Text className="font-mono text-[12px] text-mauve-text">Example call</Text>
      </View>
      <Line who="Cove">Good morning, ArogyaCare Hospital. How can I help you today?</Line>
      <Line who="Patient">Hi, I need to move my cardiology follow-up on Thursday.</Line>
      <Line who="Cove">
        Of course. Dr. Sharma has Friday at 9:15 AM or 2:00 PM. Which would you prefer?
      </Line>
      <Line who="Patient">Friday morning, please. Can you text me the details?</Line>
      <View className="flex-row items-center gap-3 rounded-xl border border-mauve/20 bg-ivory-dark p-3">
        <Check size={16} color="#2E7D5B" />
        <View className="flex-1">
          <Text className="font-semibold text-[14px]">Rescheduled to Fri, 9:15 AM</Text>
          <Text className="text-[13px] text-plum">Confirmation sent by SMS & WhatsApp</Text>
        </View>
      </View>
    </View>
  );
}

function Line({ who, children }: { who: 'Cove' | 'Patient'; children: string }) {
  const patient = who === 'Patient';
  return (
    <View
      className={`max-w-[88%] rounded-xl px-3.5 py-2.5 ${
        patient ? 'self-end bg-noir' : 'self-start border border-mauve/20 bg-ivory'
      }`}
    >
      <Text className={`font-mono text-[11px] ${patient ? 'text-sand' : 'text-mauve-text'}`}>{who}</Text>
      <Text className={`mt-0.5 text-[14px] leading-5 ${patient ? 'text-ivory' : ''}`}>{children}</Text>
    </View>
  );
}
