import React from 'react';
import { Pressable, Text, View } from 'react-native';
import { Mic, MicOff, PhoneCall, PhoneOff, Radio } from 'lucide-react-native';
import type { RtcCallState } from '../hooks/useWebRtcCall';

interface ActiveCallOverlayProps {
  callState: RtcCallState;
  peerLabel: string;
  journeyId?: string | null;
  isMuted: boolean;
  usingRelay?: boolean;
  errorMsg?: string | null;
  onToggleMute: () => void;
  onEndCall: () => void;
}

export function ActiveCallOverlay({
  callState,
  peerLabel,
  journeyId,
  isMuted,
  usingRelay,
  errorMsg,
  onToggleMute,
  onEndCall,
}: ActiveCallOverlayProps) {
  if (callState === 'idle') return null;

  const statusText =
    callState === 'calling'
      ? 'Ringing…'
      : callState === 'connecting'
      ? 'Connecting WebRTC audio…'
      : callState === 'connected'
      ? usingRelay
        ? 'Connected (PCM Relay)'
        : 'Connected · Live Audio'
      : errorMsg || 'Call Error';

  return (
    <View className="mx-4 mt-2 mb-1 rounded-2xl bg-cove-noir px-4 py-3 flex-row items-center justify-between border border-cove-plum/50 shadow-lg">
      <View className="flex-row items-center gap-3 flex-1 pr-2">
        <View
          className={`w-10 h-10 rounded-full items-center justify-center ${
            callState === 'connected'
              ? 'bg-emerald-500/20'
              : callState === 'error'
              ? 'bg-red-500/20'
              : 'bg-amber-500/20'
          }`}
        >
          {callState === 'connected' ? (
            <Radio size={18} color="#10B981" />
          ) : (
            <PhoneCall size={18} color={callState === 'error' ? '#E5484D' : '#F59E0B'} />
          )}
        </View>
        <View className="flex-1">
          <Text className="text-cove-ivory font-semibold text-sm" numberOfLines={1}>
            {peerLabel}
          </Text>
          <Text className="text-cove-sand/75 text-xs" numberOfLines={1}>
            {statusText} {journeyId ? `· ${journeyId.slice(0, 8)}` : ''}
          </Text>
        </View>
      </View>

      <View className="flex-row items-center gap-2">
        <Pressable
          onPress={onToggleMute}
          className={`w-10 h-10 rounded-full items-center justify-center ${
            isMuted ? 'bg-amber-500/30' : 'bg-cove-noir-subtle'
          }`}
        >
          {isMuted ? <MicOff size={18} color="#F59E0B" /> : <Mic size={18} color="#FBF9F6" />}
        </Pressable>
        <Pressable
          onPress={onEndCall}
          className="w-10 h-10 rounded-full bg-cove-alert items-center justify-center"
        >
          <PhoneOff size={18} color="#FFFFFF" />
        </Pressable>
      </View>
    </View>
  );
}
