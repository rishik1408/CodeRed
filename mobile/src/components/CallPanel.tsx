import React, { useEffect, useState } from 'react';
import { View } from 'react-native';
import { Ear, Mic, MicOff, Phone, PhoneOff, Volume2, X } from 'lucide-react-native';

import { duration } from '@/lib';
import type { CallState } from '@/rtc/RtcCall';
import { Button, IconButton, Notice, Text } from '@/ui/kit';

interface CallActions {
  endCall(): void;
  toggleCallMute(): void;
  setCallSpeaker(on: boolean): void;
  dismissCall(): void;
}

function useSeconds(since: number | null): number {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    if (since == null) return;
    const id = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(id);
  }, [since]);
  return since == null ? 0 : Math.max(0, (now - since) / 1000);
}

/** The ongoing or ringing staff-to-patient call, shown above every tab. */
export function CallPanel({
  call,
  actions,
  incoming,
}: {
  call: CallState;
  actions: CallActions;
  incoming?: { staffName: string; onAnswer: () => void; onDecline: () => void } | null;
}) {
  const seconds = useSeconds(call.connectedAt);

  if (call.phase === 'idle') {
    if (incoming) {
      return (
        <Shell dot="bg-warning">
          <Text className="font-display text-base text-ivory">
            Incoming call from {incoming.staffName}
          </Text>
          <Text className="mt-0.5 text-[13px] leading-5 text-sand">
            The hospital care team wants to speak with you now.
          </Text>
          <View className="mt-3 flex-row gap-2">
            <Button
              label="Answer Call"
              icon={Phone}
              tone="success"
              onPress={incoming.onAnswer}
              className="flex-1"
            />
            <Button label="Decline" icon={PhoneOff} tone="glass" onPress={incoming.onDecline} />
          </View>
        </Shell>
      );
    }
    return call.notice ? (
      <Notice tone="info" text={call.notice} onClose={() => actions.dismissCall()} />
    ) : null;
  }

  if (call.phase === 'error') {
    return (
      <Shell dot="bg-alert">
        <View className="flex-row items-center gap-3">
          <Text className="flex-1 text-[14px] leading-5 text-ivory">
            {call.error ?? 'The call could not connect.'}
          </Text>
          <IconButton icon={X} label="Dismiss" dark onPress={() => actions.dismissCall()} />
        </View>
      </Shell>
    );
  }

  const title = {
    calling: `Ringing ${call.peerName}…`,
    connecting: 'Connecting live audio…',
    reconnecting: 'Reconnecting…',
    connected: `On call with ${call.peerName}`,
  }[call.phase];
  const onSpeaker = call.route === 'speaker';

  return (
    <Shell dot={call.phase === 'connected' ? 'bg-success' : 'bg-warning'}>
      <Text accessibilityLiveRegion="polite" className="font-display text-base text-ivory">
        {title}
      </Text>
      <Text className="mt-0.5 font-mono text-[12px] text-sand">
        {call.connectedAt
          ? `${duration(seconds)}${call.relayed ? ' · via hospital server' : ''}`
          : (call.journeyId ?? '')}
      </Text>
      <View className="-ml-6 mt-3 flex-row gap-1.5">
        <Button
          label={call.muted ? 'Unmute' : 'Mute'}
          icon={call.muted ? Mic : MicOff}
          tone={call.muted ? 'sand' : 'glass'}
          size="sm"
          className="grow"
          onPress={() => actions.toggleCallMute()}
        />
        <Button
          label={onSpeaker ? 'Earpiece' : 'Speaker'}
          icon={onSpeaker ? Ear : Volume2}
          tone="glass"
          size="sm"
          className="grow"
          onPress={() => actions.setCallSpeaker(!onSpeaker)}
        />
        <Button
          label="End Call"
          icon={PhoneOff}
          tone="danger"
          size="sm"
          className="grow"
          onPress={() => actions.endCall()}
        />
      </View>
    </Shell>
  );
}

function Shell({ dot, children }: { dot: string; children: React.ReactNode }) {
  return (
    <View className="flex-row gap-3 rounded-2xl border-2 border-sand/70 bg-noir p-4">
      <View className={`mt-1.5 h-3 w-3 rounded-full ${dot}`} />
      <View className="flex-1">{children}</View>
    </View>
  );
}
