import React from 'react';
import { ActivityIndicator, View } from 'react-native';

import { useAuthStore } from '@/store/useAuthStore';
import { Text } from '@/ui/Text';

/** Shown while the hosted backend starts after being idle. */
export function WakingUpBanner() {
  const waking = useAuthStore((s) => s.backendWaking);
  if (!waking) return null;
  return (
    <View
      accessibilityLiveRegion="polite"
      className="flex-row items-center gap-3 rounded-2xl border border-plum/25 bg-white px-4 py-3"
    >
      <ActivityIndicator size="small" color="#4C324B" />
      <View className="flex-1">
        <Text className="font-semibold text-[13px]">Waking up Asha…</Text>
        <Text className="text-[13px] text-mauve-text">
          The hospital server was asleep. This can take up to a minute.
        </Text>
      </View>
    </View>
  );
}
