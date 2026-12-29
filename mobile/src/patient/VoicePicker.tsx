import React from 'react';
import { Pressable, View } from 'react-native';
import { Check } from 'lucide-react-native';

import { Sheet, Text, tapFeedback } from '@/ui/kit';

import { usePatientStore } from './PatientSession';
import { usePatientSession } from './context';

export function VoicePicker({ open, onClose }: { open: boolean; onClose: () => void }) {
  const session = usePatientSession();
  const voices = usePatientStore((s) => s.config?.gemini_live_voices) ?? [];
  const selected = usePatientStore((s) => s.liveVoice);
  return (
    <Sheet open={open} onClose={onClose} title="Asha's voice" subtitle="Takes effect on her next sentence.">
      <View accessibilityRole="radiogroup" className="gap-2">
        {voices.map((v) => {
          const on = v.voice_id === selected;
          return (
            <Pressable
              key={v.voice_id}
              accessibilityRole="radio"
              accessibilityState={{ checked: on }}
              onPress={() => {
                tapFeedback();
                void session.setLiveVoice(v.voice_id);
                onClose();
              }}
              className={`min-h-[52px] flex-row items-center justify-between rounded-xl border px-4 active:opacity-70 ${
                on ? 'border-plum bg-plum/10' : 'border-mauve/20 bg-ivory'
              }`}
            >
              <Text className={`flex-1 text-[15px] ${on ? 'font-semibold' : ''}`}>{v.name}</Text>
              {on ? <Check size={18} color="#4C324B" /> : null}
            </Pressable>
          );
        })}
      </View>
    </Sheet>
  );
}
