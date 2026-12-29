import '../global.css';
import React, { useEffect } from 'react';
import { ActivityIndicator, Text, View } from 'react-native';
import { Stack, useRouter, useSegments } from 'expo-router';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { SafeAreaProvider } from 'react-native-safe-area-context';
import { useAuthStore } from '../store/useAuthStore';
import { CoveLogo } from '../components/CoveLogo';

const queryClient = new QueryClient();

function AuthGate({ children }: { children: React.ReactNode }) {
  const { user, loading, bootstrap } = useAuthStore();
  const segments = useSegments();
  const router = useRouter();

  useEffect(() => {
    void bootstrap();
  }, [bootstrap]);

  useEffect(() => {
    if (loading) return;
    const inAuthGroup = segments[0] === '(auth)';

    if (!user && !inAuthGroup) {
      router.replace('/(auth)/login');
    } else if (user) {
      const targetGroup = user.role === 'patient' ? '(patient)' : '(staff)';
      if (segments[0] !== targetGroup) {
        router.replace(user.role === 'patient' ? '/(patient)' : '/(staff)');
      }
    }
  }, [user, loading, segments, router]);

  if (loading) {
    return (
      <View className="flex-1 bg-cove-ivory items-center justify-center gap-4">
        <CoveLogo theme="light" size="lg" showTagline />
        <View className="flex-row items-center gap-2 mt-2">
          <ActivityIndicator size="small" color="#5C4752" />
          <Text className="text-xs font-medium text-cove-mauve">
            Connecting to hospital database…
          </Text>
        </View>
      </View>
    );
  }

  return <>{children}</>;
}

export default function RootLayout() {
  return (
    <SafeAreaProvider>
      <QueryClientProvider client={queryClient}>
        <AuthGate>
          <Stack screenOptions={{ headerShown: false }} />
        </AuthGate>
      </QueryClientProvider>
    </SafeAreaProvider>
  );
}
