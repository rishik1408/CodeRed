import React, { useEffect, useState } from 'react';
import { Pressable, ScrollView, Text, TextInput, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { Database, LogOut, Server, ShieldCheck } from 'lucide-react-native';
import { DEFAULT_BACKEND_URL, fetchMyPatientSummary } from '../../api/client';
import type { PatientSummaryResponse } from '../../api/types';
import { CoveHeaderBar } from '../../components/CoveHeaderBar';
import { useAuthStore } from '../../store/useAuthStore';

export default function PatientProfileScreen() {
  const { user, backendUrl, health, updateBackendUrl, logout } = useAuthStore();
  const [summary, setSummary] = useState<PatientSummaryResponse | null>(null);
  const [serverInput, setServerInput] = useState(backendUrl);
  const [savedNotice, setSavedNotice] = useState<string | null>(null);

  useEffect(() => {
    setServerInput(backendUrl);
    fetchMyPatientSummary()
      .then(setSummary)
      .catch(() => {});
  }, [backendUrl]);

  const handleSaveBackend = async () => {
    await updateBackendUrl(serverInput);
    setSavedNotice('Backend & database connection updated.');
    setTimeout(() => setSavedNotice(null), 3000);
  };

  return (
    <SafeAreaView className="flex-1 bg-cove-ivory" edges={['top']}>
      <CoveHeaderBar subtitle="Profile" />

      <ScrollView contentContainerStyle={{ padding: 16, paddingBottom: 36, gap: 16 }}>
        {/* Identity Card */}
        <View className="bg-white rounded-3xl p-5 border border-cove-sand shadow-sm">
          <View className="flex-row items-center justify-between mb-2">
            <Text className="text-lg font-bold text-cove-noir">
              {summary?.patient?.full_name || user?.full_name}
            </Text>
            <View className="px-2.5 py-1 rounded-full bg-emerald-50 border border-emerald-200 flex-row items-center gap-1">
              <ShieldCheck size={12} color="#10B981" />
              <Text className="text-[10px] font-bold text-emerald-800">
                {summary?.patient?.patient_id || user?.patient_id || 'VERIFIED'}
              </Text>
            </View>
          </View>
          <Text className="text-xs text-cove-mauve mb-1">Email: {user?.email}</Text>
          <Text className="text-xs text-cove-mauve mb-1">
            Phone: {summary?.patient?.phone || user?.phone || '—'}
          </Text>
          <Text className="text-xs text-cove-mauve">
            Insurance / TPA: {summary?.patient?.insurance_tpa || 'Self-Pay'}
          </Text>
        </View>

        {/* Backend & Database Config */}
        <View className="bg-white rounded-3xl p-5 border border-cove-sand">
          <View className="flex-row items-center gap-2 mb-2">
            <Server size={16} color="#5C4752" />
            <Text className="text-sm font-bold text-cove-noir">
              Database &amp; Backend Server
            </Text>
          </View>
          <View className="flex-row items-center gap-2 mb-3">
            <Database size={13} color="#10B981" />
            <Text className="text-xs text-cove-mauve">
              Connected: {health?.hospital || 'ArogyaCare'} ({health?.database || 'offline'})
            </Text>
          </View>

          <TextInput
            value={serverInput}
            onChangeText={setServerInput}
            autoCapitalize="none"
            autoCorrect={false}
            className="bg-cove-ivory border border-cove-sand rounded-xl px-3.5 py-2.5 text-xs text-cove-noir mb-2.5"
          />

          <View className="flex-row gap-2 mb-3">
            <Pressable
              onPress={() => setServerInput(DEFAULT_BACKEND_URL)}
              className="px-3 py-1.5 rounded-lg bg-cove-warm border border-cove-sand"
            >
              <Text className="text-[11px] font-semibold text-cove-plum">Cloud Render</Text>
            </Pressable>
            <Pressable
              onPress={() => setServerInput('http://localhost:8000')}
              className="px-3 py-1.5 rounded-lg bg-cove-warm border border-cove-sand"
            >
              <Text className="text-[11px] font-semibold text-cove-plum">Localhost :8000</Text>
            </Pressable>
          </View>

          {savedNotice && (
            <Text className="text-xs text-emerald-700 font-semibold mb-2">{savedNotice}</Text>
          )}

          <Pressable
            onPress={handleSaveBackend}
            className="bg-cove-plum rounded-2xl py-3 items-center"
          >
            <Text className="text-xs font-bold text-cove-ivory">Save &amp; Reconnect</Text>
          </Pressable>
        </View>

        <Pressable
          onPress={() => void logout()}
          className="bg-red-50 border border-red-200 rounded-2xl py-3.5 flex-row items-center justify-center gap-2"
        >
          <LogOut size={16} color="#E5484D" />
          <Text className="text-sm font-bold text-red-700">Sign Out of Cove</Text>
        </Pressable>
      </ScrollView>
    </SafeAreaView>
  );
}
