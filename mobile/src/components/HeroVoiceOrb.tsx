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
import { Loader2, Mic, Square, Volume2 } from 'lucide-react-native';

export type OrbStatus = 'idle' | 'listening' | 'thinking' | 'speaking';

interface HeroVoiceOrbProps {
  status: OrbStatus;
  meteringLevel?: number; // 0..1 normalized audio amplitude
  onPress: () => void;
  disabled?: boolean;
  darkStage?: boolean;
}

const STATUS_META: Record<
  OrbStatus,
  { pill: string; label: string; ringColor: string; coreColor: string }
> = {
  idle: {
    pill: 'Tap to Speak',
    label: 'Tap to Speak with Asha',
    ringColor: 'rgba(230, 200, 178, 0.20)',
    coreColor: '#4C324B',
  },
  listening: {
    pill: 'Listening',
    label: 'Listening to You…',
    ringColor: 'rgba(217, 56, 58, 0.26)',
    coreColor: '#5D3E5C',
  },
  thinking: {
    pill: 'Thinking',
    label: 'Asha is Coordinating…',
    ringColor: 'rgba(217, 119, 6, 0.24)',
    coreColor: '#3A223B',
  },
  speaking: {
    pill: 'Speaking',
    label: 'Asha is Speaking',
    ringColor: 'rgba(230, 200, 178, 0.30)',
    coreColor: '#4C324B',
  },
};

