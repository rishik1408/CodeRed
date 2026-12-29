import React from 'react';
import { RefreshControl, ScrollView, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';

import { CONTENT, Kicker, Text } from '@/ui/kit';

import { CoveLogo } from './CoveLogo';
import { HexGridBackdrop } from './HexGridBackdrop';

/** The noir header that every signed-in screen shares with the web app. */
export function AppHeader({ children }: { children?: React.ReactNode }) {
  return (
    <SafeAreaView edges={['top', 'left', 'right']} className="border-b border-plum/45 bg-noir">
      <View className={`${CONTENT} flex-row items-center justify-between px-4 py-3`}>
        <CoveLogo theme="dark" size="sm" />
        <View className="flex-row items-center gap-2">{children}</View>
      </View>
    </SafeAreaView>
  );
}

export function PageTitle({ kicker, title }: { kicker: string; title: string }) {
  return (
    <View>
      <Kicker>{kicker}</Kicker>
      <Text accessibilityRole="header" className="mt-1 font-display-bold text-2xl">
        {title}
      </Text>
    </View>
  );
}

export function Page({
  header,
  banner,
  refreshing = false,
  onRefresh,
  children,
}: {
  header: React.ReactNode;
  /** Pinned above the scrolling content. */
  banner?: React.ReactNode;
  refreshing?: boolean;
  onRefresh?: () => void;
  children: React.ReactNode;
}) {
  return (
    <View className="flex-1 bg-ivory">
      <HexGridBackdrop />
      {header}
      {banner}
      <ScrollView
        className="flex-1"
        contentContainerClassName={`${CONTENT} gap-4 px-4 pb-8 pt-4`}
        keyboardShouldPersistTaps="handled"
        refreshControl={
          onRefresh ? (
            <RefreshControl refreshing={refreshing} onRefresh={onRefresh} tintColor="#4C324B" colors={['#4C324B']} />
          ) : undefined
        }
      >
        {children}
      </ScrollView>
    </View>
  );
}
