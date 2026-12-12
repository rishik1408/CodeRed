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
}

const STATUS_META: Record<
  OrbStatus,
  { label: string; hint: string; ringColor: string; coreColor: string }
> = {
  idle: {
    label: 'Tap to Speak with Asha',
    hint: 'English · Hindi · Hinglish · Zero-repeat ID',
    ringColor: 'rgba(107, 45, 92, 0.16)',
    coreColor: '#1A0F1F',
  },
  listening: {
    label: 'Listening to You…',
    hint: 'Tap again to send voice turn',
    ringColor: 'rgba(239, 68, 68, 0.22)',
    coreColor: '#6B2D5C',
  },
  thinking: {
    label: 'Asha is Coordinating…',
    hint: 'Safety gate · RAG · Slot lookup',
    ringColor: 'rgba(245, 158, 11, 0.22)',
    coreColor: '#26162E',
  },
  speaking: {
    label: 'Asha is Speaking',
    hint: 'Tap orb anytime to interrupt (Barge-In)',
    ringColor: 'rgba(16, 185, 129, 0.22)',
    coreColor: '#6B2D5C',
  },
};

export function HeroVoiceOrb({
  status,
  meteringLevel = 0,
  onPress,
  disabled = false,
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

  return (
    <View className="items-center justify-center py-3">
      <Pressable
        onPress={onPress}
        disabled={disabled}
        accessibilityRole="button"
        accessibilityLabel={meta.label}
        className="items-center justify-center"
        style={{ width: 206, height: 206 }}
      >
        <Animated.View
          style={[
            outerStyle,
            {
              position: 'absolute',
              width: 196,
              height: 196,
              borderRadius: 98,
              backgroundColor: meta.ringColor,
            },
          ]}
        />
        <Animated.View
          style={[
            midStyle,
            {
              position: 'absolute',
              width: 158,
              height: 158,
              borderRadius: 79,
              backgroundColor:
                status === 'listening'
                  ? 'rgba(239, 68, 68, 0.14)'
                  : status === 'speaking'
                  ? 'rgba(16, 185, 129, 0.16)'
                  : 'rgba(107, 45, 92, 0.14)',
              borderWidth: 1.5,
              borderColor:
                status === 'listening'
                  ? 'rgba(239, 68, 68, 0.45)'
                  : status === 'speaking'
                  ? 'rgba(16, 185, 129, 0.5)'
                  : 'rgba(107, 45, 92, 0.28)',
            },
          ]}
        />
        <Animated.View
          style={[
            coreStyle,
            {
              width: 122,
              height: 122,
              borderRadius: 61,
              backgroundColor: meta.coreColor,
              alignItems: 'center',
              justifyContent: 'center',
              shadowColor: '#1A0F1F',
              shadowOpacity: 0.28,
              shadowOffset: { width: 0, height: 10 },
              shadowRadius: 18,
              elevation: 8,
            },
          ]}
        >
          {status === 'listening' ? (
            <Square size={34} color="#FFFFFF" fill="#FFFFFF" />
          ) : status === 'thinking' ? (
            <Loader2 size={38} color="#E8D5C4" />
          ) : status === 'speaking' ? (
            <Volume2 size={38} color="#FFFFFF" />
          ) : (
            <Mic size={40} color="#FAF8F5" />
          )}
        </Animated.View>
      </Pressable>

      <Text className="mt-3 text-base font-bold text-noir tracking-tight">
        {meta.label}
      </Text>
      <Text className="mt-0.5 text-xs text-mauve text-center px-6">
        {meta.hint}
      </Text>
    </View>
  );
}
