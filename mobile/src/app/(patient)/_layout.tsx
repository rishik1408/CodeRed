import React from 'react';
import { Redirect, Tabs } from 'expo-router';
import { CalendarCheck, FileText, MessageSquare, Mic, User } from 'lucide-react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { tabOptions } from '@/components/tabs';
import { PatientSessionProvider } from '@/patient/context';
import { useAuthStore } from '@/store/useAuthStore';

export default function PatientLayout() {
  const user = useAuthStore((s) => s.user);
  const insets = useSafeAreaInsets();
  if (!user) return <Redirect href="/landing" />;
  if (user.role !== 'patient') return <Redirect href="/(supervisor)" />;

  return (
    <PatientSessionProvider user={user}>
      <Tabs screenOptions={tabOptions(insets.bottom)}>
        <Tabs.Screen
          name="index"
          options={{ title: 'Asha', tabBarIcon: ({ color }) => <Mic size={21} color={color} /> }}
        />
        <Tabs.Screen
          name="chat"
          options={{ title: 'Chat', tabBarIcon: ({ color }) => <MessageSquare size={21} color={color} /> }}
        />
        <Tabs.Screen
          name="appointments"
          options={{ title: 'Visits', tabBarIcon: ({ color }) => <CalendarCheck size={21} color={color} /> }}
        />
        <Tabs.Screen
          name="records"
          options={{ title: 'Reports', tabBarIcon: ({ color }) => <FileText size={21} color={color} /> }}
        />
        <Tabs.Screen
          name="profile"
          options={{ title: 'Profile', tabBarIcon: ({ color }) => <User size={21} color={color} /> }}
        />
      </Tabs>
    </PatientSessionProvider>
  );
}
