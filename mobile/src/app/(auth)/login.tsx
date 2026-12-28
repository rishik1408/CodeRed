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
import { router, useLocalSearchParams, type Href } from 'expo-router';
import {
  Calendar,
  Lock,
  Mail,
  Phone,
  ShieldCheck,
  Stethoscope,
  User,
} from 'lucide-react-native';
import { SafeAreaView } from 'react-native-safe-area-context';

import { coveApi } from '@/api/client';
import { CoveLogo } from '@/components/CoveLogo';
import { HexGridBackdrop } from '@/components/HexGridBackdrop';
import { WakingUpBanner } from '@/components/WakingUpBanner';
import { useAuthStore } from '@/store/useAuthStore';
import type { AuthUser } from '@/types/api';

export default function LoginScreen() {
  const { mode: initialPortalParam } = useLocalSearchParams<{ mode?: string }>();
  const setSession = useAuthStore((s) => s.setSession);

  const [portalRole, setPortalRole] = useState<'patient' | 'supervisor'>(
    initialPortalParam === 'supervisor' ? 'supervisor' : 'patient'
  );
  const [mode, setMode] = useState<'login' | 'register'>('login');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [fullName, setFullName] = useState('');
  const [phone, setPhone] = useState('');
  const [dob, setDob] = useState('');
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const switchRole = (role: 'patient' | 'supervisor') => {
    void Haptics.selectionAsync();
    setPortalRole(role);
    setError(null);
    if (role === 'supervisor') {
      setMode('login');
    }
  };

  const routeForUser = (user: AuthUser) => {
    if (user.role === 'patient') {
      router.replace('/(patient)');
    } else {
      router.replace('/(supervisor)');
    }
  };

  const handleSubmit = async () => {
    setError(null);
    if (!email.trim() || !password) {
      setError('Please enter your email and password.');
      return;
    }
    if (portalRole === 'patient' && mode === 'register') {
      if (!fullName.trim() || !phone.trim() || !dob.trim()) {
        setError('Please enter your full name, 10-digit phone number, and date of birth.');
        return;
      }
    }

    setLoading(true);
    try {
      await Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light);
      const res =
        portalRole === 'patient' && mode === 'register'
          ? await coveApi.register({
              full_name: fullName.trim(),
              phone: phone.trim(),
              dob: dob.trim(),
              email: email.trim(),
              password,
              preferred_language: 'en',
            })
          : await coveApi.login(email.trim(), password);

      // Enforce portal role separation
      if (portalRole === 'supervisor' && res.user.role === 'patient') {
        setError('This account is a Patient account. Please switch to Patient Portal.');
        setLoading(false);
        return;
      }
      if (portalRole === 'patient' && res.user.role !== 'patient') {
        setError('This account is a Staff/Supervisor account. Please switch to Supervisor Sign In.');
        setLoading(false);
        return;
      }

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

  return (
    <View className="flex-1 bg-ivory">
      <HexGridBackdrop variant="light" />
      <SafeAreaView className="flex-1">
        <KeyboardAvoidingView
          behavior={Platform.OS === 'ios' ? 'padding' : 'height'}
          className="flex-1"
        >
          {/* Announcement Strip matching website */}
          <Pressable
            onPress={() => router.replace('/landing' as Href)}
            className="border-b border-mauve/25 bg-ivory-dark/80 px-4 py-2 flex-row items-center justify-center gap-2"
          >
            <Text className="text-[11px] text-plum font-medium">
              <Text className="font-bold text-noir">Introducing Cove</Text> — Answers every hospital call, day and night.
            </Text>
          </Pressable>

          <ScrollView
            className="flex-1"
            contentContainerClassName="flex-grow justify-center px-5 py-6"
            keyboardShouldPersistTaps="handled"
          >
            {/* Official Cove Brand Header */}
            <View className="items-center mb-6">
              <CoveLogo theme="light" size="lg" showTagline showEthos />
              <Text className="mt-3 text-xs text-mauve text-center leading-5 px-4">
                ArogyaCare Multispecialty Hospital · Voice-First AI Receptionist
              </Text>
            </View>

            <WakingUpBanner />

            {/* Role Selector (Patient vs Supervisor) */}
            <View className="flex-row bg-ivory-dark p-1.5 rounded-2xl border border-mauve/25 mb-4">
              <Pressable
                onPress={() => switchRole('patient')}
                className={`flex-1 py-2.5 rounded-xl flex-row items-center justify-center gap-2 ${
                  portalRole === 'patient' ? 'bg-plum' : 'bg-transparent'
                }`}
              >
                <User size={14} color={portalRole === 'patient' ? '#FAF4EC' : '#4C324B'} />
                <Text
                  className={`text-xs font-bold ${
                    portalRole === 'patient' ? 'text-ivory' : 'text-plum'
                  }`}
                >
                  Patient Portal
                </Text>
              </Pressable>

              <Pressable
                onPress={() => switchRole('supervisor')}
                className={`flex-1 py-2.5 rounded-xl flex-row items-center justify-center gap-2 ${
                  portalRole === 'supervisor' ? 'bg-plum' : 'bg-transparent'
                }`}
              >
                <Stethoscope
                  size={14}
                  color={portalRole === 'supervisor' ? '#FAF4EC' : '#4C324B'}
                />
                <Text
                  className={`text-xs font-bold ${
                    portalRole === 'supervisor' ? 'text-ivory' : 'text-plum'
                  }`}
                >
                  Supervisor / Staff
                </Text>
              </Pressable>
            </View>

            {/* Crisp White Editorial Auth Card */}
            <View className="rounded-3xl bg-white border border-mauve/25 p-5 shadow-sm">
              {portalRole === 'patient' ? (
                /* Patient has BOTH Sign In and Sign Up */
                <View className="flex-row bg-ivory p-1 rounded-2xl border border-mauve/20 mb-5">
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
                        mode === 'login' ? 'text-ivory' : 'text-mauve'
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
                        mode === 'register' ? 'text-ivory' : 'text-mauve'
                      }`}
                    >
                      Sign Up
                    </Text>
                  </Pressable>
                </View>
              ) : (
                /* Supervisor has ONLY Sign In */
                <View className="mb-4 pb-3 border-b border-mauve/15">
                  <Text className="text-base font-bold text-noir">
                    Supervisor &amp; Staff Sign In
                  </Text>
                  <Text className="text-xs text-mauve mt-0.5">
                    Authorized hospital operations &amp; triage personnel only.
                  </Text>
                </View>
              )}

              {portalRole === 'patient' && mode === 'register' && (
                <View className="gap-3 mb-3">
                  <View className="flex-row items-center bg-ivory border border-mauve/30 rounded-xl px-3.5 py-3 gap-2.5">
                    <User size={16} color="#4C324B" />
                    <TextInput
                      value={fullName}
                      onChangeText={setFullName}
                      placeholder="Full Name"
                      placeholderTextColor="#8A6C86"
                      className="flex-1 text-sm text-noir"
                    />
                  </View>
                  <View className="flex-row gap-2.5">
                    <View className="flex-1 flex-row items-center bg-ivory border border-mauve/30 rounded-xl px-3 py-3 gap-2">
                      <Phone size={15} color="#4C324B" />
                      <TextInput
                        value={phone}
                        onChangeText={setPhone}
                        placeholder="10-digit Phone"
                        placeholderTextColor="#8A6C86"
                        keyboardType="phone-pad"
                        className="flex-1 text-sm text-noir"
                      />
                    </View>
                    <View className="flex-1 flex-row items-center bg-ivory border border-mauve/30 rounded-xl px-3 py-3 gap-2">
                      <Calendar size={15} color="#4C324B" />
                      <TextInput
                        value={dob}
                        onChangeText={setDob}
                        placeholder="DOB DD/MM/YYYY"
                        placeholderTextColor="#8A6C86"
                        className="flex-1 text-sm text-noir"
                      />
                    </View>
                  </View>
                </View>
              )}

              <View className="gap-3">
                <View className="flex-row items-center bg-ivory border border-mauve/30 rounded-xl px-3.5 py-3 gap-2.5">
                  <Mail size={16} color="#4C324B" />
                  <TextInput
                    value={email}
                    onChangeText={setEmail}
                    placeholder={
                      portalRole === 'patient'
                        ? 'Patient email address'
                        : 'Staff email (@covehospital.in)'
                    }
                    placeholderTextColor="#8A6C86"
                    autoCapitalize="none"
                    keyboardType="email-address"
                    className="flex-1 text-sm text-noir"
                  />
                </View>

                <View className="flex-row items-center bg-ivory border border-mauve/30 rounded-xl px-3.5 py-3 gap-2.5">
                  <Lock size={16} color="#4C324B" />
                  <TextInput
                    value={password}
                    onChangeText={setPassword}
                    placeholder="Password"
                    placeholderTextColor="#8A6C86"
                    secureTextEntry
                    className="flex-1 text-sm text-noir"
                  />
                </View>
              </View>

              {error && (
                <View className="mt-3 rounded-xl bg-crimson/10 border border-crimson/35 px-3.5 py-2.5">
                  <Text className="text-xs font-medium text-crimson">{error}</Text>
                </View>
              )}

              <Pressable
                onPress={handleSubmit}
                disabled={loading}
                className="mt-5 bg-plum-cta active:opacity-90 rounded-2xl py-3.5 items-center justify-center flex-row gap-2 shadow-sm"
              >
                {loading ? (
                  <ActivityIndicator size="small" color="#FAF4EC" />
                ) : (
                  <ShieldCheck size={17} color="#FAF4EC" />
                )}
                <Text className="text-sm font-bold text-ivory">
                  {loading
                    ? 'Please wait…'
                    : portalRole === 'supervisor'
                    ? 'Sign In to Ops Console'
                    : mode === 'register'
                    ? 'Sign Up & Enter Voice Portal'
                    : 'Sign In to Voice Portal'}
                </Text>
              </Pressable>
            </View>

            <Pressable
              onPress={() => router.replace('/landing' as Href)}
              className="mt-5 items-center py-2"
            >
              <Text className="text-xs font-semibold text-plum">
                ← Back to Cove Overview
              </Text>
            </Pressable>
          </ScrollView>
        </KeyboardAvoidingView>
      </SafeAreaView>
    </View>
  );
}
