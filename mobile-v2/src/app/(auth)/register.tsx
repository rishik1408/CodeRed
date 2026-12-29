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
import { SafeAreaView } from 'react-native-safe-area-context';
import { useRouter } from 'expo-router';
import { ArrowLeft } from 'lucide-react-native';
import { useAuthStore } from '../../store/useAuthStore';

const LANGUAGES = [
  { code: 'en', label: 'English' },
  { code: 'hi', label: 'Hindi' },
  { code: 'kn', label: 'Kannada' },
];

export default function RegisterScreen() {
  const router = useRouter();
  const { register } = useAuthStore();

  const [fullName, setFullName] = useState('');
  const [phone, setPhone] = useState('');
  const [dob, setDob] = useState('');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [preferredLanguage, setPreferredLanguage] = useState('en');
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const handleRegister = async () => {
    if (!fullName.trim() || !phone.trim() || !dob.trim() || !email.trim() || password.length < 6) {
      setError('Please fill all fields (password min 6 chars).');
      return;
    }
    setError(null);
    setSubmitting(true);
    try {
      await register({
        full_name: fullName.trim(),
        phone: phone.trim(),
        dob: dob.trim(),
        email: email.trim(),
        password,
        preferred_language: preferredLanguage,
      });
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Registration failed');
    } finally {
      setSubmitting(false);
    }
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
          <Pressable
            onPress={() => router.back()}
            className="flex-row items-center gap-1.5 mb-5"
          >
            <ArrowLeft size={18} color="#5C4752" />
            <Text className="text-sm font-semibold text-cove-plum">Back to Sign In</Text>
          </Pressable>

          <View className="bg-white rounded-3xl p-5 border border-cove-sand shadow-sm">
            <Text className="text-xl font-bold text-cove-noir mb-1">
              Create Patient Account
            </Text>
            <Text className="text-xs text-cove-mauve mb-4">
              Registers your UHID in the hospital database for instant voice triage &amp; bookings.
            </Text>

            {error && (
              <View className="mb-3 p-3 rounded-xl bg-red-50 border border-red-200">
                <Text className="text-xs text-red-700 font-medium">{error}</Text>
              </View>
            )}

            <Text className="text-xs font-semibold text-cove-plum mb-1">Full Name</Text>
            <TextInput
              value={fullName}
              onChangeText={setFullName}
              placeholder="Aarav Nair"
              className="bg-cove-ivory border border-cove-sand rounded-xl px-3.5 py-2.5 text-sm text-cove-noir mb-3"
            />

            <Text className="text-xs font-semibold text-cove-plum mb-1">10-Digit Phone</Text>
            <TextInput
              value={phone}
              onChangeText={setPhone}
              keyboardType="phone-pad"
              placeholder="9876543210"
              className="bg-cove-ivory border border-cove-sand rounded-xl px-3.5 py-2.5 text-sm text-cove-noir mb-3"
            />

            <Text className="text-xs font-semibold text-cove-plum mb-1">
              Date of Birth (DD/MM/YYYY)
            </Text>
            <TextInput
              value={dob}
              onChangeText={setDob}
              placeholder="14/08/1995"
              className="bg-cove-ivory border border-cove-sand rounded-xl px-3.5 py-2.5 text-sm text-cove-noir mb-3"
            />

            <Text className="text-xs font-semibold text-cove-plum mb-1">Preferred Language</Text>
            <View className="flex-row gap-2 mb-3">
              {LANGUAGES.map((l) => (
                <Pressable
                  key={l.code}
                  onPress={() => setPreferredLanguage(l.code)}
                  className={`px-3 py-1.5 rounded-full border ${
                    preferredLanguage === l.code
                      ? 'bg-cove-plum border-cove-plum'
                      : 'bg-cove-ivory border-cove-sand'
                  }`}
                >
                  <Text
                    className={`text-xs font-semibold ${
                      preferredLanguage === l.code ? 'text-cove-ivory' : 'text-cove-plum'
                    }`}
                  >
                    {l.label}
                  </Text>
                </Pressable>
              ))}
            </View>

            <Text className="text-xs font-semibold text-cove-plum mb-1">Email</Text>
            <TextInput
              value={email}
              onChangeText={setEmail}
              autoCapitalize="none"
              keyboardType="email-address"
              placeholder="aarav@patient.in"
              className="bg-cove-ivory border border-cove-sand rounded-xl px-3.5 py-2.5 text-sm text-cove-noir mb-3"
            />

            <Text className="text-xs font-semibold text-cove-plum mb-1">Password</Text>
            <TextInput
              value={password}
              onChangeText={setPassword}
              secureTextEntry
              placeholder="Min 6 characters"
              className="bg-cove-ivory border border-cove-sand rounded-xl px-3.5 py-2.5 text-sm text-cove-noir mb-4"
            />

            <Pressable
              onPress={handleRegister}
              disabled={submitting}
              className="bg-cove-noir rounded-2xl py-3.5 items-center justify-center"
            >
              {submitting ? (
                <ActivityIndicator size="small" color="#FBF9F6" />
              ) : (
                <Text className="text-sm font-bold text-cove-ivory">Create Account</Text>
              )}
            </Pressable>
          </View>
        </ScrollView>
      </KeyboardAvoidingView>
    </SafeAreaView>
  );
}
