import React from 'react';
import { Redirect, Tabs } from 'expo-router';
import { Activity, Building2, PhoneCall, ShieldAlert } from 'lucide-react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { useAuthStore } from '@/store/useAuthStore';

export default function SupervisorTabLayout() {
  const token = useAuthStore((s) => s.token);
  const user = useAuthStore((s) => s.user);
  const insets = useSafeAreaInsets();

  if (!token || !user) {
    return <Redirect href="/(auth)/login" />;
  }
  if (user.role === 'patient') {
    return <Redirect href="/(patient)" />;
  }

  return (
    <Tabs
      screenOptions={{
        headerShown: false,
        tabBarActiveTintColor: '#6B2D5C',
        tabBarInactiveTintColor: '#8A7385',
        tabBarStyle: {
          backgroundColor: '#FFFFFF',
          borderTopColor: 'rgba(138, 115, 133, 0.18)',
          height: 58 + Math.max(insets.bottom, 8),
          paddingBottom: Math.max(insets.bottom, 8),
          paddingTop: 6,
        },
        tabBarLabelStyle: {
          fontSize: 11,
          fontWeight: '600',
        },
      }}
    >
      <Tabs.Screen
        name="index"
        options={{
          title: 'Command',
          tabBarIcon: ({ color, size }) => <Activity size={size} color={color} />,
        }}
      />
      <Tabs.Screen
        name="live-calls"
        options={{
          title: 'Live Calls',
          tabBarIcon: ({ color, size }) => <PhoneCall size={size} color={color} />,
        }}
      />
      <Tabs.Screen
        name="hospital"
        options={{
          title: 'Hospital OPD',
          tabBarIcon: ({ color, size }) => <Building2 size={size} color={color} />,
        }}
      />
      <Tabs.Screen
        name="system"
        options={{
          title: 'System',
          tabBarIcon: ({ color, size }) => <ShieldAlert size={size} color={color} />,
        }}
      />
    </Tabs>
  );
}
