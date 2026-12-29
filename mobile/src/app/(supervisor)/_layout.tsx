import React from 'react';
import { Redirect, Tabs, type Href } from 'expo-router';
import { AlertTriangle, Building2, ShieldAlert, SlidersHorizontal, Users } from 'lucide-react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { tabOptions } from '@/components/tabs';
import { StaffSessionProvider, useEscalations } from '@/staff/context';
import { useAuthStore } from '@/store/useAuthStore';
import type { UserRole } from '@/types/api';

export default function StaffLayout() {
  const user = useAuthStore((s) => s.user);
  if (!user) return <Redirect href="/landing" />;
  if (user.role === 'patient') return <Redirect href="/(patient)" />;
  return (
    <StaffSessionProvider user={user}>
      <StaffTabs role={user.role} />
    </StaffSessionProvider>
  );
}

/** Each role sees the same areas as on the web: triage for nurses, governance for admins. */
function StaffTabs({ role }: { role: UserRole }) {
  const insets = useSafeAreaInsets();
  const open = useEscalations().data?.escalations.filter((e) => e.status === 'OPEN').length ?? 0;
  const only = (visible: boolean): { href?: Href | null } => (visible ? {} : { href: null });

  return (
    <Tabs screenOptions={tabOptions(insets.bottom)}>
      <Tabs.Screen
        name="index"
        options={{
          title: role === 'nurse' ? 'Triage' : role === 'admin' ? 'Operations' : 'Desk',
          tabBarBadge: open || undefined,
          tabBarBadgeStyle: { backgroundColor: '#D9383A', color: '#FFFFFF' },
          tabBarIcon: ({ color }) => <AlertTriangle size={21} color={color} />,
        }}
      />
      <Tabs.Screen
        name="patients"
        options={{ title: 'Patients', tabBarIcon: ({ color }) => <Users size={21} color={color} /> }}
      />
      <Tabs.Screen
        name="hospital"
        options={{
          title: role === 'nurse' ? 'Doctors' : 'Hospital',
          tabBarIcon: ({ color }) => <Building2 size={21} color={color} />,
        }}
      />
      <Tabs.Screen
        name="safety"
        options={{
          title: 'Safety',
          tabBarIcon: ({ color }) => <ShieldAlert size={21} color={color} />,
          ...only(role === 'nurse'),
        }}
      />
      <Tabs.Screen
        name="governance"
        options={{
          title: 'Governance',
          tabBarIcon: ({ color }) => <SlidersHorizontal size={21} color={color} />,
          ...only(role === 'admin'),
        }}
      />
      <Tabs.Screen name="patient" options={{ href: null }} />
    </Tabs>
  );
}
