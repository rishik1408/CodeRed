import React from 'react';
import { Pressable, ScrollView, Switch, Text, View } from 'react-native';
import { useQuery } from '@tanstack/react-query';
import * as Haptics from 'expo-haptics';
import { router } from 'expo-router';
import { Globe, LogOut, ShieldCheck, Volume2 } from 'lucide-react-native';
import { SafeAreaView } from 'react-native-safe-area-context';

import { coveApi } from '@/api/client';
import { useAuthStore, type LanguagePref } from '@/store/useAuthStore';

const LANGUAGES: Array<{ key: LanguagePref; label: string }> = [
  { key: 'auto', label: 'Auto (EN/HI/KN)' },
  { key: 'en', label: 'English' },
  { key: 'hi', label: 'Hindi' },
  { key: 'kn', label: 'Kannada (ಕನ್ನಡ)' },
];

export default function PatientProfileScreen() {
  const user = useAuthStore((s) => s.user);
  const clearSession = useAuthStore((s) => s.clearSession);
  const preferredLanguage = useAuthStore((s) => s.preferredLanguage);
  const setPreferredLanguage = useAuthStore((s) => s.setPreferredLanguage);
  const voiceRepliesEnabled = useAuthStore((s) => s.voiceRepliesEnabled);
  const setVoiceRepliesEnabled = useAuthStore((s) => s.setVoiceRepliesEnabled);

  const summaryQuery = useQuery({
    queryKey: ['patient-summary', user?.patient_id],
    queryFn: coveApi.patientSummary,
  });

  const patient = summaryQuery.data?.patient;

  const handleLogout = async () => {
    await Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Medium);
    await clearSession();
    router.replace('/(auth)/login');
  };

  return (
    <SafeAreaView className="flex-1 bg-alabaster" edges={['top']}>
      <View className="px-5 pt-2 pb-3.5 bg-white border-b border-mauve/15">
        <Text className="text-xl font-bold text-noir tracking-tight">
          Patient Profile &amp; Preferences
        </Text>
      </View>

      <ScrollView className="flex-1" contentContainerClassName="p-4 gap-4 pb-10">
        {/* Identity Card */}
        <View className="rounded-3xl bg-noir p-5 border border-sand/15">
          <View className="flex-row items-center justify-between">
            <View>
              <Text className="text-lg font-bold text-alabaster">
                {user?.full_name}
              </Text>
              <Text className="text-xs text-sand/75 mt-0.5">{user?.email}</Text>
            </View>
            <View className="bg-plum px-3 py-1.5 rounded-full flex-row items-center gap-1.5">
              <ShieldCheck size={13} color="#FFFFFF" />
              <Text className="text-xs font-bold text-white">
                {user?.patient_id || 'PATIENT'}
              </Text>
            </View>
          </View>

          {patient && (
            <View className="mt-4 pt-4 border-t border-sand/15 gap-1.5">
              <Text className="text-xs text-sand/85">
                Insurance / TPA: <Text className="font-bold">{patient.insurance_tpa}</Text>
              </Text>
              <Text className="text-xs text-sand/85">
                Allergies: <Text className="font-bold">{patient.allergies || 'None reported'}</Text>
              </Text>
              {patient.emergency_contact_name ? (
                <Text className="text-xs text-sand/85">
                  Emergency Contact: <Text className="font-bold">{patient.emergency_contact_name}</Text>
                </Text>
              ) : null}
            </View>
          )}
        </View>

        {/* Language Preference */}
        <View className="rounded-3xl bg-white border border-mauve/20 p-5">
          <View className="flex-row items-center gap-2 mb-3">
            <Globe size={16} color="#4C324B" />
            <Text className="text-sm font-bold text-noir">
              Spoken &amp; Text Language
            </Text>
          </View>
          <View className="flex-row flex-wrap gap-2">
            {LANGUAGES.map((lang) => {
              const active = preferredLanguage === lang.key;
              return (
                <Pressable
                  key={lang.key}
                  onPress={() => {
                    void Haptics.selectionAsync();
                    void setPreferredLanguage(lang.key);
                  }}
                  className={`px-3.5 py-2 rounded-xl border ${
                    active
                      ? 'bg-plum border-plum'
                      : 'bg-alabaster border-mauve/25'
                  }`}
                >
                  <Text
                    className={`text-xs font-bold ${
                      active ? 'text-white' : 'text-noir'
                    }`}
                  >
                    {lang.label}
                  </Text>
                </Pressable>
              );
            })}
          </View>
        </View>

        {/* Voice Audio Replies Toggle */}
        <View className="rounded-3xl bg-white border border-mauve/20 p-5 flex-row items-center justify-between">
          <View className="flex-row items-center gap-3 flex-1 pr-3">
            <View className="w-10 h-10 rounded-2xl bg-ivory items-center justify-center">
              <Volume2 size={18} color="#4C324B" />
            </View>
            <View className="flex-1">
              <Text className="text-sm font-bold text-noir">
                Gemini Live Voice Replies
              </Text>
              <Text className="text-xs text-mauve mt-0.5">
                Auto-play Asha’s spoken replies after every turn
              </Text>
            </View>
          </View>
          <Switch
            value={voiceRepliesEnabled}
            onValueChange={(v) => {
              void Haptics.selectionAsync();
              void setVoiceRepliesEnabled(v);
            }}
            trackColor={{ false: '#D1C4CD', true: '#4C324B' }}
            thumbColor="#FFFFFF"
          />
        </View>

        {/* Sign Out */}
        <Pressable
          onPress={handleLogout}
          className="rounded-2xl bg-red-50 border border-crimson/30 py-3.5 flex-row items-center justify-center gap-2 active:opacity-80"
        >
          <LogOut size={16} color="#EF4444" />
          <Text className="text-sm font-bold text-crimson">Sign Out of Cove</Text>
        </Pressable>
      </ScrollView>
    </SafeAreaView>
  );
}
