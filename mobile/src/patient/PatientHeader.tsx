import React, { useState } from 'react';
import { Pressable, View } from 'react-native';
import { router } from 'expo-router';
import {
  Bell,
  CalendarClock,
  CreditCard,
  FileText,
  Volume2,
  VolumeX,
  X,
  type LucideIcon,
} from 'lucide-react-native';
import { useShallow } from 'zustand/react/shallow';

import { CallPanel } from '@/components/CallPanel';
import { EmergencyBanner } from '@/components/EmergencyBanner';
import { AppHeader } from '@/components/Screen';
import { WakingUpBanner } from '@/components/WakingUpBanner';
import { useAuthStore } from '@/store/useAuthStore';
import { Badge, Button, CONTENT, Chips, Empty, IconButton, Sheet, Text, statusTone } from '@/ui/kit';

import { usePatientStore } from './PatientSession';
import { usePatientSession } from './context';
import { useFeed, type FeedCategory } from './feed';

const ICONS: Record<FeedCategory, LucideIcon> = {
  lab: FileText,
  billing: CreditCard,
  appointment: CalendarClock,
  general: Bell,
};

const FILTERS = [
  { id: 'all', label: 'All Updates' },
  { id: 'lab', label: 'Lab Reports' },
  { id: 'billing', label: 'Billing' },
  { id: 'appointment', label: 'Appointments' },
] as const;

export function PatientHeader() {
  const session = usePatientSession();
  const feed = useFeed();
  const speaking = useAuthStore((s) => s.voiceRepliesEnabled);
  const [open, setOpen] = useState(false);

  return (
    <>
      <AppHeader>
        <IconButton
          dark
          icon={speaking ? Volume2 : VolumeX}
          label={speaking ? "Mute Asha's voice" : "Unmute Asha's voice"}
          onPress={() => session.setVoiceReplies(!speaking)}
        />
        <IconButton dark icon={Bell} label="Notifications" badge={feed.length} onPress={() => setOpen(true)} />
      </AppHeader>
      <UpdatesSheet open={open} onClose={() => setOpen(false)} />
    </>
  );
}

/** Calls, emergencies and connection notices: pinned on every patient tab. */
export function PatientBanners({ compact = false }: { compact?: boolean }) {
  const session = usePatientSession();
  const { call, incoming, escalated } = usePatientStore(
    useShallow((s) => ({ call: s.call, incoming: s.incoming, escalated: s.escalated }))
  );
  const waking = useAuthStore((s) => s.backendWaking);
  const hasCall = Boolean(incoming || call.phase !== 'idle' || call.notice);
  if (!hasCall && !escalated && !waking) return null;
  return (
    <View className={`${CONTENT} gap-3 px-4 pt-3`}>
      {hasCall ? (
        <CallPanel
          call={call}
          actions={{
            endCall: () => session.endCall(),
            toggleCallMute: () => session.toggleCallMute(),
            setCallSpeaker: (on) => session.setCallSpeaker(on),
            dismissCall: () => session.dismissCall(),
          }}
          incoming={
            incoming && {
              staffName: incoming.staffName,
              onAnswer: () => void session.answerCall(),
              onDecline: () => session.declineCall(),
            }
          }
        />
      ) : null}
      {escalated ? <EmergencyBanner compact={compact} /> : null}
      <WakingUpBanner />
    </View>
  );
}

function UpdatesSheet({ open, onClose }: { open: boolean; onClose: () => void }) {
  const session = usePatientSession();
  const feed = useFeed();
  const [filter, setFilter] = useState<(typeof FILTERS)[number]['id']>('all');
  const shown = filter === 'all' ? feed : feed.filter((i) => i.category === filter);

  return (
    <Sheet
      open={open}
      onClose={onClose}
      title="Notifications"
      subtitle={feed.length ? `${feed.length} updates` : undefined}
      footer={
        feed.length ? (
          <Button
            label="Clear All"
            tone="ghost"
            className="flex-1"
            onPress={() => {
              session.dismissUpdates(feed.map((i) => i.id));
              onClose();
            }}
          />
        ) : null
      }
    >
      <Chips options={FILTERS} value={filter} onChange={setFilter} />
      {shown.length === 0 ? (
        <Empty text="No updates yet. New lab reports, bills and appointment confirmations appear here." />
      ) : (
        <View className="gap-2">
          {shown.map((item) => {
            const Icon = ICONS[item.category];
            return (
              <View
                key={item.id}
                className="flex-row items-start gap-2 rounded-xl border border-mauve/15 bg-ivory p-3"
              >
                <Pressable
                  accessibilityRole="button"
                  onPress={() => {
                    onClose();
                    router.navigate(
                      item.category === 'lab' || item.category === 'billing'
                        ? '/(patient)/records'
                        : '/(patient)/appointments'
                    );
                  }}
                  className="flex-1 flex-row gap-3 active:opacity-70"
                >
                  <View className="mt-0.5">
                    <Icon size={16} color="#4C324B" />
                  </View>
                  <View className="flex-1 gap-1">
                    <Text className="font-semibold text-[14px]">{item.title}</Text>
                    <Text numberOfLines={3} className="text-[13px] leading-5 text-mauve-text">
                      {item.detail}
                    </Text>
                    <View className="mt-1 flex-row items-center gap-2">
                      <Badge label={item.badge} tone={statusTone(item.badge)} />
                      <Text className="font-mono text-[11px] text-mauve-text">{item.time}</Text>
                    </View>
                  </View>
                </Pressable>
                <Pressable
                  onPress={() => session.dismissUpdates([item.id])}
                  hitSlop={12}
                  accessibilityRole="button"
                  accessibilityLabel={`Dismiss ${item.title}`}
                >
                  <X size={16} color="#765A72" />
                </Pressable>
              </View>
            );
          })}
        </View>
      )}
    </Sheet>
  );
}
