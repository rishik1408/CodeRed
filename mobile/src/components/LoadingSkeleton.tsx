import React, { useEffect } from 'react';
import { View } from 'react-native';
import Animated, {
  useAnimatedStyle,
  useSharedValue,
  withRepeat,
  withSequence,
  withTiming,
} from 'react-native-reanimated';

export function LoadingSkeleton({
  rows = 3,
  dark = false,
}: {
  rows?: number;
  dark?: boolean;
}) {
  const opacity = useSharedValue(0.45);

  useEffect(() => {
    opacity.value = withRepeat(
      withSequence(withTiming(0.85, { duration: 850 }), withTiming(0.4, { duration: 850 })),
      -1,
      true
    );
  }, [opacity]);

  const animStyle = useAnimatedStyle(() => ({ opacity: opacity.value }));

  return (
    <View className="gap-3 p-4">
      {Array.from({ length: rows }).map((_, i) => (
        <Animated.View
          key={i}
          style={animStyle}
          className={`h-24 rounded-2xl border ${
            dark ? 'bg-noir-card border-sand/10' : 'bg-white border-mauve/15'
          }`}
        />
      ))}
    </View>
  );
}
