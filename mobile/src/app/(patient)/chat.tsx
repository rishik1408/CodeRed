import React, { useMemo, useRef, useState } from 'react';
import { FlatList, KeyboardAvoidingView, Linking, Pressable, ScrollView, View } from 'react-native';
import { ArrowUp, ExternalLink, RotateCcw, Zap } from 'lucide-react-native';
import { useShallow } from 'zustand/react/shallow';

import { HexGridBackdrop } from '@/components/HexGridBackdrop';
import { TELEGRAM_BOT_URL } from '@/constants/theme';
import { clock } from '@/lib';
import { PatientBanners, PatientHeader } from '@/patient/PatientHeader';
import {
  usePatientStore,
  type ChatMessage,
  type TelegramMessage,
} from '@/patient/PatientSession';
import { usePatientSession } from '@/patient/context';
import { QUICK_ASKS } from '@/patient/strings';
import { Button, CONTENT, Empty, Segmented, Text, TextInput, tapFeedback } from '@/ui/kit';

export default function ChatScreen() {
  const session = usePatientSession();
  const [tab, setTab] = useState<'asha' | 'telegram'>('asha');
  const [draft, setDraft] = useState('');
  const { messages, telegram, thinking, reading } = usePatientStore(
    useShallow((s) => ({
      messages: s.messages,
      telegram: s.telegram,
      thinking: s.thinking,
      reading: s.readingAloud,
    }))
  );
  const onTelegram = tab === 'telegram';

  const send = () => {
    const text = draft.trim();
    if (!text || thinking) return;
    tapFeedback();
    setDraft('');
    void session.sendText(text, onTelegram ? 'whatsapp' : 'voice');
  };

  return (
    <View className="flex-1 bg-ivory">
      <HexGridBackdrop />
      <PatientHeader />
      <PatientBanners compact />
      <View className={`${CONTENT} px-4 pt-3`}>
        <Segmented
          label="Conversation"
          value={tab}
          onChange={setTab}
          options={[
            { id: 'asha', label: 'Text Chat' },
            { id: 'telegram', label: `Telegram (${telegram.length})` },
          ]}
        />
      </View>
      <KeyboardAvoidingView behavior="padding" className="flex-1">
        <View className={`${CONTENT} flex-1 px-4`}>
          {onTelegram ? <TelegramList items={telegram} /> : <AshaList items={messages} thinking={thinking} />}
          {!onTelegram && messages.length <= 1 ? (
            <ScrollView
              horizontal
              showsHorizontalScrollIndicator={false}
              className="-mx-4 mb-2 grow-0"
              contentContainerClassName="gap-2 px-4"
              keyboardShouldPersistTaps="handled"
            >
              {QUICK_ASKS.map((ask) => (
                <Button
                  key={ask.label}
                  size="sm"
                  tone="ghost"
                  label={ask.label}
                  disabled={thinking}
                  onPress={() => void session.sendText(ask.text)}
                />
              ))}
            </ScrollView>
          ) : null}
          {reading ? (
            <Button
              size="sm"
              tone="danger"
              icon={Zap}
              label="Stop reading aloud"
              className="mb-2 self-center"
              onPress={() => session.interrupt()}
            />
          ) : null}
          <View className="mb-3 flex-row items-end gap-2 rounded-3xl border border-mauve/30 bg-white p-1.5 pl-4">
            <TextInput
              value={draft}
              onChangeText={setDraft}
              multiline
              maxLength={1000}
              accessibilityLabel={onTelegram ? 'Telegram reply' : 'Message to Asha'}
              placeholder={onTelegram ? 'Reply on Telegram…' : 'Type to Asha…'}
              className="max-h-[120px] min-h-[40px] flex-1 py-2.5"
            />
            <Pressable
              onPress={send}
              disabled={!draft.trim() || thinking}
              accessibilityRole="button"
              accessibilityLabel="Send"
              className={`h-10 w-10 items-center justify-center rounded-full ${
                onTelegram ? 'bg-telegram' : 'bg-noir'
              } ${!draft.trim() || thinking ? 'opacity-40' : ''}`}
            >
              <ArrowUp size={19} color="#FFFFFF" />
            </Pressable>
          </View>
        </View>
      </KeyboardAvoidingView>
    </View>
  );
}

/** Newest message last, held at the bottom while the reader is there. */
function useReversed<T>(items: T[]) {
  return useMemo(() => [...items].reverse(), [items]);
}

