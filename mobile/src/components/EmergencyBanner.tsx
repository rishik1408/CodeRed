import React from 'react';
import { View } from 'react-native';
import { AlertTriangle, PhoneCall } from 'lucide-react-native';

import { EMERGENCY_CONTACTS } from '@/constants/theme';
import { dial } from '@/lib';
import { Button, Span, Text } from '@/ui/kit';

/** `compact` is for the chat tab, where the keyboard leaves little room. */
export function EmergencyBanner({ compact = false }: { compact?: boolean }) {
  if (compact) {
    return (
      <View
        accessibilityRole="alert"
        className="flex-row items-center gap-3 rounded-2xl border-2 border-alert bg-white py-2 pl-4 pr-2"
      >
        <Text className="flex-1 font-display text-[14px] leading-5 text-alert">
          Nurse alerted. If it gets worse, call now.
        </Text>
        <Button
          label="Call 108"
          accessibilityLabel="Call 108 ambulance"
          icon={PhoneCall}
          tone="danger"
          size="sm"
          onPress={() => dial(EMERGENCY_CONTACTS.ambulance)}
        />
      </View>
    );
  }
  return (
    <View
      accessibilityRole="alert"
      className="rounded-2xl border-2 border-alert bg-white p-4"
    >
      <View className="flex-row gap-3">
        <View className="h-10 w-10 items-center justify-center rounded-xl bg-alert">
          <AlertTriangle size={20} color="#FFFFFF" />
        </View>
        <View className="flex-1">
          <Text className="font-display-bold text-base text-alert">
            Triage nurse alerted and calling you shortly
          </Text>
          <Text className="mt-1 text-[14px] leading-5">
            Please keep Cove open. The nurse already has your details, so you will not need to repeat
            them. <Span className="font-semibold">If it gets worse, call now.</Span>
          </Text>
        </View>
      </View>
      <View className="mt-3 flex-row gap-2">
        <Button
          label="Call 108"
          accessibilityLabel="Call 108 ambulance"
          icon={PhoneCall}
          tone="danger"
          className="flex-1"
          onPress={() => dial(EMERGENCY_CONTACTS.ambulance)}
        />
        <Button
          label="Hospital"
          accessibilityLabel={`Call the hospital emergency line, ${EMERGENCY_CONTACTS.hospitalHelpline}`}
          icon={PhoneCall}
          tone="primary"
          className="flex-1"
          onPress={() => dial(EMERGENCY_CONTACTS.hospitalHelpline)}
        />
      </View>
    </View>
  );
}
