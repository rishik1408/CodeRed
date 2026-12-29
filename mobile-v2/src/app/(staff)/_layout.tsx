import React from 'react';
import { Tabs } from 'expo-router';
import { Activity, Building2, PhoneCall, ShieldAlert } from 'lucide-react-native';

export default function StaffLayout() {
  return (
    <Tabs
      screenOptions={{
        headerShown: false,
        tabBarActiveTintColor: '#1B0B1E',
        tabBarInactiveTintColor: '#8A6C86',
        tabBarStyle: {
          backgroundColor: '#FAF4EC',
          borderTopColor: 'rgba(138, 108, 134, 0.22)',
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
          title: 'Triage',
          tabBarIcon: ({ color, size }) => <ShieldAlert size={size} color={color} />,
        }}
      />
      <Tabs.Screen
        name="patients"
        options={{
          title: 'Live Calls',
          tabBarIcon: ({ color, size }) => <PhoneCall size={size} color={color} />,
        }}
      />
      <Tabs.Screen
        name="hospital"
        options={{
          title: 'Hospital',
          tabBarIcon: ({ color, size }) => <Building2 size={size} color={color} />,
        }}
      />
      <Tabs.Screen
        name="operations"
        options={{
          title: 'System',
          tabBarIcon: ({ color, size }) => <Activity size={size} color={color} />,
        }}
      />
    </Tabs>
  );
}
