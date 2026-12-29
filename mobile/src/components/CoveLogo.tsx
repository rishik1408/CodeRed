import React from 'react';
import { View } from 'react-native';
import Svg, { Defs, LinearGradient, Path, Stop } from 'react-native-svg';

import { Text } from '@/ui/Text';

const SIZES = {
  sm: { w: 34, h: 27, text: 'text-xl' },
  md: { w: 46, h: 37, text: 'text-2xl' },
  lg: { w: 64, h: 51, text: 'text-3xl' },
};

export function CoveLogo({
  theme = 'dark',
  size = 'md',
  showTagline = false,
}: {
  theme?: 'dark' | 'light';
  size?: keyof typeof SIZES;
  showTagline?: boolean;
}) {
  const dark = theme === 'dark';
  const { w, h, text } = SIZES[size];
  return (
    <View className="flex-row items-center gap-3" accessible accessibilityLabel="Cove">
      <Svg width={w} height={h} viewBox="0 0 120 96" fill="none">
        <Defs>
          <LinearGradient id={`arc-${theme}`} x1="12" y1="78" x2="105" y2="18" gradientUnits="userSpaceOnUse">
            <Stop offset="0" stopColor={dark ? '#FAF4EC' : '#1B0B1E'} />
            <Stop offset="0.58" stopColor={dark ? '#E6C8B2' : '#4C324B'} />
            <Stop offset="1" stopColor={dark ? '#FAF4EC' : '#8A6C86'} />
          </LinearGradient>
          <LinearGradient id={`wave-${theme}`} x1="14" y1="78" x2="112" y2="70" gradientUnits="userSpaceOnUse">
            <Stop offset="0" stopColor={dark ? '#E6C8B2' : '#1B0B1E'} />
            <Stop offset="0.55" stopColor={dark ? '#FAF4EC' : '#4C324B'} />
            <Stop offset="1" stopColor={dark ? '#E6C8B2' : '#8A6C86'} />
          </LinearGradient>
        </Defs>
        <Path
          d="M12 78C10 42 36 14 68 14C92 14 108 30 112 52C102 36 88 28 70 28C44 28 24 46 18 72L12 78Z"
          fill={`url(#arc-${theme})`}
        />
        <Path
          d="M12 78C26 56 44 48 64 56C82 64 96 72 114 66C106 82 88 86 70 80C50 74 34 62 14 78H12Z"
          fill={`url(#wave-${theme})`}
        />
        <Path
          d="M90 36L93 45L102 48L93 51L90 60L87 51L78 48L87 45L90 36Z"
          fill={dark ? '#FAF4EC' : '#3A223B'}
        />
      </Svg>
      <View>
        <Text
          maxFontSizeMultiplier={1.1}
          className={`font-bold tracking-tight ${text} ${dark ? 'text-ivory' : 'text-noir'}`}
        >
          Cove
        </Text>
        {showTagline ? (
          <Text
            maxFontSizeMultiplier={1.1}
            className={`font-medium text-[10px] uppercase tracking-[2.1px] ${dark ? 'text-sand' : 'text-plum'}`}
          >
            Care That Feels Closer.
          </Text>
        ) : null}
      </View>
    </View>
  );
}
