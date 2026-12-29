import React, { useEffect } from 'react';
import { Pressable, StyleSheet } from 'react-native';
import Animated, {
  Easing,
  cancelAnimation,
  useAnimatedStyle,
  useReducedMotion,
  useSharedValue,
  withRepeat,
  withTiming,
} from 'react-native-reanimated';
import Svg, { Circle, ClipPath, Defs, G, Path, RadialGradient, Stop } from 'react-native-svg';

export type OrbState = 'idle' | 'listening' | 'thinking' | 'speaking';

const SPIN_MS: Record<OrbState, number> = {
  idle: 26_000,
  listening: 14_000,
  thinking: 4500,
  speaking: 8000,
};

/** The web app's SignalOrb look (plum mist, sand light, drifting waves) without needing a GL view. */
export function SignalOrb({
  state,
  level = 0,
  size,
  onPress,
  accessibilityLabel,
  disabled,
}: {
  state: OrbState;
  /** Microphone loudness, 0 to 1. */
  level?: number;
  size: number;
  onPress: () => void;
  accessibilityLabel: string;
  disabled?: boolean;
}) {
  const still = useReducedMotion();
  const spin = useSharedValue(0);
  const breath = useSharedValue(0);
  const energy = useSharedValue(0);

  useEffect(() => {
    cancelAnimation(spin);
    cancelAnimation(breath);
    if (still) return;
    spin.set(spin.get() % 1);
    spin.set(
      withRepeat(
        withTiming(spin.get() + 1, { duration: SPIN_MS[state], easing: Easing.linear }),
        -1,
        false
      )
    );
    breath.set(
      withRepeat(
        withTiming(1, {
          duration: state === 'speaking' ? 420 : state === 'thinking' ? 700 : 2400,
          easing: Easing.inOut(Easing.sin),
        }),
        -1,
        true
      )
    );
    return () => {
      cancelAnimation(spin);
      cancelAnimation(breath);
    };
  }, [state, still, spin, breath]);

  useEffect(() => {
    energy.set(withTiming(state === 'listening' ? Math.min(1, level) : 0, { duration: 130 }));
  }, [level, state, energy]);

  const body = useAnimatedStyle(() => ({
    transform: [
      {
        scale:
          1 + breath.value * (state === 'speaking' ? 0.045 : 0.015) + energy.value * 0.08,
      },
    ],
  }));
  const mist = useAnimatedStyle(() => ({ transform: [{ rotate: `${spin.value * 360}deg` }] }));
  const wave = useAnimatedStyle(() => ({
    transform: [
      { rotate: `${-spin.value * 360}deg` },
      { scale: 1 + breath.value * 0.06 + energy.value * 0.12 },
    ],
  }));
  const halo = useAnimatedStyle(() => ({
    opacity: (state === 'idle' ? 0.25 : 0.5) + breath.value * 0.2 + energy.value * 0.3,
    transform: [{ scale: 1 + breath.value * 0.05 + energy.value * 0.18 }],
  }));

  return (
    <Pressable
      onPress={onPress}
      disabled={disabled}
      accessibilityRole="button"
      accessibilityLabel={accessibilityLabel}
      accessibilityState={{ busy: state === 'thinking', selected: state === 'listening', disabled }}
      style={{ width: size * 1.3, height: size * 1.3 }}
      className="items-center justify-center active:opacity-90"
    >
      <Animated.View
        style={[
          StyleSheet.absoluteFill,
          halo,
          {
            borderRadius: size,
            margin: size * 0.07,
            backgroundColor:
              state === 'listening' ? 'rgba(217, 56, 58, 0.22)' : 'rgba(230, 200, 178, 0.16)',
          },
        ]}
      />
      <Animated.View
        style={[
          body,
          {
            width: size,
            height: size,
            borderRadius: size / 2,
            overflow: 'hidden',
            borderWidth: 2,
            borderColor: 'rgba(230, 200, 178, 0.35)',
            backgroundColor: '#4C324B',
          },
        ]}
      >
        <Animated.View style={[StyleSheet.absoluteFill, mist]}>
          <Svg width="100%" height="100%" viewBox="0 0 100 100">
            <Defs>
              <RadialGradient id="orb-light" cx="32%" cy="26%" r="62%">
                <Stop offset="0" stopColor="#FFF6EE" stopOpacity="1" />
                <Stop offset="0.35" stopColor="#E6C8B2" stopOpacity="0.92" />
                <Stop offset="1" stopColor="#8A6C86" stopOpacity="0" />
              </RadialGradient>
              <RadialGradient id="orb-deep" cx="72%" cy="80%" r="60%">
                <Stop offset="0" stopColor="#1B0B1E" stopOpacity="0.95" />
                <Stop offset="1" stopColor="#4C324B" stopOpacity="0" />
              </RadialGradient>
            </Defs>
            <Circle cx="50" cy="50" r="50" fill="#6B4A69" />
            <Circle cx="50" cy="50" r="50" fill="url(#orb-deep)" />
            <Circle cx="50" cy="50" r="50" fill="url(#orb-light)" />
          </Svg>
        </Animated.View>
        <Animated.View style={[StyleSheet.absoluteFill, wave]}>
          <Svg width="100%" height="100%" viewBox="0 0 100 100">
            <Defs>
              <ClipPath id="orb-clip">
                <Circle cx="50" cy="50" r="50" />
              </ClipPath>
            </Defs>
            <G clipPath="url(#orb-clip)">
              <Path
                d="M-10 62C12 44 28 72 50 57S88 40 112 58V120H-10Z"
                fill="#4C324B"
                fillOpacity={0.55}
              />
              <Path
                d="M-10 72C14 58 32 84 54 69S90 54 112 71V120H-10Z"
                fill="#241028"
                fillOpacity={0.5}
              />
              <Path
                d="M-10 61C12 43 28 71 50 56S88 39 112 57"
                stroke="#F3DFD0"
                strokeOpacity={0.55}
                strokeWidth={1.4}
                fill="none"
              />
            </G>
          </Svg>
        </Animated.View>
      </Animated.View>
    </Pressable>
  );
}
