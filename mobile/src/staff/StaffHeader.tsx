import React from 'react';
import { Alert, View } from 'react-native';
import { router } from 'expo-router';
import { AlertTriangle, ClipboardList, LogOut, X } from 'lucide-react-native';
import { useShallow } from 'zustand/react/shallow';

import { CallPanel } from '@/components/CallPanel';
import { AppHeader } from '@/components/Screen';
import { WakingUpBanner } from '@/components/WakingUpBanner';
import { useAuthStore } from '@/store/useAuthStore';
import { Button, CONTENT, IconButton, Notice, Text } from '@/ui/kit';

import { useStaffStore } from './StaffSession';
import { useStaffSession } from './context';

export const ROLE_TITLE: Record<string, string> = {
  staff: 'Front Desk',
  nurse: 'Triage Nurse',
  admin: 'Admin',
};

export function StaffHeader() {
  const online = useStaffStore((s) => s.online);
  const { user, clearSession } = useAuthStore();
  return (
    <AppHeader>
      <View
        accessibilityLabel={online ? 'Live updates on' : 'Live updates reconnecting'}
        className="flex-row items-center gap-2 rounded-full border border-plum/60 bg-plum/40 px-3 py-2"
      >
        <View className={`h-2 w-2 rounded-full ${online ? 'bg-[#4FBF8B]' : 'bg-warning'}`} />
        <Text className="font-medium text-[12px] text-ivory">{ROLE_TITLE[user?.role ?? 'staff']}</Text>
      </View>
      <IconButton
        dark
        icon={LogOut}
        label="Sign out"
        onPress={() =>
          Alert.alert('Sign out of Cove?', user?.full_name, [
            { text: 'Stay', style: 'cancel' },
            { text: 'Sign Out', style: 'destructive', onPress: () => void clearSession() },
          ])
        }
      />
    </AppHeader>
  );
}

export function StaffBanners() {
  const session = useStaffSession();
  const { call, alert, notice } = useStaffStore(
    useShallow((s) => ({ call: s.call, alert: s.alert, notice: s.notice }))
  );
  const waking = useAuthStore((s) => s.backendWaking);
  if (call.phase === 'idle' && !call.notice && !alert && !notice && !waking) return null;
  return (
    <View className={`${CONTENT} gap-3 px-4 pt-3`}>
      <CallPanel
        call={call}
        actions={{
          endCall: () => session.endCall(),
          toggleCallMute: () => session.toggleCallMute(),
          setCallSpeaker: (on) => session.setCallSpeaker(on),
          dismissCall: () => session.dismissCall(),
        }}
      />
      {alert ? (
        <View
          accessibilityRole="alert"
          className={`flex-row items-center gap-3 rounded-2xl p-3.5 ${
            alert.kind === 'escalation' ? 'bg-alert' : 'bg-plum'
          }`}
        >
          {alert.kind === 'escalation' ? (
            <AlertTriangle size={20} color="#FFFFFF" />
          ) : (
            <ClipboardList size={20} color="#FFFFFF" />
          )}
          <View className="flex-1">
            <Text className="font-display text-[15px] text-white">{alert.title}</Text>
            <Text numberOfLines={2} className="text-[13px] leading-5 text-white">
              {alert.detail}
            </Text>
          </View>
          <Button
            size="sm"
            tone="ghost"
            label="View"
            onPress={() => {
              session.dismissAlert();
              router.navigate('/(supervisor)');
            }}
          />
          <IconButton dark icon={X} label="Dismiss alert" onPress={() => session.dismissAlert()} />
        </View>
      ) : null}
      {notice ? (
        <Notice tone={notice.tone} text={notice.text} onClose={() => session.dismissNotice()} />
      ) : null}
      <WakingUpBanner />
    </View>
  );
}
