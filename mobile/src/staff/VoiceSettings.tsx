import React, { useEffect, useState } from 'react';
import { Pressable, View } from 'react-native';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';

import { coveApi } from '@/api/client';
import { errorText } from '@/lib';
import { speak, stopSpeaking } from '@/live/speech';
import type { VoiceConfig } from '@/types/api';
import { Button, Field, Notice, QueryState, Segmented, Sheet, Text, tapFeedback } from '@/ui/kit';

const PROVIDERS = [
  { id: 'auto', label: 'Auto' },
  { id: 'sarvam', label: 'Sarvam AI' },
  { id: 'elevenlabs', label: 'ElevenLabs' },
] as const;
type Provider = (typeof PROVIDERS)[number]['id'];

export function VoiceSettings({ onClose }: { onClose: () => void }) {
  const query = useQuery({ queryKey: ['voice-config'], queryFn: coveApi.voiceConfig });
  if (!query.data) {
    return (
      <Sheet open onClose={onClose} title="Voice settings">
        <QueryState query={query}>{null}</QueryState>
      </Sheet>
    );
  }
  return <Form config={query.data} onClose={onClose} />;
}

function Form({ config, onClose }: { config: VoiceConfig; onClose: () => void }) {
  const queries = useQueryClient();
  const mode = config.voice_provider_mode;
  const [provider, setProvider] = useState<Provider>(
    mode === 'sarvam' || mode === 'elevenlabs' ? mode : 'auto'
  );
  const [speaker, setSpeaker] = useState(config.sarvam_speaker ?? '');
  const [voice, setVoice] = useState(config.voice_id);
  const [apiKey, setApiKey] = useState('');
  const [testing, setTesting] = useState(false);
  useEffect(() => () => stopSpeaking(), []);

  const save = useMutation({
    mutationFn: () =>
      coveApi.updateVoiceConfig({
        provider,
        voice_id: voice,
        sarvam_speaker: speaker,
        ...(apiKey.trim() ? { api_key: apiKey.trim() } : {}),
      }),
    onSuccess: (next) => {
      queries.setQueryData(['voice-config'], next);
      setApiKey('');
    },
  });

  const test = async () => {
    setTesting(true);
    const english = provider === 'elevenlabs';
    const name = config.assistant_name ?? 'Asha';
    await speak(
      english
        ? `Namaste! I am ${name} from ArogyaCare Front Desk. How may I assist you today?`
        : `नमस्ते, मैं ${name} हूँ। मैं आपकी क्या मदद करूँ?`,
      english ? 'en' : 'hi'
    );
    setTesting(false);
  };

  return (
    <Sheet
      open
      onClose={onClose}
      title="Voice settings"
      subtitle={`Sarvam ${config.sarvam_configured ? 'configured' : 'not set'} · ElevenLabs ${
        config.elevenlabs_configured ? 'configured' : 'not set'
      }`}
      footer={
        <>
          <Button label="Test Voice" tone="ghost" className="flex-1" busy={testing} onPress={() => void test()} />
          <Button label="Save" className="flex-1" busy={save.isPending} onPress={() => save.mutate()} />
        </>
      }
    >
      <View>
        <Text className="mb-2 font-medium text-[13px]">Provider</Text>
        <Segmented label="Voice provider" options={PROVIDERS} value={provider} onChange={setProvider} />
      </View>
      {provider !== 'elevenlabs' && config.sarvam_speakers?.length ? (
        <Options
          label="Sarvam speaker (Hindi and multilingual)"
          options={config.sarvam_speakers.map((s) => ({ id: s.speaker, label: s.name }))}
          value={speaker}
          onChange={setSpeaker}
        />
      ) : null}
      {provider !== 'sarvam' && config.presets?.length ? (
        <Options
          label="ElevenLabs voice"
          options={config.presets.map((p) => ({ id: p.voice_id, label: p.name }))}
          value={voice}
          onChange={setVoice}
        />
      ) : null}
      <Field
        label="ElevenLabs API key"
        value={apiKey}
        onChangeText={setApiKey}
        secureTextEntry
        autoCapitalize="none"
        autoCorrect={false}
        placeholder={config.elevenlabs_configured ? 'Leave blank to keep the current key' : 'sk_…'}
      />
      <Text className="text-[13px] leading-5 text-mauve-text">
        Test Voice uses the settings saved on the server. Without a provider you will hear this
        phone&apos;s own voice.
      </Text>
      {save.isSuccess ? <Notice tone="success" text="Voice settings saved." /> : null}
      {save.error ? <Notice tone="error" text={errorText(save.error)} /> : null}
    </Sheet>
  );
}

function Options({
  label,
  options,
  value,
  onChange,
}: {
  label: string;
  options: { id: string; label: string }[];
  value: string;
  onChange: (id: string) => void;
}) {
  return (
    <View>
      <Text className="mb-2 font-medium text-[13px]">{label}</Text>
      <View className="flex-row flex-wrap gap-2">
        {options.map((o) => {
          const on = o.id === value;
          return (
            <Pressable
              key={o.id}
              onPress={() => {
                tapFeedback();
                onChange(o.id);
              }}
              accessibilityRole="radio"
              accessibilityState={{ checked: on }}
              className={`min-h-[40px] justify-center rounded-full border px-3.5 ${
                on ? 'border-plum bg-plum' : 'border-mauve/30 bg-ivory'
              }`}
            >
              <Text className={`font-medium text-[13px] ${on ? 'text-ivory' : ''}`}>{o.label}</Text>
            </Pressable>
          );
        })}
      </View>
    </View>
  );
}
