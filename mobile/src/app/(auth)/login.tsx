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
import { router, useLocalSearchParams } from 'expo-router';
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
    <View className="flex-1 bg-noir">
      <HexGridBackdrop variant="dark" />
      <SafeAreaView className="flex-1">
        <KeyboardAvoidingView
          behavior={Platform.OS === 'ios' ? 'padding' : undefined}
          className="flex-1"
        >
          <ScrollView
            className="flex-1"
            contentContainerClassName="flex-grow justify-center px-5 py-6"
            keyboardShouldPersistTaps="handled"
          >
            {/* Official Cove Brand Header */}
            <View className="items-center mb-6">
              <CoveLogo theme="dark" size="lg" showTagline showEthos />
              <Text className="mt-3 text-xs text-sand/75 text-center leading-5 px-4">
                ArogyaCare Multispecialty Hospital · Voice-First AI Receptionist
              </Text>
            </View>

            <WakingUpBanner dark />

            {/* Role Selector (Patient vs Supervisor) */}
            <View className="flex-row bg-noir-elevated/95 p-1.5 rounded-2xl border border-sand/15 mb-4">
              <Pressable
                onPress={() => switchRole('patient')}
                className={`flex-1 py-2.5 rounded-xl flex-row items-center justify-center gap-2 ${
                  portalRole === 'patient' ? 'bg-plum' : 'bg-transparent'
                }`}
              >
                <User size={14} color={portalRole === 'patient' ? '#FFFFFF' : '#E8D5C4'} />
                <Text
                  className={`text-xs font-bold ${
                    portalRole === 'patient' ? 'text-white' : 'text-sand/75'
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
                  color={portalRole === 'supervisor' ? '#FFFFFF' : '#E8D5C4'}
                />
                <Text
                  className={`text-xs font-bold ${
                    portalRole === 'supervisor' ? 'text-white' : 'text-sand/75'
                  }`}
                >
                  Supervisor / Staff
                </Text>
              </Pressable>
            </View>

            {/* Auth Card */}
            <View className="rounded-3xl bg-noir-elevated/95 border border-sand/15 p-5 shadow-xl">
              {portalRole === 'patient' ? (
                /* Patient has BOTH Sign In and Sign Up */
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
                      Sign Up
                    </Text>
                  </Pressable>
                </View>
              ) : (
                /* Supervisor has ONLY Sign In */
                <View className="mb-4 pb-3 border-b border-sand/10">
                  <Text className="text-base font-bold text-alabaster">
                    Supervisor &amp; Staff Sign In
                  </Text>
                  <Text className="text-xs text-sand/65 mt-0.5">
                    Authorized hospital operations &amp; triage personnel only.
                  </Text>
                </View>
              )}

              {portalRole === 'patient' && mode === 'register' && (
                <View className="gap-3 mb-3">
                  <View className="flex-row items-center bg-noir border border-sand/20 rounded-xl px-3.5 py-3 gap-2.5">
                    <User size={16} color="#E8D5C4" />
                    <TextInput
                      value={fullName}
                      onChangeText={setFullName}
                      placeholder="Full Name"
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
                    placeholder={
                      portalRole === 'patient'
                        ? 'Patient email address'
                        : 'Staff email (@covehospital.in)'
                    }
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
                className="mt-5 bg-plum active:opacity-90 rounded-2xl py-3.5 items-center justify-center flex-row gap-2 shadow-md"
              >
                {loading ? (
                  <ActivityIndicator size="small" color="#FFFFFF" />
                ) : (
                  <ShieldCheck size={17} color="#FFFFFF" />
                )}
                <Text className="text-sm font-bold text-white">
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
          </ScrollView>
        </KeyboardAvoidingView>
      </SafeAreaView>
    </View>
  );
}
