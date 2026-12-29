import React, { useState } from 'react';
import { View } from 'react-native';
import { AudioLines, CheckCircle2, LogOut, PhoneCall } from 'lucide-react-native';
import Constants from 'expo-constants';

import { Page, PageTitle } from '@/components/Screen';
import { EMERGENCY_CONTACTS } from '@/constants/theme';
import { dial } from '@/lib';
import { PatientBanners, PatientHeader } from '@/patient/PatientHeader';
import { usePatientStore } from '@/patient/PatientSession';
import { VoicePicker } from '@/patient/VoicePicker';
import { usePatientSession, useSummary } from '@/patient/context';
import { LANGUAGES } from '@/patient/strings';
import { useAuthStore } from '@/store/useAuthStore';
import { Badge, Button, Card, CardHeader, QueryState, Segmented, Text } from '@/ui/kit';

const LANGUAGE_NAMES: Record<string, string> = { en: 'English', hi: 'Hindi', kn: 'Kannada' };

export default function ProfileScreen() {
  const session = usePatientSession();
  const query = useSummary();
  const { user, preferredLanguage, voiceRepliesEnabled, clearSession } = useAuthStore();
  const config = usePatientStore((s) => s.config);
  const [pickVoice, setPickVoice] = useState(false);
  const p = query.data?.patient;

  return (
    <>
      <Page
        header={<PatientHeader />}
        banner={<PatientBanners />}
        refreshing={query.isRefetching}
        onRefresh={() => void query.refetch()}
      >
        <PageTitle kicker="My account" title={user?.full_name ?? 'Profile'} />

        <Card>
          <CardHeader
            icon={CheckCircle2}
            tone="#2E7D5B"
            title="Verified profile"
            right={<Badge label={user?.patient_id ?? 'Linked'} tone="success" />}
          />
          <QueryState query={query}>
            <Row label="Phone" value={p?.phone} />
            <Row label="Date of birth" value={p?.dob} />
            <Row label="Email" value={user?.email} />
            <Row
              label="Preferred language"
              value={p?.preferred_language ? (LANGUAGE_NAMES[p.preferred_language] ?? p.preferred_language) : null}
            />
            <Row label="Insurance" value={p?.insurance_tpa} />
            <Row label="Allergies" value={p?.allergies || 'None reported'} />
            <Row
              label="Emergency contact"
              value={[p?.emergency_contact_name, p?.emergency_contact_phone].filter(Boolean).join(' · ')}
            />
          </QueryState>
        </Card>

        <Card className="gap-4">
          <CardHeader icon={AudioLines} title="Talking to Asha" />
          <View>
            <Text className="mb-2 font-medium text-[13px]">Conversation language</Text>
            <Segmented
              label="Conversation language"
              options={LANGUAGES}
              value={preferredLanguage}
              onChange={(id) => void session.setLanguage(id)}
            />
          </View>
          <View>
            <Text className="mb-2 font-medium text-[13px]">Spoken replies</Text>
            <Segmented
              label="Spoken replies"
              options={[
                { id: 'on', label: 'On' },
                { id: 'off', label: 'Off' },
              ]}
              value={voiceRepliesEnabled ? 'on' : 'off'}
              onChange={(id) => session.setVoiceReplies(id === 'on')}
            />
          </View>
          {config?.gemini_live_configured ? (
            <Button label="Choose Asha's voice" tone="ghost" onPress={() => setPickVoice(true)} />
          ) : null}
        </Card>

        <Card className="gap-2">
          <CardHeader icon={PhoneCall} tone="#D9383A" title="Emergency help" />
          <Button
            label={`Ambulance ${EMERGENCY_CONTACTS.ambulance}`}
            tone="danger"
            icon={PhoneCall}
            onPress={() => dial(EMERGENCY_CONTACTS.ambulance)}
          />
          <Button
            label={`Hospital ${EMERGENCY_CONTACTS.hospitalHelpline}`}
            tone="ghost"
            icon={PhoneCall}
            onPress={() => dial(EMERGENCY_CONTACTS.hospitalHelpline)}
          />
        </Card>

        <Button label="Sign Out" icon={LogOut} tone="ghost" onPress={() => void clearSession()} />
        <Text className="text-center font-mono text-[12px] text-mauve-text">
          Cove {Constants.expoConfig?.version}
        </Text>
      </Page>
      <VoicePicker open={pickVoice} onClose={() => setPickVoice(false)} />
    </>
  );
}

function Row({ label, value }: { label: string; value?: string | null }) {
  if (!value) return null;
  return (
    <View className="flex-row items-start justify-between gap-4 py-2">
      <Text className="text-[14px] text-mauve-text">{label}</Text>
      <Text selectable className="flex-1 text-right font-medium text-[14px]">
        {value}
      </Text>
    </View>
  );
}
