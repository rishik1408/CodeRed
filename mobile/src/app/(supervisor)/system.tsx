import React, { useState } from 'react';
import {
  Alert,
  RefreshControl,
  ScrollView,
  Switch,
  Text,
  TextInput,
  View,
} from 'react-native';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import * as Haptics from 'expo-haptics';
import { AlertOctagon, Search, ShieldCheck } from 'lucide-react-native';
import { SafeAreaView } from 'react-native-safe-area-context';

import { coveApi } from '@/api/client';
import { FAULT_TOOLS } from '@/constants/theme';

export default function SupervisorSystemScreen() {
  const queryClient = useQueryClient();
  const [searchQuery, setSearchQuery] = useState('');
  const [togglingTool, setTogglingTool] = useState<string | null>(null);

  const hospitalQuery = useQuery({
    queryKey: ['hospital-overview'],
    queryFn: coveApi.hospitalOverview,
  });

  const auditQuery = useQuery({
    queryKey: ['audit-logs'],
    queryFn: () => coveApi.auditLogs(80),
  });

  const failingTools = new Set(hospitalQuery.data?.failing_tools || []);
  const logs = auditQuery.data?.audit_logs || [];

  const filteredLogs = logs.filter((l) => {
    const q = searchQuery.trim().toLowerCase();
    if (!q) return true;
    return (
      l.event_type.toLowerCase().includes(q) ||
      l.actor.toLowerCase().includes(q) ||
      l.details_json.toLowerCase().includes(q)
    );
  });

  const handleToggleFault = async (toolName: string, nextVal: boolean) => {
    setTogglingTool(toolName);
    try {
      await Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Medium);
      await coveApi.toggleFaultInjection(toolName, nextVal);
      await queryClient.invalidateQueries({ queryKey: ['hospital-overview'] });
      await queryClient.invalidateQueries({ queryKey: ['audit-logs'] });
    } catch (err) {
      Alert.alert('Fault Injection Error', err instanceof Error ? err.message : 'Failed');
    } finally {
      setTogglingTool(null);
    }
  };

  return (
    <SafeAreaView className="flex-1 bg-alabaster" edges={['top']}>
      <View className="px-5 pt-2 pb-3.5 bg-white border-b border-mauve/15">
        <Text className="text-xl font-bold text-noir tracking-tight">
          System Resilience &amp; Audit Trail
        </Text>
        <Text className="text-xs text-mauve mt-0.5">
          Chaos fault injection &amp; PII-redacted compliance logs
        </Text>
      </View>

      <ScrollView
        className="flex-1"
        contentContainerClassName="p-4 gap-5 pb-10"
        refreshControl={
          <RefreshControl
            refreshing={hospitalQuery.isRefetching || auditQuery.isRefetching}
            onRefresh={() => {
              void Promise.all([hospitalQuery.refetch(), auditQuery.refetch()]);
            }}
            tintColor="#6B2D5C"
          />
        }
      >
        {/* Active Fault Warning Banner */}
        {failingTools.size > 0 && (
          <View className="rounded-2xl bg-crimson p-4 flex-row items-center gap-3">
            <AlertOctagon size={22} color="#FFFFFF" />
            <View className="flex-1">
              <Text className="text-xs font-bold uppercase tracking-wider text-white">
                Fault Simulation Active ({failingTools.size})
              </Text>
              <Text className="text-xs text-white/90 mt-0.5">
                Simulated outage on: {Array.from(failingTools).join(', ')}
              </Text>
            </View>
          </View>
        )}

        {/* Fault Injection Toggles */}
        <View className="rounded-3xl bg-white border border-mauve/20 p-4 gap-3 shadow-sm">
          <Text className="text-xs font-bold uppercase tracking-wider text-plum px-1">
            Hospital Tool Fault Injection
          </Text>
          {FAULT_TOOLS.map((tool) => {
            const active = failingTools.has(tool.key);
            return (
              <View
                key={tool.key}
                className="flex-row items-center justify-between py-2 border-t border-mauve/15"
              >
                <View className="flex-1 pr-3">
                  <Text className="text-sm font-semibold text-noir">
                    {tool.label}
                  </Text>
                  <Text className="text-[11px] font-mono text-mauve">
                    {tool.key}
                  </Text>
                </View>
                <Switch
                  disabled={togglingTool === tool.key}
                  value={active}
                  onValueChange={(val) => void handleToggleFault(tool.key, val)}
                  trackColor={{ false: '#D1C4CD', true: '#EF4444' }}
                  thumbColor="#FFFFFF"
                />
              </View>
            );
          })}
        </View>

        {/* Searchable PII-Redacted Audit Trail */}
        <View className="gap-2.5">
          <View className="flex-row items-center justify-between px-1">
            <View className="flex-row items-center gap-1.5">
              <ShieldCheck size={14} color="#10B981" />
              <Text className="text-xs font-bold uppercase tracking-wider text-mauve">
                PII-Redacted Audit Trail ({filteredLogs.length})
              </Text>
            </View>
          </View>

          <View className="flex-row items-center bg-white border border-mauve/25 rounded-2xl px-3.5 py-2.5 gap-2">
            <Search size={15} color="#8A7385" />
            <TextInput
              value={searchQuery}
              onChangeText={setSearchQuery}
              placeholder="Search events, actors, masked details…"
              placeholderTextColor="#8A7385"
              className="flex-1 text-xs text-noir"
            />
          </View>

          {filteredLogs.map((log) => (
            <View
              key={log.audit_id}
              className="rounded-2xl bg-white border border-mauve/20 p-3.5"
            >
              <View className="flex-row items-center justify-between mb-1">
                <Text className="text-xs font-bold text-noir">
                  {log.event_type}
                </Text>
                <View
                  className={`px-2 py-0.5 rounded-full ${
                    log.severity === 'CRITICAL'
                      ? 'bg-red-50'
                      : log.severity === 'WARNING'
                      ? 'bg-amber-50'
                      : 'bg-ivory'
                  }`}
                >
                  <Text
                    className={`text-[10px] font-bold ${
                      log.severity === 'CRITICAL'
                        ? 'text-crimson'
                        : log.severity === 'WARNING'
                        ? 'text-amber-700'
                        : 'text-plum'
                    }`}
                  >
                    {log.severity}
                  </Text>
                </View>
              </View>
              <Text className="text-[11px] text-mauve">
                Actor: {log.actor}
                {log.journey_id ? ` · ${log.journey_id}` : ''}
              </Text>
              <Text className="mt-1 text-[11px] font-mono text-noir/80">
                {log.details_json}
              </Text>
            </View>
          ))}
        </View>
      </ScrollView>
    </SafeAreaView>
  );
}
