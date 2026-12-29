import React, { useState } from 'react';
import { Pressable, View } from 'react-native';
import { ChevronDown, type LucideIcon } from 'lucide-react-native';

import { dayAndTime, words } from '@/lib';
import type { AuditLog, ConversationTurn } from '@/types/api';
import { Badge, Card, Empty, Kicker, Text, statusTone } from '@/ui/kit';

type Tone = 'plain' | 'alert' | 'warning' | 'success';
const KPI: Record<Tone, [string, string]> = {
  plain: ['border-mauve/20 bg-white', 'text-noir'],
  alert: ['border-alert/30 bg-alert/10', 'text-alert'],
  warning: ['border-warning/30 bg-warning/10', 'text-warning-text'],
  success: ['border-mauve/20 bg-white', 'text-success'],
};

export function KpiGrid({
  items,
}: {
  items: { label: string; value: string | number | undefined; tone?: Tone }[];
}) {
  return (
    <View className="flex-row flex-wrap gap-3">
      {items.map((k) => {
        const [box, text] = KPI[k.tone ?? 'plain'];
        return (
          <View key={k.label} className={`min-w-[46%] flex-1 rounded-xl border p-3.5 ${box}`}>
            <Kicker className={k.tone && k.tone !== 'success' ? text : ''}>{k.label}</Kicker>
            <Text className={`mt-1 font-display-bold text-2xl ${text}`}>{k.value ?? '–'}</Text>
          </View>
        );
      })}
    </View>
  );
}

export function Section({
  icon: Icon,
  title,
  count,
  children,
  startOpen = false,
}: {
  icon: LucideIcon;
  title: string;
  count: number;
  children: React.ReactNode;
  startOpen?: boolean;
}) {
  const [open, setOpen] = useState(startOpen);
  return (
    <Card className="p-0">
      <Pressable
        onPress={() => setOpen((v) => !v)}
        accessibilityRole="button"
        accessibilityState={{ expanded: open }}
        className="min-h-[52px] flex-row items-center gap-2.5 px-4 active:opacity-70"
      >
        <Icon size={17} color="#4C324B" />
        <Text className="flex-1 font-semibold text-[14px]">
          {title} ({count})
        </Text>
        <View style={{ transform: [{ rotate: open ? '180deg' : '0deg' }] }}>
          <ChevronDown size={18} color="#765A72" />
        </View>
      </Pressable>
      {open ? <View className="gap-2 border-t border-mauve/15 p-3">{children}</View> : null}
    </Card>
  );
}

export function Item({ children }: { children: React.ReactNode }) {
  return <View className="gap-1 rounded-xl border border-mauve/15 bg-ivory p-3">{children}</View>;
}

export function AuditList({ logs, limit = 30 }: { logs: AuditLog[]; limit?: number }) {
  const [shown, setShown] = useState(limit);
  if (!logs.length) return <Empty text="No audit events recorded yet." />;
  return (
    <View className="gap-2">
      {logs.slice(0, shown).map((log) => (
        <Item key={log.audit_id}>
          <View className="flex-row items-start justify-between gap-2">
            <Text className="flex-1 font-mono-semibold text-[12px] text-plum">{log.event_type}</Text>
            <Badge
              label={log.severity}
              tone={
                log.severity === 'CRITICAL' ? 'urgent' : log.severity === 'WARNING' ? 'warning' : 'neutral'
              }
            />
          </View>
          <Text selectable numberOfLines={6} className="font-mono text-[12px] leading-[18px]">
            {log.details_json}
          </Text>
          <Text className="font-mono text-[11px] text-mauve-text">
            {log.actor} · {dayAndTime(log.created_at)}
          </Text>
        </Item>
      ))}
      {logs.length > shown ? (
        <Pressable
          onPress={() => setShown((n) => n + limit)}
          accessibilityRole="button"
          className="min-h-[44px] items-center justify-center"
        >
          <Text className="font-semibold text-[14px] text-plum">Show more</Text>
        </Pressable>
      ) : null}
    </View>
  );
}

function latency(turn: ConversationTurn): string {
  try {
    const ms = (JSON.parse(turn.latency_json || '{}') as { total_ms?: number }).total_ms;
    return typeof ms === 'number' && ms > 0 ? ` · ${Math.round(ms)}ms` : '';
  } catch {
    return '';
  }
}

export function Transcript({ turns }: { turns: ConversationTurn[] }) {
  if (!turns.length) {
    return <Empty text="No conversation yet. Voice, chat and Telegram turns appear here live." />;
  }
  return (
    <View className="gap-2.5">
      {turns.map((t) => {
        const patient = t.speaker === 'patient';
        return (
          <View
            key={t.turn_id}
            className={`max-w-[90%] rounded-2xl p-3 ${
              patient ? 'self-end bg-plum' : 'self-start border border-mauve/25 bg-ivory'
            }`}
          >
            <Text className={`mb-1 font-mono text-[11px] ${patient ? 'text-sand' : 'text-mauve-text'}`}>
              {patient ? 'Patient' : 'Asha'} · {t.channel} ({t.language}){latency(t)} · {dayAndTime(t.created_at)}
            </Text>
            <Text selectable className={`text-[14px] leading-5 ${patient ? 'text-ivory' : ''}`}>
              {t.masked_text}
            </Text>
          </View>
        );
      })}
    </View>
  );
}

export function StatusBadge({ status }: { status: string }) {
  return <Badge label={words(status)} tone={statusTone(status)} />;
}
