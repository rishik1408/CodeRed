import React from 'react';
import { Pressable, ScrollView, Text, View } from 'react-native';
import { router } from 'expo-router';
import { ArrowUpRight, Check, Phone, ShieldAlert } from 'lucide-react-native';
import { SafeAreaView } from 'react-native-safe-area-context';

import { CoveLogo } from '@/components/CoveLogo';
import { HexGridBackdrop } from '@/components/HexGridBackdrop';

const HOW_STEPS = [
  {
    num: '01',
    title: 'Answer',
    body: 'Cove picks up on the first ring, at any hour, on as many lines as you need.',
  },
  {
    num: '02',
    title: 'Understand',
    body: 'It works out what the patient needs and checks it against your hospital’s rules and schedules.',
  },
  {
    num: '03',
    title: 'Resolve',
    body: 'Routine requests like bookings, changes and directions are completed on the call.',
  },
  {
    num: '04',
    title: 'Hand off',
    body: 'Anything urgent or complex goes to the right person on your team, with a summary attached.',
  },
];

const HANDOFF_SUMMARIES = [
  {
    title: 'Summary to Triage nurse line',
    caller: 'Anita S.',
    reason: 'Chest pain while booking',
    note: 'Transferred live. Symptoms and history passed on.',
  },
  {
    title: 'Summary to Billing & TPA desk',
    caller: 'Ravi K.',
    reason: 'MRI pre-approval',
    note: 'Callback requested before 5 PM. Policy number noted.',
  },
  {
    title: 'Summary to Diagnostics desk',
    caller: 'Meera J.',
    reason: 'Report not received',
    note: 'Test date and ordering doctor attached.',
  },
];

