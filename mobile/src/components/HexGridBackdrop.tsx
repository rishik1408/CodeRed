import React, { useEffect, useMemo } from 'react';
import { StyleSheet, useWindowDimensions, View } from 'react-native';
import Animated, {
  Easing,
  useAnimatedStyle,
  useSharedValue,
  withRepeat,
  withSequence,
  withTiming,
} from 'react-native-reanimated';
import Svg, { Polygon } from 'react-native-svg';

interface HexGridBackdropProps {
  variant?: 'dark' | 'light';
}

function hexPoints(cx: number, cy: number, r: number): string {
  const pts: string[] = [];
  for (let i = 0; i < 6; i += 1) {
    const angle = ((60 * i - 30) * Math.PI) / 180;
    pts.push(`${(cx + r * Math.cos(angle)).toFixed(1)},${(cy + r * Math.sin(angle)).toFixed(1)}`);
  }
  return pts.join(' ');
}

export function HexGridBackdrop({ variant = 'dark' }: HexGridBackdropProps) {
  const { width, height } = useWindowDimensions();
  const pulse = useSharedValue(variant === 'dark' ? 0.45 : 0.35);

  useEffect(() => {
    pulse.value = withRepeat(
      withSequence(
        withTiming(variant === 'dark' ? 0.85 : 0.65, {
          duration: 3600,
          easing: Easing.inOut(Easing.ease),
        }),
        withTiming(variant === 'dark' ? 0.38 : 0.3, {
          duration: 3600,
          easing: Easing.inOut(Easing.ease),
        })
      ),
      -1,
      true
    );
  }, [pulse, variant]);

  const animStyle = useAnimatedStyle(() => ({
    opacity: pulse.value,
  }));

  const hexagons = useMemo(() => {
    const r = 34;
    const dx = Math.sqrt(3) * r;
    const dy = 1.5 * r;
    const cols = Math.ceil(width / dx) + 2;
    const rows = Math.ceil(height / dy) + 2;
    const items: Array<{ key: string; points: string; highlight: boolean }> = [];

    for (let row = 0; row < rows; row += 1) {
      for (let col = 0; col < cols; col += 1) {
        const cx = col * dx + (row % 2 === 1 ? dx / 2 : 0);
        const cy = row * dy;
        const highlight = (row * 7 + col * 11) % 9 === 0;
        items.push({
          key: `${row}-${col}`,
          points: hexPoints(cx, cy, r - 2),
          highlight,
        });
      }
    }
    return items;
  }, [width, height]);

  const strokeColor = variant === 'dark' ? 'rgba(232, 213, 196, 0.10)' : 'rgba(107, 45, 92, 0.08)';
  const highlightFill =
    variant === 'dark' ? 'rgba(142, 67, 123, 0.14)' : 'rgba(107, 45, 92, 0.04)';

  return (
    <View style={StyleSheet.absoluteFill} pointerEvents="none">
      <Animated.View style={[StyleSheet.absoluteFill, animStyle]}>
        <Svg width={width} height={height}>
          {hexagons.map((h) => (
            <Polygon
              key={h.key}
              points={h.points}
              stroke={strokeColor}
              strokeWidth={1}
              fill={h.highlight ? highlightFill : 'transparent'}
            />
          ))}
        </Svg>
      </Animated.View>
    </View>
  );
}
