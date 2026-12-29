import React, { useEffect } from 'react';
import { Pressable, Text, View } from 'react-native';
import Animated, {
  Easing,
  useAnimatedStyle,
  useSharedValue,
  withRepeat,
  withSequence,
  withSpring,
  withTiming,
} from 'react-native-reanimated';
import Svg, { Circle, Defs, Ellipse, RadialGradient, Stop } from 'react-native-svg';

export type SignalOrbState = 'idle' | 'connecting' | 'listening' | 'thinking' | 'speaking' | 'error';

interface SignalOrbProps {
  state: SignalOrbState;
  energy?: number;
  label?: string;
  size?: number;
  onPress: () => void;
}

export function SignalOrb({
  state,
  energy = 0,
  label,
  size = 152,
  onPress,
}: SignalOrbProps) {
  const pulse = useSharedValue(1);
  const rotate = useSharedValue(0);
  const scale = useSharedValue(1);

  useEffect(() => {
    const duration =
      state === 'speaking' ? 600 : state === 'thinking' ? 750 : state === 'listening' ? 950 : 2800;
    pulse.value = withRepeat(
      withSequence(
        withTiming(state === 'idle' ? 1.04 : 1.12, { duration, easing: Easing.inOut(Easing.sin) }),
        withTiming(1.0, { duration, easing: Easing.inOut(Easing.sin) })
      ),
      -1,
      true
    );

    const spinMs =
      state === 'speaking' ? 2800 : state === 'thinking' ? 2200 : state === 'listening' ? 4500 : 11000;
    rotate.value = withRepeat(
      withTiming(360, { duration: spinMs, easing: Easing.linear }),
      -1,
      false
    );
  }, [state, pulse, rotate]);

  useEffect(() => {
    scale.value = withSpring(1 + Math.min(0.18, energy * 0.24), {
      damping: 14,
      stiffness: 180,
    });
  }, [energy, scale]);

  const outerStyle = useAnimatedStyle(() => ({
    transform: [{ scale: pulse.value * scale.value }],
  }));

  const swirlStyle = useAnimatedStyle(() => ({
    transform: [{ rotate: `${rotate.value}deg` }],
  }));

  const coreTint =
    state === 'error'
      ? '#D9383A'
      : state === 'speaking'
      ? '#5D3E5C'
      : '#4C324B';
  const highlightTint =
    state === 'error'
      ? '#FCA5A5'
      : state === 'speaking'
      ? '#FAF4EC'
      : '#E6C8B2';

  return (
    <View className="items-center justify-center my-1">
      <Pressable onPress={onPress} className="items-center justify-center">
        <Animated.View
          style={[
            outerStyle,
            {
              width: size,
              height: size,
              borderRadius: size / 2,
              shadowColor: '#4C324B',
              shadowOpacity: state === 'idle' ? 0.22 : 0.45,
              shadowRadius: state === 'idle' ? 14 : 24,
              shadowOffset: { width: 0, height: 6 },
              elevation: 10,
            },
          ]}
          className="items-center justify-center overflow-hidden"
        >
          <Animated.View style={[swirlStyle, { width: size, height: size }]}>
            <Svg width={size} height={size} viewBox="0 0 200 200">
              <Defs>
                <RadialGradient id="orbBase" cx="38%" cy="32%" r="72%">
                  <Stop offset="0%" stopColor={highlightTint} stopOpacity="0.95" />
                  <Stop offset="45%" stopColor={coreTint} stopOpacity="0.98" />
                  <Stop offset="100%" stopColor="#1B0B1E" stopOpacity="1" />
                </RadialGradient>
                <RadialGradient id="orbMist" cx="65%" cy="62%" r="55%">
                  <Stop offset="0%" stopColor="#E6C8B2" stopOpacity="0.65" />
                  <Stop offset="60%" stopColor="#8A6C86" stopOpacity="0.25" />
                  <Stop offset="100%" stopColor="#1B0B1E" stopOpacity="0" />
                </RadialGradient>
              </Defs>
              <Circle cx="100" cy="100" r="98" fill="url(#orbBase)" />
              <Ellipse cx="114" cy="108" rx="68" ry="52" fill="url(#orbMist)" />
              <Circle
                cx="100"
                cy="100"
                r="96"
                fill="none"
                stroke={highlightTint}
                strokeOpacity="0.35"
                strokeWidth="2"
              />
            </Svg>
          </Animated.View>
        </Animated.View>
      </Pressable>

      {label ? (
        <Text className="mt-2.5 text-[11px] font-bold text-cove-plum tracking-wider uppercase">
          {label}
        </Text>
      ) : null}
    </View>
  );
}
