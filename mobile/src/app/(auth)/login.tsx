import React, { useState } from 'react';
import {
  ActivityIndicator,
  KeyboardAvoidingView,
  Platform,
  Pressable,
  ScrollView,
  Text,
  TextInput,
  View,
} from 'react-native';
import * as Haptics from 'expo-haptics';
import { router } from 'expo-router';
import {
  ChevronDown,
  ChevronUp,
  Lock,
  Mail,
  Phone,
  ShieldCheck,
  Sparkles,
  Stethoscope,
  User,
  Calendar,
} from 'lucide-react-native';
import { SafeAreaView } from 'react-native-safe-area-context';

import { coveApi } from '@/api/client';
import { HexGridBackdrop } from '@/components/HexGridBackdrop';
import { WakingUpBanner } from '@/components/WakingUpBanner';
import { useAuthStore } from '@/store/useAuthStore';
import type { AuthUser } from '@/types/api';

interface DemoAccountPreset {
  email: string;
  name: string;
  badge: string;
  roleLabel: string;
  group: 'patient' | 'staff';
}

const DEMO_PRESETS: DemoAccountPreset[] = [
  {
    email: 'rohan@patient.cove.in',
    name: 'Rohan Verma',
    badge: 'PAT-1001',
    roleLabel: 'Cardiology · EN/HI',
    group: 'patient',
  },
  {
    email: 'lakshmi@patient.cove.in',
    name: 'Lakshmi Narayanan',
    badge: 'PAT-1002',
    roleLabel: 'Orthopedics · EN',
    group: 'patient',
  },
  {
    email: 'reception@covehospital.in',
    name: 'Ananya Sharma',
    badge: 'STAFF',
    roleLabel: 'Front Desk Operations',
    group: 'staff',
  },
  {
    email: 'triage@covehospital.in',
    name: 'Nurse Priya Nair',
    badge: 'NURSE',
    roleLabel: 'Clinical Triage & Handoff',
    group: 'staff',
  },
  {
    email: 'admin@covehospital.in',
    name: 'Dr. Vikram Mehta',
    badge: 'ADMIN',
    roleLabel: 'Hospital Ops Command',
    group: 'staff',
  },
];

