import React from 'react';
import { Linking, Pressable, Text, View } from 'react-native';
import * as Haptics from 'expo-haptics';
import { AlertTriangle, PhoneCall } from 'lucide-react-native';

import { EMERGENCY_CONTACTS } from '@/constants/theme';
import type { Escalation } from '@/types/api';

interface EmergencyBannerProps {
  escalation: Escalation;
  onDismiss?: () => void;
}

export function EmergencyBanner({ escalation }: EmergencyBannerProps) {
  const callNumber = async (num: string) => {
    await Haptics.notificationAsync(Haptics.NotificationFeedbackType.Warning);
    const cleaned = num.replace(/[^0-9+]/g, '');
    await Linking.openURL(`tel:${cleaned}`);
  };

  return (
    <View className="mx-4 my-2 rounded-2xl bg-crimson p-4 shadow-md border border-red-300">
      <View className="flex-row items-start gap-3">
        <View className="w-10 h-10 rounded-full bg-white/20 items-center justify-center">
          <AlertTriangle size={22} color="#FFFFFF" />
        </View>
        <View className="flex-1">
          <View className="flex-row items-center justify-between gap-2">
            <Text className="text-[11px] font-bold uppercase tracking-widest text-white/90">
              CRITICAL EMERGENCY ESCALATION
            </Text>
            <View className="bg-white/20 px-2 py-0.5 rounded-full">
              <Text className="text-[10px] font-bold text-white">
                {escalation.escalation_id}
              </Text>
            </View>
          </View>
          <Text className="mt-1 text-sm font-bold text-white">
            Emergency Triage Nurse Alerted
          </Text>
          <Text className="mt-0.5 text-xs text-white/90 leading-4">
            {escalation.reason} Proceed to Emergency Gate 1 or call immediately:
          </Text>
        </View>
      </View>

      <View className="mt-3 flex-row gap-2.5">
        <Pressable
          onPress={() => callNumber(EMERGENCY_CONTACTS.ambulance)}
          className="flex-1 bg-white rounded-xl py-2.5 px-3 flex-row items-center justify-center gap-2 active:opacity-85"
        >
          <PhoneCall size={15} color="#EF4444" />
          <Text className="text-xs font-bold text-crimson">Call 108 (ER)</Text>
        </Pressable>
        <Pressable
          onPress={() => callNumber(EMERGENCY_CONTACTS.hospitalHelpline)}
          className="flex-1 bg-noir rounded-xl py-2.5 px-3 flex-row items-center justify-center gap-2 active:opacity-85"
        >
          <PhoneCall size={15} color="#FFFFFF" />
          <Text className="text-xs font-bold text-white">080-4112-0911</Text>
        </Pressable>
      </View>
    </View>
  );
}
