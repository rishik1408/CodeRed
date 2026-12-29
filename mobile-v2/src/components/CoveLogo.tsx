import React, { useId } from 'react';
import { Text, View } from 'react-native';
import Svg, { Defs, LinearGradient, Path, Stop } from 'react-native-svg';

interface CoveLogoProps {
  theme?: 'dark' | 'light';
  size?: 'sm' | 'md' | 'lg';
  showTagline?: boolean;
  showEthos?: boolean;
}

export function CoveLogo({
  theme = 'dark',
  size = 'md',
  showTagline = true,
  showEthos = false,
}: CoveLogoProps) {
  const uid = useId().replace(/:/g, '');
  const isDark = theme === 'dark';

  const iconSizes = {
    sm: { w: 34, h: 27 },
    md: { w: 46, h: 37 },
    lg: { w: 64, h: 51 },
  };
  const { w, h } = iconSizes[size];

  const textColor = isDark ? '#FAF4EC' : '#1B0B1E';
  const taglineColor = isDark ? '#E6C8B2' : '#4C324B';
  const starColor = isDark ? '#FAF4EC' : '#3A223B';

  return (
    <View className="flex-row items-center gap-2.5">
      {/* Exact Cove Vector Brand Mark (Shelter Arc + Wave + 4-Point Star) */}
      <Svg width={w} height={h} viewBox="0 0 120 96" fill="none">
        <Defs>
          <LinearGradient id={`coveArc-${uid}`} x1="12" y1="78" x2="105" y2="18" gradientUnits="userSpaceOnUse">
            <Stop offset="0%" stopColor={isDark ? '#FAF4EC' : '#1B0B1E'} />
            <Stop offset="58%" stopColor={isDark ? '#E6C8B2' : '#4C324B'} />
            <Stop offset="100%" stopColor={isDark ? '#FAF4EC' : '#8A6C86'} />
          </LinearGradient>
          <LinearGradient id={`coveWave-${uid}`} x1="14" y1="78" x2="112" y2="70" gradientUnits="userSpaceOnUse">
            <Stop offset="0%" stopColor={isDark ? '#E6C8B2' : '#1B0B1E'} />
            <Stop offset="55%" stopColor={isDark ? '#FAF4EC' : '#4C324B'} />
            <Stop offset="100%" stopColor={isDark ? '#E6C8B2' : '#8A6C86'} />
          </LinearGradient>
        </Defs>
        {/* Upper Shelter Arc Crest */}
        <Path
          d="M12 78C10 42 36 14 68 14C92 14 108 30 112 52C102 36 88 28 70 28C44 28 24 46 18 72L12 78Z"
          fill={`url(#coveArc-${uid})`}
        />
        {/* Lower Gentle Wave / Petal */}
        <Path
          d="M12 78C26 56 44 48 64 56C82 64 96 72 114 66C106 82 88 86 70 80C50 74 34 62 14 78H12Z"
          fill={`url(#coveWave-${uid})`}
        />
        {/* Four-Point Sparkle / Guidance Star */}
        <Path
          d="M90 36L93 45L102 48L93 51L90 60L87 51L78 48L87 45L90 36Z"
          fill={starColor}
        />
      </Svg>

      <View className="justify-center">
        <Text
          style={{ color: textColor }}
          className={`font-bold tracking-tight leading-none ${
            size === 'sm' ? 'text-xl' : size === 'md' ? 'text-2xl' : 'text-3xl'
          }`}
        >
          Cove
        </Text>
        {showTagline && (
          <Text
            style={{ color: taglineColor, letterSpacing: 2.2 }}
            className={`font-semibold uppercase mt-1 leading-none ${
              size === 'sm' ? 'text-[8px]' : 'text-[9.5px]'
            }`}
          >
            Care That Feels Closer.
          </Text>
        )}
        {showEthos && (
          <Text
            style={{ color: '#8A6C86', letterSpacing: 2.4 }}
            className="text-[8px] font-semibold uppercase mt-1"
          >
            Trust • Care • Guidance • Together
          </Text>
        )}
      </View>
    </View>
  );
}