export default function LoginScreen() {
  const setSession = useAuthStore((s) => s.setSession);

  const [mode, setMode] = useState<'login' | 'register'>('login');
  const [email, setEmail] = useState('rohan@patient.cove.in');
  const [password, setPassword] = useState('cove-demo-2026');
  const [fullName, setFullName] = useState('');
  const [phone, setPhone] = useState('');
  const [dob, setDob] = useState('');
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [demoOpen, setDemoOpen] = useState(true);

  const routeForUser = (user: AuthUser) => {
    if (user.role === 'patient') {
      router.replace('/(patient)');
    } else {
      router.replace('/(supervisor)');
    }
  };

  const handleSubmit = async () => {
    setError(null);
    setLoading(true);
    try {
      await Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light);
      const res =
        mode === 'login'
          ? await coveApi.login(email.trim(), password)
          : await coveApi.register({
              full_name: fullName.trim(),
              phone: phone.trim(),
              dob: dob.trim(),
              email: email.trim(),
              password,
              preferred_language: 'en',
            });
      await setSession(res.token, res.user);
      await Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success);
      routeForUser(res.user);
    } catch (err) {
      await Haptics.notificationAsync(Haptics.NotificationFeedbackType.Error);
      setError(err instanceof Error ? err.message : 'Authentication failed');
    } finally {
      setLoading(false);
    }
  };

  const handleDemoLogin = async (preset: DemoAccountPreset) => {
    setError(null);
    setEmail(preset.email);
    setPassword('cove-demo-2026');
    setMode('login');
    setLoading(true);
    try {
      await Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Medium);
      const res = await coveApi.login(preset.email, 'cove-demo-2026');
      await setSession(res.token, res.user);
      await Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success);
      routeForUser(res.user);
    } catch (err) {
      await Haptics.notificationAsync(Haptics.NotificationFeedbackType.Error);
      setError(err instanceof Error ? err.message : 'Demo sign-in failed');
    } finally {
      setLoading(false);
    }
  };

  return (
    <View className="flex-1 bg-noir">
      <HexGridBackdrop variant="dark" />
      <SafeAreaView className="flex-1">
        <KeyboardAvoidingView
          behavior={Platform.OS === 'ios' ? 'padding' : undefined}
          className="flex-1"
        >
          <ScrollView
            className="flex-1"
            contentContainerClassName="px-5 pt-4 pb-10"
            keyboardShouldPersistTaps="handled"
          >
            {/* Brand Header */}
            <View className="items-center mt-2 mb-5">
              <View className="flex-row items-center gap-2 px-3.5 py-1.5 rounded-full bg-noir-card border border-sand/20 mb-3">
                <Sparkles size={13} color="#E8D5C4" />
                <Text className="text-[11px] font-semibold tracking-widest uppercase text-sand">
                  ArogyaCare Multispecialty
                </Text>
              </View>
              <Text className="text-3xl font-bold text-alabaster tracking-tight">
                Cove Concierge
              </Text>
              <Text className="mt-1.5 text-sm text-sand/75 text-center leading-5 px-4">
                Voice-first hospital care with Asha (EN · HI · Hinglish) &amp; Live Ops Command
              </Text>
            </View>

            <WakingUpBanner dark />

            {/* Glassmorphic Auth Card */}
            <View className="rounded-3xl bg-noir-elevated/95 border border-sand/15 p-5 shadow-xl">
              {/* Segmented Sign In / Register Switch */}
              <View className="flex-row bg-noir p-1 rounded-2xl border border-sand/10 mb-5">
                <Pressable
                  onPress={() => {
                    setMode('login');
                    setError(null);
                  }}
                  className={`flex-1 py-2.5 rounded-xl items-center ${
                    mode === 'login' ? 'bg-plum' : 'bg-transparent'
                  }`}
                >
                  <Text
                    className={`text-xs font-bold ${
                      mode === 'login' ? 'text-white' : 'text-sand/70'
                    }`}
                  >
                    Sign In
                  </Text>
                </Pressable>
                <Pressable
                  onPress={() => {
                    setMode('register');
                    setError(null);
                  }}
                  className={`flex-1 py-2.5 rounded-xl items-center ${
                    mode === 'register' ? 'bg-plum' : 'bg-transparent'
                  }`}
                >
                  <Text
                    className={`text-xs font-bold ${
                      mode === 'register' ? 'text-white' : 'text-sand/70'
                    }`}
                  >
                    New Patient Register
                  </Text>
                </Pressable>
              </View>

              {mode === 'register' && (
                <View className="gap-3 mb-3">
                  <View className="flex-row items-center bg-noir border border-sand/20 rounded-xl px-3.5 py-3 gap-2.5">
                    <User size={16} color="#E8D5C4" />
                    <TextInput
                      value={fullName}
                      onChangeText={setFullName}
                      placeholder="Full Name (e.g. Aarav Sharma)"
                      placeholderTextColor="#8A7385"
                      className="flex-1 text-sm text-alabaster"
                    />
                  </View>
                  <View className="flex-row gap-2.5">
                    <View className="flex-1 flex-row items-center bg-noir border border-sand/20 rounded-xl px-3 py-3 gap-2">
                      <Phone size={15} color="#E8D5C4" />
                      <TextInput
                        value={phone}
                        onChangeText={setPhone}
                        placeholder="10-digit Phone"
                        placeholderTextColor="#8A7385"
                        keyboardType="phone-pad"
                        className="flex-1 text-sm text-alabaster"
                      />
                    </View>
                    <View className="flex-1 flex-row items-center bg-noir border border-sand/20 rounded-xl px-3 py-3 gap-2">
                      <Calendar size={15} color="#E8D5C4" />
                      <TextInput
                        value={dob}
                        onChangeText={setDob}
                        placeholder="DOB DD/MM/YYYY"
                        placeholderTextColor="#8A7385"
                        className="flex-1 text-sm text-alabaster"
                      />
                    </View>
                  </View>
                </View>
              )}

              <View className="gap-3">
                <View className="flex-row items-center bg-noir border border-sand/20 rounded-xl px-3.5 py-3 gap-2.5">
                  <Mail size={16} color="#E8D5C4" />
                  <TextInput
                    value={email}
                    onChangeText={setEmail}
                    placeholder="Email address"
                    placeholderTextColor="#8A7385"
                    autoCapitalize="none"
                    keyboardType="email-address"
                    className="flex-1 text-sm text-alabaster"
                  />
                </View>

                <View className="flex-row items-center bg-noir border border-sand/20 rounded-xl px-3.5 py-3 gap-2.5">
                  <Lock size={16} color="#E8D5C4" />
                  <TextInput
                    value={password}
                    onChangeText={setPassword}
                    placeholder="Password"
                    placeholderTextColor="#8A7385"
                    secureTextEntry
                    className="flex-1 text-sm text-alabaster"
                  />
                </View>
              </View>

              {error && (
                <View className="mt-3 rounded-xl bg-crimson/15 border border-crimson/40 px-3.5 py-2.5">
                  <Text className="text-xs font-medium text-red-300">{error}</Text>
                </View>
              )}

              <Pressable
                onPress={handleSubmit}
                disabled={loading}
                className="mt-4 bg-plum active:opacity-90 rounded-2xl py-3.5 items-center justify-center flex-row gap-2 shadow-md"
              >
                {loading ? (
                  <ActivityIndicator size="small" color="#FFFFFF" />
                ) : (
                  <ShieldCheck size={17} color="#FFFFFF" />
                )}
                <Text className="text-sm font-bold text-white">
                  {loading
                    ? 'Signing in…'
                    : mode === 'login'
                    ? 'Enter Cove Platform'
                    : 'Create Patient Account'}
                </Text>
              </Pressable>
            </View>

            {/* Collapsible Demo Accounts Drawer */}
            <View className="mt-4 rounded-3xl bg-noir-elevated/90 border border-sand/15 overflow-hidden">
              <Pressable
                onPress={() => setDemoOpen((prev) => !prev)}
                className="px-5 py-3.5 flex-row items-center justify-between"
              >
                <View className="flex-row items-center gap-2">
                  <Stethoscope size={15} color="#E8D5C4" />
                  <Text className="text-xs font-bold uppercase tracking-wider text-sand">
                    Quick Demo Accounts (1-Tap)
                  </Text>
                </View>
                {demoOpen ? (
                  <ChevronUp size={16} color="#E8D5C4" />
                ) : (
                  <ChevronDown size={16} color="#E8D5C4" />
                )}
              </Pressable>

              {demoOpen && (
                <View className="px-4 pb-4 gap-2">
                  <Text className="text-[11px] font-semibold text-mauve uppercase tracking-wider px-1 mt-1">
                    Patient Voice Portal
                  </Text>
                  {DEMO_PRESETS.filter((d) => d.group === 'patient').map((preset) => (
                    <Pressable
                      key={preset.email}
                      disabled={loading}
                      onPress={() => handleDemoLogin(preset)}
                      className="flex-row items-center justify-between bg-noir/80 border border-sand/15 rounded-2xl px-3.5 py-3 active:border-plum-light"
                    >
                      <View className="flex-1">
                        <Text className="text-sm font-semibold text-alabaster">
                          {preset.name}
                        </Text>
                        <Text className="text-xs text-sand/65">
                          {preset.email} · {preset.roleLabel}
                        </Text>
                      </View>
                      <View className="bg-plum/40 border border-plum-light/40 px-2.5 py-1 rounded-full">
                        <Text className="text-[11px] font-bold text-sand">
                          {preset.badge}
                        </Text>
                      </View>
                    </Pressable>
                  ))}

                  <Text className="text-[11px] font-semibold text-mauve uppercase tracking-wider px-1 mt-2">
                    Supervisor Operations Console
                  </Text>
                  {DEMO_PRESETS.filter((d) => d.group === 'staff').map((preset) => (
                    <Pressable
                      key={preset.email}
                      disabled={loading}
                      onPress={() => handleDemoLogin(preset)}
                      className="flex-row items-center justify-between bg-noir/80 border border-sand/15 rounded-2xl px-3.5 py-3 active:border-plum-light"
                    >
                      <View className="flex-1">
                        <Text className="text-sm font-semibold text-alabaster">
                          {preset.name}
                        </Text>
                        <Text className="text-xs text-sand/65">
                          {preset.email} · {preset.roleLabel}
                        </Text>
                      </View>
                      <View className="bg-sand/15 border border-sand/25 px-2.5 py-1 rounded-full">
                        <Text className="text-[11px] font-bold text-sand">
                          {preset.badge}
                        </Text>
                      </View>
                    </Pressable>
                  ))}
                </View>
              )}
            </View>
          </ScrollView>
        </KeyboardAvoidingView>
      </SafeAreaView>
    </View>
  );
}
