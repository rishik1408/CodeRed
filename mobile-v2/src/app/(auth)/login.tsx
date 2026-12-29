import React, { useEffect, useState } from 'react';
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
import { SafeAreaView } from 'react-native-safe-area-context';
import { useRouter } from 'expo-router';
import { Database, Server, Sparkles, UserCheck, Wifi, WifiOff } from 'lucide-react-native';
import { CoveLogo } from '../../components/CoveLogo';
import { DEFAULT_BACKEND_URL, fetchDemoAccounts } from '../../api/client';
import type { AuthUser } from '../../api/types';
import { useAuthStore } from '../../store/useAuthStore';

const DEMO_PASSWORDS: Record<string, string> = {
  patient: 'patient123',
  staff: 'staff123',
  nurse: 'nurse123',
  admin: 'admin123',
};

export default function LoginScreen() {
  const router = useRouter();
  const { login, backendUrl, updateBackendUrl, health, healthError } = useAuthStore();

  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [demoAccounts, setDemoAccounts] = useState<AuthUser[]>([]);
  const [showServerConfig, setShowServerConfig] = useState(false);
  const [serverInput, setServerInput] = useState(backendUrl);

  useEffect(() => {
    setServerInput(backendUrl);
    fetchDemoAccounts()
      .then((res) => setDemoAccounts(res.accounts || []))
      .catch(() => setDemoAccounts([]));
  }, [backendUrl]);

  const handleLogin = async () => {
    if (!email.trim() || !password) {
      setError('Please enter your email and password.');
      return;
    }
    setError(null);
    setSubmitting(true);
    try {
      await login(email.trim(), password);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Sign-in failed');
    } finally {
      setSubmitting(false);
    }
  };

  const handleDemoLogin = async (acc: AuthUser) => {
    setError(null);
    setSubmitting(true);
    const pwd =
      acc.email.includes('rohan')
        ? 'patient123'
        : DEMO_PASSWORDS[acc.role] || 'staff123';
    try {
      await login(acc.email, pwd);
    } catch {
      setEmail(acc.email);
      setPassword(pwd);
      setError(`Could not auto-login ${acc.email}. Verify password or backend.`);
    } finally {
      setSubmitting(false);
    }
  };

  const handleSaveServer = async () => {
    await updateBackendUrl(serverInput);
    setShowServerConfig(false);
  };

  return (
    <SafeAreaView className="flex-1 bg-cove-ivory">
      <KeyboardAvoidingView
        behavior={Platform.OS === 'ios' ? 'padding' : undefined}
        className="flex-1"
      >
        <ScrollView
          contentContainerStyle={{ padding: 20, paddingBottom: 40 }}
          keyboardShouldPersistTaps="handled"
        >
          {/* Header */}
          <View className="flex-row items-center justify-between mb-6 mt-2">
            <CoveLogo theme="light" size="lg" showTagline showEthos />
            <Pressable
              onPress={() => setShowServerConfig((v) => !v)}
              className={`px-3 py-1.5 rounded-full border flex-row items-center gap-1.5 ${
                health
                  ? 'bg-emerald-50 border-emerald-200'
                  : 'bg-red-50 border-red-200'
              }`}
            >
              {health ? (
                <Wifi size={13} color="#10B981" />
              ) : (
                <WifiOff size={13} color="#E5484D" />
              )}
              <Text
                className={`text-[11px] font-semibold ${
                  health ? 'text-emerald-800' : 'text-red-700'
                }`}
              >
                {health ? health.database.toUpperCase() : 'Offline'}
              </Text>
            </Pressable>
          </View>

          {/* Backend / DB Status Card (Collapsible) */}
          {showServerConfig && (
            <View className="mb-5 p-4 rounded-2xl bg-cove-warm border border-cove-sand">
              <View className="flex-row items-center gap-2 mb-2">
                <Server size={15} color="#5C4752" />
                <Text className="text-xs font-bold text-cove-noir uppercase tracking-wider">
                  Backend &amp; Database Connection
                </Text>
              </View>
              <TextInput
                value={serverInput}
                onChangeText={setServerInput}
                autoCapitalize="none"
                autoCorrect={false}
                placeholder="https://cove-i3ds.onrender.com"
                className="bg-cove-ivory border border-cove-sand rounded-xl px-3 py-2.5 text-xs text-cove-noir mb-2.5"
              />
              <View className="flex-row gap-2 mb-2">
                <Pressable
                  onPress={() => setServerInput(DEFAULT_BACKEND_URL)}
                  className="px-2.5 py-1.5 rounded-lg bg-cove-sand"
                >
                  <Text className="text-[11px] font-medium text-cove-plum">Cloud Render</Text>
                </Pressable>
                <Pressable
                  onPress={() => setServerInput('http://localhost:8000')}
                  className="px-2.5 py-1.5 rounded-lg bg-cove-sand"
                >
                  <Text className="text-[11px] font-medium text-cove-plum">Localhost :8000</Text>
                </Pressable>
              </View>
              <Pressable
                onPress={handleSaveServer}
                className="bg-cove-plum rounded-xl py-2.5 items-center"
              >
                <Text className="text-xs font-semibold text-cove-ivory">
                  Connect &amp; Verify Database
                </Text>
              </Pressable>
            </View>
          )}

          {health && (
            <View className="mb-5 px-3.5 py-2.5 rounded-xl bg-cove-warm/80 border border-cove-sand flex-row items-center justify-between">
              <View className="flex-row items-center gap-2">
                <Database size={14} color="#5C4752" />
                <Text className="text-xs text-cove-noir font-medium">
                  {health.hospital}
                </Text>
              </View>
              <View className="flex-row items-center gap-1">
                <Sparkles size={12} color={health.gemini_live_configured ? '#10B981' : '#85737D'} />
                <Text className="text-[11px] text-cove-mauve font-medium">
                  {health.gemini_live_configured ? 'Gemini Live Ready' : 'Standard Voice'}
                </Text>
              </View>
            </View>
          )}

          {healthError && (
            <View className="mb-4 p-3 rounded-xl bg-red-50 border border-red-200">
              <Text className="text-xs text-red-700 font-medium">
                Backend unreachable ({backendUrl}): {healthError}
              </Text>
            </View>
          )}

          {/* Sign-In Form */}
          <View className="bg-white rounded-3xl p-5 border border-cove-sand shadow-sm mb-5">
            <Text className="text-xl font-bold text-cove-noir mb-1">Sign in to Cove</Text>
            <Text className="text-xs text-cove-mauve mb-4">
              Patient Portal, Voice AI Receptionist, Triage Nurse &amp; Supervisor Console
            </Text>

            {error && (
              <View className="mb-3 p-3 rounded-xl bg-red-50 border border-red-200">
                <Text className="text-xs text-red-700 font-medium">{error}</Text>
              </View>
            )}

            <Text className="text-xs font-semibold text-cove-plum mb-1.5">Email</Text>
            <TextInput
              value={email}
              onChangeText={setEmail}
              autoCapitalize="none"
              keyboardType="email-address"
              placeholder="name@hospital.in"
              placeholderTextColor="#85737D"
              className="bg-cove-ivory border border-cove-sand rounded-xl px-3.5 py-3 text-sm text-cove-noir mb-3"
            />

            <Text className="text-xs font-semibold text-cove-plum mb-1.5">Password</Text>
            <TextInput
              value={password}
              onChangeText={setPassword}
              secureTextEntry
              placeholder="••••••••"
              placeholderTextColor="#85737D"
              className="bg-cove-ivory border border-cove-sand rounded-xl px-3.5 py-3 text-sm text-cove-noir mb-4"
            />

            <Pressable
              onPress={handleLogin}
              disabled={submitting}
              className="bg-cove-noir rounded-2xl py-3.5 items-center justify-center flex-row gap-2"
            >
              {submitting ? (
                <ActivityIndicator size="small" color="#FBF9F6" />
              ) : (
                <Text className="text-sm font-bold text-cove-ivory">Sign In</Text>
              )}
            </Pressable>

            <Pressable
              onPress={() => router.push('/(auth)/register')}
              className="mt-4 py-2 items-center"
            >
              <Text className="text-xs text-cove-plum font-semibold">
                New patient? Create your Cove Portal account →
              </Text>
            </Pressable>
          </View>

          {/* 1-Tap Demo Accounts */}
          {demoAccounts.length > 0 && (
            <View className="bg-cove-warm rounded-3xl p-4 border border-cove-sand">
              <View className="flex-row items-center gap-2 mb-3">
                <UserCheck size={15} color="#5C4752" />
                <Text className="text-xs font-bold text-cove-noir uppercase tracking-wider">
                  Quick Access Accounts
                </Text>
              </View>
              <View className="gap-2">
                {demoAccounts.slice(0, 6).map((acc) => (
                  <Pressable
                    key={acc.user_id}
                    onPress={() => handleDemoLogin(acc)}
                    disabled={submitting}
                    className="bg-white rounded-2xl px-3.5 py-3 border border-cove-sand flex-row items-center justify-between"
                  >
                    <View className="flex-1 pr-2">
                      <Text className="text-sm font-semibold text-cove-noir">
                        {acc.full_name}
                      </Text>
                      <Text className="text-[11px] text-cove-mauve">{acc.email}</Text>
                    </View>
                    <View className="px-2.5 py-1 rounded-full bg-cove-sand">
                      <Text className="text-[10px] font-bold uppercase text-cove-plum">
                        {acc.role}
                      </Text>
                    </View>
                  </Pressable>
                ))}
              </View>
            </View>
          )}
        </ScrollView>
      </KeyboardAvoidingView>
    </SafeAreaView>
  );
}