function AshaList({ items, thinking }: { items: ChatMessage[]; thinking: boolean }) {
  const list = useRef<FlatList<ChatMessage>>(null);
  return (
    <FlatList
      ref={list}
      inverted
      data={useReversed(items)}
      keyExtractor={(m) => m.id}
      className="flex-1"
      contentContainerClassName="gap-2.5 py-3"
      keyboardShouldPersistTaps="handled"
      renderItem={({ item }) => <Bubble message={item} />}
      ListHeaderComponent={
        thinking ? (
          <View className="self-start rounded-2xl border border-mauve/20 bg-white px-4 py-3">
            <Text accessibilityLiveRegion="polite" className="text-[14px] text-mauve-text">
              Asha is working on it…
            </Text>
          </View>
        ) : undefined
      }
    />
  );
}

function Bubble({ message }: { message: ChatMessage }) {
  const session = usePatientSession();
  if (message.from === 'system') {
    return (
      <View
        className={`self-center rounded-xl border px-3 py-2 ${
          message.urgent ? 'border-alert/35 bg-alert/10' : 'border-mauve/25 bg-ivory-dark'
        }`}
      >
        <Text className={`text-center text-[13px] leading-5 ${message.urgent ? 'text-alert' : 'text-plum'}`}>
          {message.text}
        </Text>
      </View>
    );
  }
  const mine = message.from === 'you';
  return (
    <View className={`max-w-[86%] ${mine ? 'items-end self-end' : 'items-start self-start'}`}>
      <View
        className={`rounded-2xl px-4 py-3 ${
          mine
            ? 'rounded-br-md bg-plum'
            : message.urgent
              ? 'rounded-bl-md border border-alert/45 bg-white'
              : 'rounded-bl-md border border-mauve/20 bg-white'
        }`}
      >
        <Text selectable className={`text-[15px] leading-[22px] ${mine ? 'text-ivory' : ''}`}>
          {message.text}
        </Text>
      </View>
      {message.failed ? (
        <Pressable
          onPress={() => void session.retry(message.id)}
          hitSlop={8}
          accessibilityRole="button"
          className="mt-1 flex-row items-center gap-1.5 py-1"
        >
          <RotateCcw size={13} color="#D9383A" />
          <Text className="font-medium text-[13px] text-alert">Not sent. Tap to try again.</Text>
        </Pressable>
      ) : (
        <Text className="mt-1 px-1 font-mono text-[11px] text-mauve-text">
          {mine ? '' : 'Asha · '}
          {message.telegram ? 'Telegram · ' : ''}
          {clock(message.at)}
        </Text>
      )}
    </View>
  );
}

function TelegramList({ items }: { items: TelegramMessage[] }) {
  const reversed = useReversed(items);
  return (
    <View className="my-3 flex-1 overflow-hidden rounded-2xl border border-mauve/20 bg-[#eef4f8]">
      <Pressable
        onPress={() => void Linking.openURL(TELEGRAM_BOT_URL).catch(() => undefined)}
        accessibilityRole="link"
        className="min-h-[48px] flex-row items-center justify-between gap-2 border-b border-telegram/25 bg-telegram/10 px-4 active:opacity-70"
      >
        <Text className="shrink font-medium text-[13px]">Synced with Telegram Bot</Text>
        <View className="flex-row items-center gap-1.5">
          <Text className="font-mono-semibold text-[12px] text-[#12648f]">Open bot</Text>
          <ExternalLink size={14} color="#12648f" />
        </View>
      </Pressable>
      {items.length === 0 ? (
        <Empty text="Confirmations and reminders that Asha sends you appear here. Messages you write here join the same conversation." />
      ) : (
        <FlatList
          inverted
          data={reversed}
          keyExtractor={(m) => m.id}
          contentContainerClassName="gap-2 p-3"
          renderItem={({ item }) => (
            <View
              className={`max-w-[88%] rounded-2xl px-3.5 py-2.5 ${
                item.from === 'you' ? 'self-end bg-[#1779ab]' : 'self-start bg-white'
              }`}
            >
              <Text selectable className={`text-[14px] leading-5 ${item.from === 'you' ? 'text-white' : ''}`}>
                {item.text}
              </Text>
              <Text
                className={`mt-1 text-right font-mono text-[11px] ${
                  item.from === 'you' ? 'text-white' : 'text-mauve-text'
                }`}
              >
                {clock(item.at)}
              </Text>
            </View>
          )}
        />
      )}
    </View>
  );
}