export default function LandingScreen() {
  const openLogin = (mode: 'patient' | 'supervisor') => {
    router.push(`/(auth)/login?mode=${mode}`);
  };

  return (
    <View className="flex-1 bg-[#FAF4EC]">
      <HexGridBackdrop variant="light" />
      <SafeAreaView className="flex-1" edges={['top']}>
        {/* Announcement Bar */}
        <Pressable
          onPress={() => openLogin('supervisor')}
          className="border-b border-[#8A6C86]/25 bg-[#F0E7DB]/80 px-4 py-2 flex-row items-center justify-center gap-2"
        >
          <Phone size={12} color="#4C324B" />
          <Text className="text-[11px] text-[#4C324B] font-medium" numberOfLines={1}>
            <Text className="font-bold text-[#1B0B1E]">Introducing Cove</Text> — Answers every hospital call, day and night.
          </Text>
          <ArrowUpRight size={12} color="#4C324B" />
        </Pressable>

        {/* Sticky Top Header */}
        <View className="px-5 py-3 flex-row items-center justify-between bg-[#FAF4EC]/95 border-b border-[#8A6C86]/25">
          <CoveLogo theme="light" size="sm" showTagline={false} />
          <View className="flex-row items-center gap-2.5">
            <Pressable
              onPress={() => openLogin('patient')}
              className="px-3 py-1.5 rounded-md border border-[#4C324B]/30 bg-white"
            >
              <Text className="text-xs font-medium text-[#4C324B]">Patient portal</Text>
            </Pressable>
            <Pressable
              onPress={() => openLogin('supervisor')}
              className="px-3 py-1.5 rounded-md bg-[#3A223B]"
            >
              <Text className="text-xs font-medium text-[#FAF4EC]">Staff Login</Text>
            </Pressable>
          </View>
        </View>

        <ScrollView className="flex-1" contentContainerClassName="pb-12">
          {/* Hero Section */}
          <View className="px-6 py-12 items-center border-b border-[#8A6C86]/25">
            <CoveLogo theme="light" size="lg" showTagline={true} />
            <Text className="text-4xl font-bold text-[#1B0B1E] text-center mt-5 tracking-tight">
              Cove
            </Text>
            <Text className="text-2xl italic text-[#4C324B] text-center mt-1">
              your AI receptionist
            </Text>
            <Text className="text-sm text-[#1B0B1E]/75 text-center mt-4 leading-6 max-w-md">
              Cove answers every call to your hospital on the first ring, books and reschedules appointments, and hands patients to your staff with the full context.
            </Text>

            <View className="flex-row flex-wrap items-center justify-center gap-3 mt-7">
              <Pressable
                onPress={() => openLogin('supervisor')}
                className="bg-[#3A223B] px-5 py-3 rounded-md"
              >
                <Text className="text-xs font-semibold text-[#FAF4EC]">
                  Staff / Supervisor Login
                </Text>
              </Pressable>
              <Pressable
                onPress={() => openLogin('patient')}
                className="bg-white border border-[#4C324B]/30 px-5 py-3 rounded-md"
              >
                <Text className="text-xs font-semibold text-[#4C324B]">
                  Patient portal
                </Text>
              </Pressable>
            </View>
          </View>

          {/* Use Cases Intro (Deep Plum-Noir) */}
          <View className="bg-[#1B0B1E] px-6 py-12 border-b border-[#FAF4EC]/15">
            <Text className="text-[11px] uppercase tracking-widest text-[#E6C8B2]">
              Use cases
            </Text>
            <Text className="text-3xl font-bold text-[#FAF4EC] mt-2 leading-tight">
              Everything patients call{' '}
              <Text className="italic text-[#E6C8B2] font-normal">
                the front desk about
              </Text>
            </Text>
            <Text className="text-sm text-[#FAF4EC]/80 mt-4 leading-6">
              Routine requests are completed on the call. Anything urgent or complex goes to the right person on your team, with a summary attached.
            </Text>
          </View>

          {/* How It Works (Warm Ivory) */}
          <View className="px-6 py-12 border-b border-[#8A6C86]/25 bg-[#FAF4EC]">
            <Text className="text-[11px] uppercase tracking-widest text-[#8A6C86]">
              How a call works
            </Text>
            <Text className="text-3xl font-bold text-[#1B0B1E] mt-2 leading-tight">
              From first ring to resolved,{' '}
              <Text className="italic text-[#4C324B] font-normal">
                in one conversation
              </Text>
            </Text>

            <View className="mt-7 gap-5">
              {HOW_STEPS.map((step) => (
                <View key={step.num} className="border-l-2 border-[#4C324B]/30 pl-4">
                  <Text className="text-[11px] font-semibold text-[#8A6C86]">
                    {step.num}
                  </Text>
                  <Text className="text-base font-bold text-[#1B0B1E] mt-0.5">
                    {step.title}
                  </Text>
                  <Text className="text-xs text-[#1B0B1E]/75 mt-1 leading-5">
                    {step.body}
                  </Text>
                </View>
              ))}
            </View>

            {/* Sample Call Card */}
            <View className="mt-8 rounded-2xl bg-white border border-[#8A6C86]/25 p-4 shadow-sm">
              <View className="flex-row items-center justify-between pb-2.5 border-b border-[#8A6C86]/20">
                <Text className="text-[11px] text-[#8A6C86]">Main line · MediCore Hospital</Text>
                <Text className="text-[11px] text-[#8A6C86]">Example call</Text>
              </View>
              <View className="mt-3 gap-2.5">
                <View className="bg-[#FAF4EC] border border-[#8A6C86]/20 rounded-xl p-3">
                  <Text className="text-[10px] text-[#8A6C86] mb-1">Cove Front Desk</Text>
                  <Text className="text-xs text-[#1B0B1E]">
                    Good morning, MediCore Hospital. How can I help you today?
                  </Text>
                </View>
                <View className="bg-[#1B0B1E] rounded-xl p-3 ml-6">
                  <Text className="text-[10px] text-[#E6C8B2] mb-1">Patient</Text>
                  <Text className="text-xs text-[#FAF4EC]">
                    Hi, I need to move my cardiology follow-up on Thursday.
                  </Text>
                </View>
                <View className="bg-[#F0E7DB] border border-[#8A6C86]/20 rounded-xl p-3 flex-row items-center gap-2.5">
                  <Check size={14} color="#2E7D5B" />
                  <View className="flex-1">
                    <Text className="text-xs font-semibold text-[#1B0B1E]">
                      Rescheduled to Fri, 9:15 AM
                    </Text>
                    <Text className="text-[11px] text-[#4C324B]">
                      Confirmation sent by WhatsApp & SMS
                    </Text>
                  </View>
                </View>
              </View>
            </View>
          </View>

          {/* Grounded Rules (Rich Plum) */}
          <View className="bg-[#241028] px-6 py-12 border-b border-[#FAF4EC]/15">
            <Text className="text-[11px] uppercase tracking-widest text-[#E6C8B2]">
              Hospital context
            </Text>
            <Text className="text-3xl font-bold text-[#FAF4EC] mt-2 leading-tight">
              Grounded in your hospital’s own rules
            </Text>
            <Text className="text-sm text-[#FAF4EC]/80 mt-3 leading-6">
              Departments, doctors’ schedules, booking policies and escalation paths shape every answer, so patients hear what your staff would tell them.
            </Text>

            <View className="mt-6 rounded-2xl bg-[#1B0B1E] border border-[#FAF4EC]/15 p-4 gap-3">
              <View className="flex-row justify-between border-b border-[#FAF4EC]/10 pb-2">
                <Text className="text-[11px] text-[#E6C8B2]">Booking rules</Text>
                <Text className="text-xs text-[#FAF4EC] font-medium">Follow-ups stay with same doctor</Text>
              </View>
              <View className="flex-row justify-between border-b border-[#FAF4EC]/10 pb-2">
                <Text className="text-[11px] text-[#E6C8B2]">Departments</Text>
                <Text className="text-xs text-[#FAF4EC] font-medium">Cardiology OPD, 2nd floor</Text>
              </View>
              <View className="flex-row justify-between">
                <Text className="text-[11px] text-[#E6C8B2]">Escalation</Text>
                <Text className="text-xs text-[#FAF4EC] font-medium">Chest pain → Triage nurse</Text>
              </View>
            </View>
          </View>

          {/* Handoffs Section (Warm Ivory) */}
          <View className="px-6 py-12 border-b border-[#8A6C86]/25 bg-[#FAF4EC]">
            <Text className="text-[11px] uppercase tracking-widest text-[#8A6C86]">
              Handoffs
            </Text>
            <Text className="text-3xl font-bold text-[#1B0B1E] mt-2 leading-tight">
              Knows when to say{' '}
              <Text className="italic text-[#4C324B] font-normal">
                “let me get someone for you”
              </Text>
            </Text>
            <Text className="text-sm text-[#1B0B1E]/75 mt-3 leading-6">
              Cove hands the call to your staff along with a summary of the conversation, so the patient doesn’t have to repeat themselves.
            </Text>

            <View className="mt-6 gap-3">
              {HANDOFF_SUMMARIES.map((item) => (
                <View
                  key={item.title}
                  className="rounded-xl bg-white border border-[#8A6C86]/25 p-3.5"
                >
                  <View className="flex-row items-center gap-1.5">
                    <ShieldAlert size={13} color="#4C324B" />
                    <Text className="text-[11px] font-semibold text-[#8A6C86]">
                      {item.title}
                    </Text>
                  </View>
                  <Text className="text-xs font-semibold text-[#1B0B1E] mt-1.5">
                    {item.caller} · {item.reason}
                  </Text>
                  <Text className="text-xs text-[#1B0B1E]/70 mt-0.5">{item.note}</Text>
                </View>
              ))}
            </View>
          </View>

          {/* Closing CTA */}
          <View className="px-6 py-12 items-center bg-[#F0E7DB]/70 border-b border-[#8A6C86]/25">
            <Text className="text-2xl font-bold text-[#1B0B1E] text-center">
              Ready when your lines are
            </Text>
            <Text className="text-xl italic text-[#4C324B] mt-1">
              try Cove live
            </Text>
            <Text className="text-xs text-[#1B0B1E]/75 text-center mt-3 max-w-sm leading-5">
              Speak directly with the patient voice receptionist or sign in as staff to test live workflows.
            </Text>
            <View className="flex-row gap-3 mt-6">
              <Pressable
                onPress={() => openLogin('supervisor')}
                className="bg-[#3A223B] px-5 py-3 rounded-md"
              >
                <Text className="text-xs font-semibold text-[#FAF4EC]">
                  Staff / Supervisor Login
                </Text>
              </Pressable>
              <Pressable
                onPress={() => openLogin('patient')}
                className="bg-white border border-[#4C324B]/30 px-5 py-3 rounded-md"
              >
                <Text className="text-xs font-semibold text-[#4C324B]">
                  Patient portal
                </Text>
              </Pressable>
            </View>
          </View>

          {/* Footer */}
          <View className="px-6 py-6 items-center gap-2">
            <CoveLogo theme="light" size="sm" showTagline={false} />
            <Text className="text-[11px] text-[#8A6C86]">
              Safety gate active · Zero diagnosis policy
            </Text>
          </View>
        </ScrollView>
      </SafeAreaView>
    </View>
  );
}
