import React, { useState } from 'react';
import { KeyboardAvoidingView, Platform, Pressable, ScrollView, View } from 'react-native';
import * as Haptics from 'expo-haptics';
import { Redirect, router, useLocalSearchParams } from 'expo-router';
import { StatusBar } from 'expo-status-bar';
import { useQuery } from '@tanstack/react-query';
import { ArrowLeft, ArrowRight } from 'lucide-react-native';
import { SafeAreaView } from 'react-native-safe-area-context';

import { coveApi } from '@/api/client';
import { CoveLogo } from '@/components/CoveLogo';
import { HexGridBackdrop } from '@/components/HexGridBackdrop';
import { WakingUpBanner } from '@/components/WakingUpBanner';
import { DEMO_PASSWORD } from '@/constants/theme';
import { errorText } from '@/lib';
import { ROLE_TITLE } from '@/staff/StaffHeader';
import { useAuthStore } from '@/store/useAuthStore';
import type { AuthResponse } from '@/types/api';
import { Badge, Button, CONTENT, Card, Field, IconButton, Kicker, Notice, Segmented, Text } from '@/ui/kit';

type Portal = 'patient' | 'staff';

export default function LoginScreen() {
  const params = useLocalSearchParams<{ mode?: string }>();
  const signedIn = useAuthStore((s) => s.user != null);
  const setSession = useAuthStore((s) => s.setSession);
  const [portal, setPortal] = useState<Portal>(params.mode === 'supervisor' ? 'staff' : 'patient');
  const [tab, setTab] = useState<'login' | 'register'>('login');
  const [form, setForm] = useState({ name: '', phone: '', dob: '', email: '', password: '' });
  const [busy, setBusy] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  const demo = useQuery({ queryKey: ['demo-accounts'], queryFn: coveApi.demoAccounts, staleTime: Infinity });
  const accounts = (demo.data?.accounts ?? []).filter((a) =>
    portal === 'patient'
      ? a.role === 'patient'
      : a.role !== 'patient' && (a.role !== 'staff' || a.email.toLowerCase().endsWith('@covesupervisor.in'))
  );
  const registering = portal === 'patient' && tab === 'register';
  const set = (key: keyof typeof form) => (value: string) => setForm((f) => ({ ...f, [key]: value }));

  if (signedIn) return <Redirect href="/" />;

  const signIn = async (id: string, call: () => Promise<AuthResponse>) => {
    setError(null);
    setBusy(id);
    try {
      const res = await call();
      const patient = res.user.role === 'patient';
      if (patient !== (portal === 'patient')) {
        throw new Error(
          patient
            ? 'This is a patient account. Switch to Patient above to sign in.'
            : 'This is a staff account. Switch to Staff above to sign in.'
        );
      }
      await setSession(res.token, res.user);
      void Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success).catch(() => undefined);
    } catch (err) {
      void Haptics.notificationAsync(Haptics.NotificationFeedbackType.Error).catch(() => undefined);
      setError(errorText(err));
      setBusy(null);
    }
  };

  const submit = () => {
    const email = form.email.trim();
    if (!email || !form.password) return setError('Enter your email and password.');
    if (!registering) return void signIn('form', () => coveApi.login(email, form.password));
    const phone = form.phone.replace(/\D/g, '').replace(/^91(?=\d{10}$)/, '');
    if (!form.name.trim()) return setError('Enter your full name.');
    if (phone.length !== 10) return setError('Enter your 10-digit phone number.');
    if (!form.dob.trim()) return setError('Enter your date of birth.');
    if (form.password.length < 6) return setError('Choose a password of at least 6 characters.');
    void signIn('form', () =>
      coveApi.register({
        full_name: form.name.trim(),
        phone,
        dob: form.dob.trim(),
        email,
        password: form.password,
        preferred_language: 'en',
      })
    );
  };

  return (
    <View className="flex-1 bg-ivory">
      <StatusBar style="dark" />
      <HexGridBackdrop />
      <SafeAreaView className="flex-1">
        <KeyboardAvoidingView behavior={Platform.OS === 'web' ? undefined : 'padding'} className="flex-1">
          <ScrollView
            className="flex-1"
            contentContainerClassName={`${CONTENT} max-w-[520px] grow gap-5 px-5 pb-10 pt-3`}
            keyboardShouldPersistTaps="handled"
          >
            <View className="flex-row items-center justify-between">
              <IconButton
                icon={ArrowLeft}
                label="Back"
                onPress={() => (router.canGoBack() ? router.back() : router.replace('/landing'))}
              />
              <CoveLogo theme="light" size="sm" />
              <View className="w-11" />
            </View>

            <View>
              <Kicker>Cove Access</Kicker>
              <Text accessibilityRole="header" className="mt-1 font-display-bold text-[27px] leading-9">
                {portal === 'patient' ? 'Patient Voice Portal' : 'Operations & Triage Console'}
              </Text>
            </View>
            <WakingUpBanner />

            <Segmented
              label="Portal"
              value={portal}
              onChange={(next) => {
                setPortal(next);
                setTab('login');
                setError(null);
              }}
              options={[
                { id: 'patient', label: 'Patient' },
                { id: 'staff', label: 'Staff & Supervisor' },
              ]}
            />

            <Card className="gap-4">
              {portal === 'patient' ? (
                <Segmented
                  label="Sign in or register"
                  value={tab}
                  onChange={(next) => {
                    setTab(next);
                    setError(null);
                  }}
                  options={[
                    { id: 'login', label: 'Sign In' },
                    { id: 'register', label: 'New Patient' },
                  ]}
                />
              ) : null}
              {registering ? (
                <>
                  <Field
                    label="Full name"
                    value={form.name}
                    onChangeText={set('name')}
                    placeholder="e.g. Meera Krishnan"
                    autoComplete="name"
                    autoCapitalize="words"
                  />
                  <Field
                    label="Phone"
                    value={form.phone}
                    onChangeText={set('phone')}
                    placeholder="98XXXXXXXX"
                    keyboardType="phone-pad"
                    autoComplete="tel"
                  />
                  <Field
                    label="Date of birth"
                    value={form.dob}
                    onChangeText={set('dob')}
                    placeholder="DD/MM/YYYY"
                    keyboardType="numbers-and-punctuation"
                  />
                </>
              ) : null}
              <Field
                label="Email"
                value={form.email}
                onChangeText={set('email')}
                placeholder="name@example.com"
                keyboardType="email-address"
                autoComplete="email"
                autoCapitalize="none"
                autoCorrect={false}
              />
              <Field
                label="Password"
                value={form.password}
                onChangeText={set('password')}
                secureTextEntry
                autoComplete={registering ? 'new-password' : 'current-password'}
                autoCapitalize="none"
                returnKeyType="go"
                onSubmitEditing={submit}
              />
              {error ? <Notice tone="error" text={error} /> : null}
              <Button
                label={registering ? 'Create Patient Account' : 'Continue to Cove'}
                busy={busy === 'form'}
                disabled={busy != null}
                onPress={submit}
              />
            </Card>

            {!registering && accounts.length ? (
              <View className="gap-2">
                <Kicker>One-tap demo access</Kicker>
                {accounts.map((a) => (
                  <Pressable
                    key={a.email}
                    accessibilityRole="button"
                    accessibilityLabel={`Sign in as ${a.full_name}`}
                    disabled={busy != null}
                    onPress={() => void signIn(a.email, () => coveApi.login(a.email, DEMO_PASSWORD))}
                    className="min-h-[60px] flex-row items-center gap-3 rounded-xl border border-mauve/20 bg-white px-4 py-2.5 active:opacity-70"
                  >
                    <View className="flex-1">
                      <Text className="font-semibold text-[14px]">{a.full_name}</Text>
                      <Text numberOfLines={1} className="font-mono text-[11px] text-mauve-text">
                        {busy === a.email ? 'Signing in…' : a.email}
                      </Text>
                    </View>
                    <Badge
                      label={ROLE_TITLE[a.role] ?? 'Patient'}
                      tone={a.role === 'nurse' ? 'urgent' : a.role === 'patient' ? 'success' : 'neutral'}
                      className="self-center"
                    />
                    <ArrowRight size={16} color="#4C324B" />
                  </Pressable>
                ))}
              </View>
            ) : null}
          </ScrollView>
        </KeyboardAvoidingView>
      </SafeAreaView>
    </View>
  );
}
