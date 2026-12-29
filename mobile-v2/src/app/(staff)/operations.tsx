import React, { useCallback, useEffect, useState } from 'react';
import {
  ActivityIndicator,
  Pressable,
  RefreshControl,
  ScrollView,
  Switch,
  Text,
  View,
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import {
  Activity,
  Database,
  Play,
  RefreshCw,
  ShieldCheck,
  Wrench,
} from 'lucide-react-native';
import {
  createJourney,
  fetchAnalytics,
  fetchAuditLogs,
  fetchDemoScenarios,
  fetchHospitalOverview,
  fetchLatestEvals,
  fetchMedicoreStatus,
  sendJourneyTurn,
  syncMedicore,
  toggleFaultInjection,
} from '../../api/client';
import type { AnalyticsPayload, AuditLog, DemoScenario } from '../../api/types';
import { CoveHeaderBar } from '../../components/CoveHeaderBar';

export default function StaffOperationsScreen() {
  const [analytics, setAnalytics] = useState<AnalyticsPayload | null>(null);
  const [overview, setOverview] = useState<Record<string, unknown> | null>(null);
  const [medicore, setMedicore] = useState<Record<string, unknown> | null>(null);
  const [evals, setEvals] = useState<Record<string, unknown> | null>(null);
  const [auditLogs, setAuditLogs] = useState<AuditLog[]>([]);
  const [scenarios, setScenarios] = useState<DemoScenario[]>([]);
  const [faults, setFaults] = useState<Record<string, boolean>>({
    book_appointment: false,
    lookup_patient: false,
  });
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [syncing, setSyncing] = useState(false);
  const [scenarioStatus, setScenarioStatus] = useState<string | null>(null);

  const loadAll = useCallback(async () => {
    try {
      const [an, ov, mc, ev, logs, sc] = await Promise.all([
        fetchAnalytics(),
        fetchHospitalOverview(),
        fetchMedicoreStatus().catch(() => null),
        fetchLatestEvals().catch(() => null),
        fetchAuditLogs(30).catch(() => ({ logs: [] })),
        fetchDemoScenarios().catch(() => ({ scenarios: [] })),
      ]);
      setAnalytics(an);
      setOverview(ov);
      setMedicore(mc);
      setEvals(ev);
      setAuditLogs(logs.logs || []);
      setScenarios(sc.scenarios || []);
    } catch {} finally {
      setLoading(false);
      setRefreshing(false);
    }
  }, []);

  useEffect(() => {
    void loadAll();
  }, [loadAll]);

  const handleSyncMedicore = async () => {
    setSyncing(true);
    try {
      await syncMedicore();
      await loadAll();
    } finally {
      setSyncing(false);
    }
  };

  const handleToggleFault = async (tool: string, val: boolean) => {
    setFaults((prev) => ({ ...prev, [tool]: val }));
    await toggleFaultInjection(tool, val).catch(() => {});
  };

  const handleRunScenario = async (sc: DemoScenario) => {
    setScenarioStatus(`Running "${sc.title}"…`);
    try {
      const created = await createJourney({
        channel: sc.channel || 'voice',
        language: sc.language || 'en',
      });
      const jid = created.journey_id;
      for (const turn of sc.turns) {
        await sendJourneyTurn(jid, {
          text: turn,
          channel: sc.channel || 'voice',
          language: sc.language || 'en',
        });
      }
      setScenarioStatus(`Completed "${sc.title}" (${jid.slice(0, 8)})`);
      await loadAll();
    } catch (err) {
      setScenarioStatus(err instanceof Error ? err.message : 'Scenario failed');
    }
  };

  const queues = (overview?.queues as { department: string; waiting_count?: number; avg_wait_min?: number }[]) || [];

  return (
    <SafeAreaView className="flex-1 bg-cove-ivory" edges={['top']}>
      <CoveHeaderBar subtitle="System" />

      <ScrollView
        refreshControl={
          <RefreshControl
            refreshing={refreshing}
            onRefresh={() => {
              setRefreshing(true);
              void loadAll();
            }}
          />
        }
        contentContainerStyle={{ padding: 16, paddingBottom: 36, gap: 16 }}
      >
        {loading ? (
          <View className="py-12 items-center">
            <ActivityIndicator size="large" color="#5C4752" />
          </View>
        ) : null}

        {/* KPI Cards */}
        <View className="flex-row flex-wrap gap-2.5">
          <View className="w-[48%] bg-white rounded-2xl p-3.5 border border-cove-sand">
            <Text className="text-[11px] font-bold text-cove-mauve uppercase">Journeys</Text>
            <Text className="text-2xl font-bold text-cove-noir mt-1">
              {analytics?.total_journeys ?? 0}
            </Text>
          </View>
          <View className="w-[48%] bg-white rounded-2xl p-3.5 border border-cove-sand">
            <Text className="text-[11px] font-bold text-cove-mauve uppercase">Open Escalations</Text>
            <Text className="text-2xl font-bold text-cove-alert mt-1">
              {analytics?.open_escalations ?? 0}
            </Text>
          </View>
          <View className="w-[48%] bg-white rounded-2xl p-3.5 border border-cove-sand">
            <Text className="text-[11px] font-bold text-cove-mauve uppercase">Mean Latency</Text>
            <Text className="text-2xl font-bold text-cove-plum mt-1">
              {Math.round(analytics?.mean_orchestration_ms ?? 0)}ms
            </Text>
          </View>
          <View className="w-[48%] bg-white rounded-2xl p-3.5 border border-cove-sand">
            <Text className="text-[11px] font-bold text-cove-mauve uppercase">Completion</Text>
            <Text className="text-2xl font-bold text-emerald-700 mt-1">
              {Math.round(analytics?.journey_completion_rate ?? 0)}%
            </Text>
          </View>
        </View>

        {/* MediCore HIS Integration */}
        <View className="bg-white rounded-2xl p-4 border border-cove-sand">
          <View className="flex-row items-center justify-between mb-2">
            <View className="flex-row items-center gap-2">
              <Database size={16} color="#5C4752" />
              <Text className="text-sm font-bold text-cove-noir">MediCore HIS Sync</Text>
            </View>
            <Pressable
              onPress={handleSyncMedicore}
              disabled={syncing}
              className="px-3 py-1.5 rounded-xl bg-cove-plum flex-row items-center gap-1.5"
            >
              <RefreshCw size={12} color="#FBF9F6" />
              <Text className="text-xs font-semibold text-cove-ivory">
                {syncing ? 'Syncing…' : 'Sync Now'}
              </Text>
            </Pressable>
          </View>
          <Text className="text-xs text-cove-mauve">
            Status: {String(medicore?.status || (medicore?.enabled ? 'Connected' : 'Local SQLite'))}
          </Text>
        </View>

        {/* OPD Queues */}
        {queues.length > 0 && (
          <View className="bg-white rounded-2xl p-4 border border-cove-sand">
            <View className="flex-row items-center gap-2 mb-2.5">
              <Activity size={16} color="#5C4752" />
              <Text className="text-sm font-bold text-cove-noir">OPD Department Queues</Text>
            </View>
            <View className="gap-2">
              {queues.slice(0, 6).map((q) => (
                <View
                  key={q.department}
                  className="flex-row items-center justify-between py-1.5 border-b border-cove-sand/50"
                >
                  <Text className="text-xs font-semibold text-cove-noir">{q.department}</Text>
                  <Text className="text-xs text-cove-mauve">
                    {q.waiting_count ?? 0} waiting · {q.avg_wait_min ?? 0}m avg
                  </Text>
                </View>
              ))}
            </View>
          </View>
        )}

        {/* Fault Injection Governance */}
        <View className="bg-white rounded-2xl p-4 border border-cove-sand">
          <View className="flex-row items-center gap-2 mb-2.5">
            <Wrench size={16} color="#5C4752" />
            <Text className="text-sm font-bold text-cove-noir">Resilience &amp; Fault Injection</Text>
          </View>
          {Object.keys(faults).map((tool) => (
            <View key={tool} className="flex-row items-center justify-between py-1.5">
              <Text className="text-xs font-mono text-cove-noir">{tool}</Text>
              <Switch
                value={faults[tool]}
                onValueChange={(v) => void handleToggleFault(tool, v)}
              />
            </View>
          ))}
        </View>

        {/* Evals & Demo Scenarios */}
        {evals && (
          <View className="bg-white rounded-2xl p-4 border border-cove-sand">
            <View className="flex-row items-center gap-2 mb-1">
              <ShieldCheck size={16} color="#10B981" />
              <Text className="text-sm font-bold text-cove-noir">Safety &amp; Routing Evals</Text>
            </View>
            <Text className="text-xs text-cove-mauve">
              Passed {String(evals.passed ?? '—')} / {String(evals.total ?? '—')} scenarios
            </Text>
          </View>
        )}

        {scenarios.length > 0 && (
          <View className="bg-white rounded-2xl p-4 border border-cove-sand">
            <Text className="text-sm font-bold text-cove-noir mb-2">
              Run End-to-End Demo Scenarios
            </Text>
            {scenarioStatus && (
              <Text className="text-xs text-emerald-700 font-medium mb-2">{scenarioStatus}</Text>
            )}
            <View className="gap-2">
              {scenarios.slice(0, 4).map((sc) => (
                <Pressable
                  key={sc.id}
                  onPress={() => void handleRunScenario(sc)}
                  className="p-3 rounded-xl bg-cove-warm border border-cove-sand flex-row items-center justify-between"
                >
                  <View className="flex-1 pr-2">
                    <Text className="text-xs font-bold text-cove-noir">{sc.title}</Text>
                    <Text className="text-[11px] text-cove-mauve" numberOfLines={1}>
                      {sc.subtitle}
                    </Text>
                  </View>
                  <Play size={15} color="#5C4752" />
                </Pressable>
              ))}
            </View>
          </View>
        )}

        {/* Audit Logs */}
        <View>
          <Text className="text-xs font-bold text-cove-plum uppercase tracking-wider mb-2">
            Recent Audit Logs ({auditLogs.length})
          </Text>
          <View className="gap-1.5">
            {auditLogs.slice(0, 12).map((log, i) => (
              <View
                key={`${log.audit_id ?? i}`}
                className="bg-white rounded-xl px-3 py-2 border border-cove-sand"
              >
                <Text className="text-[11px] font-bold text-cove-noir">
                  {log.action} · {log.severity}
                </Text>
                <Text className="text-[10px] text-cove-mauve">
                  {log.actor} · {log.created_at}
                </Text>
              </View>
            ))}
          </View>
        </View>
      </ScrollView>
    </SafeAreaView>
  );
}