export function HeroVoiceOrb({
  status,
  meteringLevel = 0,
  onPress,
  disabled = false,
  darkStage = true,
}: HeroVoiceOrbProps) {
  const outerScale = useSharedValue(1);
  const midScale = useSharedValue(1);
  const coreScale = useSharedValue(1);
  const outerOpacity = useSharedValue(0.5);

  useEffect(() => {
    if (status === 'idle') {
      outerScale.value = withRepeat(
        withSequence(
          withTiming(1.12, { duration: 2200, easing: Easing.inOut(Easing.ease) }),
          withTiming(1.0, { duration: 2200, easing: Easing.inOut(Easing.ease) })
        ),
        -1,
        true
      );
      midScale.value = withSpring(1);
      coreScale.value = withSpring(1);
      outerOpacity.value = withTiming(0.55, { duration: 400 });
    } else if (status === 'listening') {
      outerScale.value = withRepeat(
        withSequence(
          withTiming(1.32, { duration: 750, easing: Easing.inOut(Easing.ease) }),
          withTiming(1.1, { duration: 750, easing: Easing.inOut(Easing.ease) })
        ),
        -1,
        true
      );
      outerOpacity.value = withTiming(0.9, { duration: 250 });
    } else if (status === 'thinking') {
      outerScale.value = withRepeat(
        withSequence(
          withTiming(1.18, { duration: 520, easing: Easing.inOut(Easing.ease) }),
          withTiming(1.02, { duration: 520, easing: Easing.inOut(Easing.ease) })
        ),
        -1,
        true
      );
      midScale.value = withRepeat(
        withSequence(
          withTiming(1.1, { duration: 520 }),
          withTiming(0.96, { duration: 520 })
        ),
        -1,
        true
      );
      outerOpacity.value = withTiming(0.85, { duration: 200 });
    } else if (status === 'speaking') {
      outerScale.value = withRepeat(
        withSequence(
          withTiming(1.26, { duration: 600, easing: Easing.inOut(Easing.ease) }),
          withTiming(1.06, { duration: 600, easing: Easing.inOut(Easing.ease) })
        ),
        -1,
        true
      );
      midScale.value = withRepeat(
        withSequence(
          withTiming(1.14, { duration: 450 }),
          withTiming(1.02, { duration: 450 })
        ),
        -1,
        true
      );
      outerOpacity.value = withTiming(0.9, { duration: 250 });
    }
  }, [status, outerScale, midScale, coreScale, outerOpacity]);

  useEffect(() => {
    if (status === 'listening') {
      const clamped = Math.max(0, Math.min(1, meteringLevel));
      midScale.value = withSpring(1 + clamped * 0.24, { damping: 12, stiffness: 180 });
      coreScale.value = withSpring(1 + clamped * 0.08, { damping: 14, stiffness: 200 });
    }
  }, [meteringLevel, status, midScale, coreScale]);

  const outerStyle = useAnimatedStyle(() => ({
    transform: [{ scale: outerScale.value }],
    opacity: outerOpacity.value,
  }));

  const midStyle = useAnimatedStyle(() => ({
    transform: [{ scale: midScale.value }],
  }));

  const coreStyle = useAnimatedStyle(() => ({
    transform: [{ scale: coreScale.value }],
  }));

  const meta = STATUS_META[status];
  const pillBg =
    status === 'listening'
      ? 'bg-crimson'
      : status === 'speaking'
      ? 'bg-emerald'
      : 'bg-white border border-mauve/25';
  const pillText =
    status === 'listening' || status === 'speaking'
      ? 'text-white'
      : 'text-plum';

  return (
    <View className="items-center justify-center py-3">
      <Pressable
        onPress={onPress}
        disabled={disabled}
        accessibilityRole="button"
        accessibilityLabel={meta.label}
        className="items-center justify-center"
        style={{ width: 204, height: 204 }}
      >
        <Animated.View
          style={[
            outerStyle,
            {
              position: 'absolute',
              width: 194,
              height: 194,
              borderRadius: 97,
              backgroundColor: meta.ringColor,
            },
          ]}
        />
        <Animated.View
          style={[
            midStyle,
            {
              position: 'absolute',
              width: 156,
              height: 156,
              borderRadius: 78,
              backgroundColor:
                status === 'listening'
                  ? 'rgba(217, 56, 58, 0.14)'
                  : status === 'speaking'
                  ? 'rgba(46, 125, 91, 0.16)'
                  : 'rgba(76, 50, 75, 0.14)',
              borderWidth: 1.5,
              borderColor:
                status === 'listening'
                  ? 'rgba(217, 56, 58, 0.45)'
                  : status === 'speaking'
                  ? 'rgba(46, 125, 91, 0.5)'
                  : 'rgba(76, 50, 75, 0.28)',
            },
          ]}
        />
        <Animated.View
          style={[
            coreStyle,
            {
              width: 120,
              height: 120,
              borderRadius: 60,
              backgroundColor: status === 'idle' ? '#1B0B1E' : meta.coreColor,
              borderWidth: 2,
              borderColor: 'rgba(230, 200, 178, 0.45)',
              alignItems: 'center',
              justifyContent: 'center',
              shadowColor: '#1B0B1E',
              shadowOpacity: 0.28,
              shadowOffset: { width: 0, height: 10 },
              shadowRadius: 18,
              elevation: 8,
            },
          ]}
        >
          {status === 'listening' ? (
            <Square size={32} color="#FFFFFF" fill="#FFFFFF" />
          ) : status === 'thinking' ? (
            <Loader2 size={36} color="#E6C8B2" />
          ) : status === 'speaking' ? (
            <Volume2 size={36} color="#FFFFFF" />
          ) : (
            <Mic size={38} color="#FAF4EC" />
          )}
        </Animated.View>

        <View
          className={`absolute bottom-1 px-3 py-1 rounded-full flex-row items-center gap-1 shadow-sm ${pillBg}`}
        >
          <Mic
            size={10}
            color={status === 'listening' || status === 'speaking' ? '#FFFFFF' : '#4C324B'}
          />
          <Text className={`text-[9px] font-bold uppercase tracking-wider ${pillText}`}>
            {meta.pill}
          </Text>
        </View>
      </Pressable>

      <Text className="mt-2 text-base font-bold text-noir tracking-tight">
        {meta.label}
      </Text>
      <Text className="mt-0.5 text-xs text-mauve text-center px-6">
        English · Hindi · Kannada · Zero-repeat ID
      </Text>
    </View>
  );
}
