import React from 'react';
import { Text, View } from 'react-native';
import Svg, { Path } from 'react-native-svg';

interface CoveLogoProps {
  theme?: 'dark' | 'light';
  size?: 'sm' | 'md' | 'lg';
  showTagline?: boolean;
  showEthos?: boolean;
}

const ICON_SIZES = {
  sm: { w: 32, h: 26 },
  md: { w: 46, h: 38 },
  lg: { w: 60, h: 48 },
} as const;

export function CoveLogo({
  theme = 'dark',
  size = 'md',
  showTagline = true,
  showEthos = false,
}: CoveLogoProps) {
  const { w, h } = ICON_SIZES[size];
  const isDark = theme === 'dark';

  const crestColor = isDark ? '#FAF4EC' : '#1B0B1E';
  const waveColor = isDark ? '#E6C8B2' : '#4C324B';
  const starColor = isDark ? '#FAF4EC' : '#1B0B1E';

  const titleClass =
    size === 'sm' ? 'text-xl' : size === 'md' ? 'text-2xl' : 'text-3xl';
  const taglineClass = size === 'sm' ? 'text-[8px]' : 'text-[9.5px]';

  return (
    <View className="flex-row items-center gap-3">
      <Svg width={w} height={h} viewBox="0 0 100 80" fill="none">
        {/* Upper Shelter Arc Crest */}
        <Path
          d="M 12 68 C 10 32 36 8 82 18 C 66 18 36 28 26 62 Z"
          fill={crestColor}
        />
        {/* Lower Gentle Wave / Petal */}
        <Path
          d="M 16 70 C 38 46 64 62 88 64 C 74 74 46 76 16 70 Z"
          fill={waveColor}
          opacity={isDark ? 0.95 : 0.85}
        />
        {/* Four-Point Sparkle / Guidance Star */}
        <Path
          d="M 72 26 Q 72 35 63 35 Q 72 35 72 44 Q 72 35 81 35 Q 72 35 72 26 Z"
          fill={starColor}
        />
      </Svg>

      <View className="justify-center">
        <Text
          className={`font-bold tracking-tight leading-none ${titleClass} ${
            isDark ? 'text-alabaster' : 'text-noir'
          }`}
        >
          Cove
        </Text>
        {showTagline && (
          <Text
            className={`font-semibold uppercase tracking-[1.5px] mt-1 leading-none ${taglineClass} ${
              isDark ? 'text-sand' : 'text-plum'
            }`}
          >
            Care That Feels Closer.
          </Text>
        )}
        {showEthos && (
          <Text className="text-[8.5px] font-medium uppercase tracking-[1.4px] text-mauve mt-1">
            Trust · Care · Guidance · Together
          </Text>
        )}
      </View>
    </View>
  );
}
