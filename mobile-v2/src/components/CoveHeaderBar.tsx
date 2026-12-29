import React from 'react';
import { Pressable, Text, View } from 'react-native';
import { LogOut, Radio } from 'lucide-react-native';
import { CoveLogo } from './CoveLogo';
import { useAuthStore } from '../store/useAuthStore';

interface CoveHeaderBarProps {
  subtitle?: string;
  liveConnected?: boolean;
  rightSlot?: React.ReactNode;
}

const ROLE_LABELS: Record<string, string> = {
  patient: 'Patient',
  staff: 'Supervisor',
  nurse: 'Triage Nurse',
  admin: 'Admin',
};

export function CoveHeaderBar({ subtitle, liveConnected, rightSlot }: CoveHeaderBarProps) {
  const { user, health, logout } = useAuthStore();
  const roleLabel = ROLE_LABELS[user?.role || 'patient'] || 'Cove';

  return (
    <View className="px-4 py-2.5 bg-cove-noir border-b border-cove-plum/45 flex-row items-center justify-between">
      <View className="flex-row items-center gap-2.5">
        <CoveLogo theme="dark" size="sm" showTagline={true} />
      </View>

      <View className="flex-row items-center gap-1.5">
        {rightSlot}
        <View className="px-2.5 py-1 rounded-full bg-cove-noir-subtle border border-cove-plum/50 flex-row items-center gap-1.5">
          <Radio size={10} color={liveConnected ?? Boolean(health) ? '#2E7D5B' : '#8A6C86'} />
          <Text className="text-[10px] font-bold text-cove-sand uppercase">
            {subtitle || roleLabel}
          </Text>
        </View>
        <Pressable
          onPress={() => void logout()}
          className="w-8 h-8 rounded-full bg-cove-noir-subtle border border-cove-plum/40 items-center justify-center"
        >
          <LogOut size={14} color="#D9383A" />
        </Pressable>
      </View>
    </View>
  );
}
