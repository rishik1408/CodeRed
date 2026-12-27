import React from 'react';
import { ActivityIndicator, Text, View } from 'react-native';

import { useAuthStore } from '@/store/useAuthStore';

export function WakingUpBanner({ dark = false }: { dark?: boolean }) {
  const backendWaking = useAuthStore((s) => s.backendWaking);

  if (!backendWaking) return null;

  return (
    <View
      className={`mx-4 my-2 px-4 py-2.5 rounded-2xl flex-row items-center gap-3 border ${
        dark
          ? 'bg-noir-card/90 border-sand/25'
          : 'bg-white border-plum/25 shadow-sm'
      }`}
    >
      <ActivityIndicator size="small" color={dark ? '#E8D5C4' : '#6B2D5C'} />
      <View className="flex-1">
        <Text
          className={`text-xs font-semibold ${dark ? 'text-sand' : 'text-noir'}`}
        >
          Waking up Asha on Render…
        </Text>
        <Text className={`text-[11px] ${dark ? 'text-sand/70' : 'text-mauve'}`}>
          First cold start can take ~25–35s. Hang tight.
        </Text>
      </View>
    </View>
  );
}
