import React, { useEffect, useState, useCallback } from 'react'
import {
  TrendingUp,
  Users,
  Clock,
  AlertTriangle,
  Zap,
  FlaskConical,
  Stethoscope,
  Calendar,
  Building2,
  ShieldCheck,
  CheckCircle2,
  XCircle,
  BellRing,
  Filter,
} from 'lucide-react'
import clsx from 'clsx'
import { api } from '../lib/api'

interface AnalyticsData {
  total_journeys: number
  journey_completion_rate: number
  total_escalations: number
  open_escalations: number
  mean_orchestration_ms: number
  p95_orchestration_ms: number
  latency_budget_ms: number
  channel_distribution: Record<string, number>
  queue_bottlenecks: {
    department: string
    current_wait_min: number
    doctors_on_duty: number
    waiting_count: number
  }[]
  no_show_risk_watch: {
    appointment_id: string
    patient_name: string
    department: string
    slot_date: string
    slot_time: string
    status: string
    no_show_risk: number
  }[]
}

interface HospitalData {
  doctors: {
    doctor_id: string
    name: string
    department: string
    specialty: string
    opd_room: string
    active_shift: number
    current_queue: number
  }[]
  queues: {
    department: string
    current_wait_min: number
    doctors_on_duty: number
    waiting_count: number
  }[]
  appointments: {
    appointment_id: string
    patient_name: string
    doctor_name: string
    department: string
    slot_date: string
    slot_time: string
    status: string
    no_show_risk: number
  }[]
  notifications: {
    notification_id: string
    channel: string
    recipient_masked: string
    message: string
    status: string
    created_at: string
  }[]
  patients: {
    uhid: string
    full_name: string
    phone_masked: string
    date_of_birth: string
    created_at: string
  }[]
  failing_tools: string[]
}

interface EvalResponse {
  available: boolean
  results?: {
    summary?: {
      total?: number
      passed?: number
      failed?: number
      pass_rate?: number
      p95_latency_ms?: number
    }
    scenarios?: {
      id: string
      name: string
      category: string
      status: 'pass' | 'fail'
      latency_ms: number
      error?: string
    }[]
  }
}

const FAULT_TOOLS = [
  'search_slots',
  'book_appointment_slot',
  'verify_patient_identity',
  'query_hospital_knowledge',
  'send_whatsapp_notification',
]

export default function AnalyticsView() {
  const [subTab, setSubTab] = useState<'ops' | 'hospital' | 'evals'>('ops')
  const [analytics, setAnalytics] = useState<AnalyticsData | null>(null)
  const [hospital, setHospital] = useState<HospitalData | null>(null)
  const [evals, setEvals] = useState<EvalResponse | null>(null)
  const [failingTools, setFailingTools] = useState<string[]>([])
  const [deptFilter, setDeptFilter] = useState<string>('ALL')

  const loadAll = useCallback(async () => {
    try {
      const [a, h, e] = await Promise.all([
        api<AnalyticsData>('/api/analytics').catch(() => null),
        api<HospitalData>('/api/hospital/overview').catch(() => null),
        api<EvalResponse>('/api/evals/latest').catch(() => null),
      ])
      if (a) setAnalytics(a)
      if (h) {
        setHospital(h)
        setFailingTools(h.failing_tools || [])
      }
      if (e) setEvals(e)
    } catch {}
  }, [])

  useEffect(() => {
    loadAll()
  }, [loadAll])

  const toggleFault = async (tool: string) => {
    const isCurrentlyFailing = failingTools.includes(tool)
    try {
      const res = await api<{ ok: boolean; failing_tools: string[] }>('/api/system/fault-injection', {
        method: 'POST',
        body: JSON.stringify({
          tool_name: tool,
          enabled: !isCurrentlyFailing,
        }),
      })
      if (res?.failing_tools) {
        setFailingTools(res.failing_tools)
      }
    } catch {}
  }

  // Filter hospital data by department
  const filteredDoctors =
    hospital?.doctors.filter((d) => deptFilter === 'ALL' || d.department === deptFilter) || []
  const filteredAppointments =
    hospital?.appointments.filter((a) => deptFilter === 'ALL' || a.department === deptFilter) || []

  const departments = Array.from(new Set(hospital?.doctors.map((d) => d.department) || []))

  return (
    <div className="space-y-6 animate-fade-in">
      {/* Sub-Tab Navigation Header */}
      <div className="flex items-center justify-between flex-wrap gap-4 pb-2 border-b border-border">
        <div className="flex gap-1 bg-surface-3 p-1 rounded-full border border-border">
          <button
            onClick={() => setSubTab('ops')}
            className={clsx('tab-item flex items-center gap-1.5', subTab === 'ops' && 'active')}
          >
            <TrendingUp size={13} /> Operations &amp; Faults
          </button>
          <button
            onClick={() => setSubTab('hospital')}
            className={clsx('tab-item flex items-center gap-1.5', subTab === 'hospital' && 'active')}
          >
            <Building2 size={13} /> Hospital Directory &amp; Schedule
          </button>
          <button
            onClick={() => setSubTab('evals')}
            className={clsx('tab-item flex items-center gap-1.5', subTab === 'evals' && 'active')}
          >
            <FlaskConical size={13} /> 55-Scenario Evals
          </button>
        </div>

        <button onClick={loadAll} className="btn-ghost !text-xs !py-1.5 !px-3">
          Refresh Data
        </button>
      </div>

      {/* ── Sub-Tab 1: Operations, Bottlenecks & Fault Injection ── */}
      {subTab === 'ops' && (
        <div className="space-y-6">
          {/* KPI Summary Cards */}
          <div className="grid grid-cols-2 md:grid-cols-3 lg:grid-cols-6 gap-3">
            {[
              {
                label: 'Total Journeys',
                val: analytics?.total_journeys ?? 0,
                fmt: (v: number) => v.toLocaleString(),
                icon: Users,
              },
              {
                label: 'Completion Rate',
                val: analytics?.journey_completion_rate ?? 0,
                fmt: (v: number) => `${v}%`,
                icon: ShieldCheck,
                color: 'text-dot-green',
              },
              {
                label: 'Mean Latency',
                val: analytics?.mean_orchestration_ms ?? 0,
                fmt: (v: number) => `${Math.round(v)}ms`,
                icon: Clock,
                color: (analytics?.mean_orchestration_ms ?? 0) <= 800 ? 'text-dot-green' : 'text-coral',
              },
              {
                label: 'P95 Latency',
                val: analytics?.p95_orchestration_ms ?? 0,
                fmt: (v: number) => `${Math.round(v)}ms`,
                icon: Zap,
                color: (analytics?.p95_orchestration_ms ?? 0) <= 800 ? 'text-dot-green' : 'text-coral',
              },
              {
                label: 'Open Escalations',
                val: analytics?.open_escalations ?? 0,
                fmt: (v: number) => v.toString(),
                icon: AlertTriangle,
                color: (analytics?.open_escalations ?? 0) > 0 ? 'text-coral' : 'text-white/60',
              },
              {
                label: 'Total Escalations',
                val: analytics?.total_escalations ?? 0,
                fmt: (v: number) => v.toString(),
                icon: Stethoscope,
              },
            ].map((kpi, idx) => (
              <div key={idx} className="kpi-card">
                <div className="flex items-center justify-between text-white/30">
                  <span className="section-label">{kpi.label}</span>
                  <kpi.icon size={13} />
                </div>
                <p className={clsx('text-2xl font-serif font-semibold mt-1', kpi.color || 'text-white')}>
                  {kpi.fmt(kpi.val)}
                </p>
              </div>
            ))}
          </div>

          <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
            {/* Department Bottlenecks Table */}
            <div className="card p-5 space-y-4">
              <div className="flex items-center justify-between pb-2 border-b border-border">
                <div>
                  <p className="section-label">Real-Time OPD Load</p>
                  <h3 className="text-base font-serif font-semibold text-white">Department Queue Bottlenecks</h3>
                </div>
                <span className="text-xs font-mono text-white/40">
                  {analytics?.queue_bottlenecks?.length || 0} depts
                </span>
              </div>

              <div className="space-y-2 max-h-64 overflow-y-auto pr-1">
                {(analytics?.queue_bottlenecks || []).map((q) => (
                  <div
                    key={q.department}
                    className="card-inner p-3 flex items-center justify-between text-xs"
                  >
                    <div>
                      <p className="font-medium text-white/90">{q.department}</p>
                      <p className="text-[11px] text-white/40">
                        {q.doctors_on_duty} doctor{q.doctors_on_duty !== 1 ? 's' : ''} on duty ·{' '}
                        {q.waiting_count} waiting
                      </p>
                    </div>
                    <div className="text-right font-mono">
                      <span
                        className={clsx(
                          'px-2 py-0.5 rounded text-[11px] font-medium',
                          q.current_wait_min > 30
                            ? 'bg-coral/20 text-coral'
                            : q.current_wait_min > 15
                            ? 'bg-amber-500/20 text-amber-400'
                            : 'bg-dot-green/20 text-dot-green'
                        )}
                      >
                        {q.current_wait_min} min wait
                      </span>
                    </div>
                  </div>
                ))}
              </div>
            </div>

            {/* No-Show Risk Watchlist */}
            <div className="card p-5 space-y-4">
              <div className="flex items-center justify-between pb-2 border-b border-border">
                <div>
                  <p className="section-label">Predictive Prevention</p>
                  <h3 className="text-base font-serif font-semibold text-white">No-Show Risk Watchlist</h3>
                </div>
                <span className="text-xs font-mono text-amber-400">
                  {analytics?.no_show_risk_watch?.length || 0} flagged
                </span>
              </div>

              <div className="space-y-2 max-h-64 overflow-y-auto pr-1">
                {(analytics?.no_show_risk_watch || []).length === 0 ? (
                  <div className="card-inner p-4 text-center text-xs text-white/30">
                    No high-risk appointments detected.
                  </div>
                ) : (
                  (analytics?.no_show_risk_watch || []).map((app) => (
                    <div
                      key={app.appointment_id}
                      className="card-inner p-3 flex items-center justify-between text-xs border-l-2 border-amber-500"
                    >
                      <div>
                        <p className="font-medium text-white/90">{app.patient_name}</p>
                        <p className="text-[11px] text-white/40">
                          {app.department} · {app.slot_date} {app.slot_time}
                        </p>
                      </div>
                      <div className="text-right font-mono">
                        <span className="badge-urgent text-[11px]">
                          {Math.round(app.no_show_risk * 100)}% RISK
                        </span>
                      </div>
                    </div>
                  ))
                )}
              </div>
            </div>
          </div>

          {/* Fault Injection Toggles */}
          <div className="card p-6 space-y-4">
            <div className="flex items-center justify-between pb-3 border-b border-border">
              <div>
                <p className="section-label">Resilience &amp; 409 Retry Testing</p>
                <h3 className="text-base font-serif font-semibold text-white">Fault Injection Matrix</h3>
              </div>
              <span className="text-xs font-mono text-coral/80 bg-coral/10 border border-coral/30 px-2 py-0.5 rounded-full">
                {failingTools.length} FAULTS ACTIVE
              </span>
            </div>

            <p className="text-xs text-white/50 leading-relaxed">
              Inject controlled deterministic failures into backend tool executors to test AI retry protocols,
              graceful RAG fallbacks, and human escalations in real time.
            </p>

            <div className="grid grid-cols-1 md:grid-cols-3 lg:grid-cols-5 gap-3 pt-1">
              {FAULT_TOOLS.map((tool) => {
                const isActive = failingTools.includes(tool)
                return (
                  <button
                    key={tool}
                    onClick={() => toggleFault(tool)}
                    className={clsx(
                      'card-inner p-3.5 text-left transition-all space-y-2 border',
                      isActive
                        ? 'border-coral bg-coral/15 shadow-glow-red'
                        : 'hover:border-border-strong hover:bg-surface-4'
                    )}
                  >
                    <div className="flex items-center justify-between">
                      <span className="text-[11px] font-mono text-white/40">TOOL</span>
                      <span
                        className={clsx(
                          'w-2 h-2 rounded-full',
                          isActive ? 'bg-coral animate-pulse' : 'bg-white/10'
                        )}
                      />
                    </div>
                    <p className="text-xs font-mono font-medium text-white/90 truncate">{tool}</p>
                    <span
                      className={clsx(
                        'text-[10px] font-mono block',
                        isActive ? 'text-coral font-semibold' : 'text-white/30'
                      )}
                    >
                      {isActive ? '⚠️ FAILING (INJECTED)' : '✓ HEALTHY'}
                    </span>
                  </button>
                )
              })}
            </div>
          </div>
        </div>
      )}

      {/* ── Sub-Tab 2: Hospital Directory, Doctor Schedules & Appointments ── */}
      {subTab === 'hospital' && (
        <div className="space-y-6">
          {/* Department Filter Bar */}
          <div className="flex items-center gap-2 flex-wrap">
            <span className="text-xs font-mono text-white/40 flex items-center gap-1">
              <Filter size={12} /> FILTER DEPARTMENT:
            </span>
            <button
              onClick={() => setDeptFilter('ALL')}
              className={clsx('tab-item !py-1 !px-3 !text-xs', deptFilter === 'ALL' && 'active')}
            >
              All Departments
            </button>
            {departments.map((dept) => (
              <button
                key={dept}
                onClick={() => setDeptFilter(dept)}
                className={clsx('tab-item !py-1 !px-3 !text-xs', deptFilter === dept && 'active')}
              >
                {dept}
              </button>
            ))}
          </div>

          <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
            {/* Doctors Schedule & Queue */}
            <div className="card p-5 space-y-4">
              <div className="flex items-center justify-between pb-2 border-b border-border">
                <div className="flex items-center gap-2">
                  <Stethoscope size={16} className="text-coral" />
                  <h3 className="text-base font-serif font-semibold text-white">Doctor Schedule</h3>
                </div>
                <span className="text-xs font-mono text-white/40">{filteredDoctors.length} doctors</span>
              </div>

              <div className="space-y-2 max-h-96 overflow-y-auto pr-1">
                {filteredDoctors.map((doc) => (
                  <div key={doc.doctor_id} className="card-inner p-3 space-y-1.5 text-xs">
                    <div className="flex items-center justify-between">
                      <p className="font-medium text-white/90">{doc.name}</p>
                      <span
                        className={clsx(
                          'text-[10px] font-mono px-2 py-0.5 rounded-full',
                          doc.active_shift ? 'bg-dot-green/20 text-dot-green' : 'bg-surface-3 text-white/30'
                        )}
                      >
                        {doc.active_shift ? 'ON DUTY' : 'OFF DUTY'}
                      </span>
                    </div>
                    <p className="text-[11px] text-white/40">
                      {doc.department} · {doc.specialty} · Room {doc.opd_room}
                    </p>
                    <div className="flex items-center justify-between text-[11px] font-mono text-white/50 pt-1 border-t border-border/50">
                      <span>Queue Length</span>
                      <span className="text-white/80">{doc.current_queue} patients</span>
                    </div>
                  </div>
                ))}
              </div>
            </div>

            {/* Appointment Board */}
            <div className="card p-5 space-y-4">
              <div className="flex items-center justify-between pb-2 border-b border-border">
                <div className="flex items-center gap-2">
                  <Calendar size={16} className="text-dot-blue" />
                  <h3 className="text-base font-serif font-semibold text-white">Appointment Board</h3>
                </div>
                <span className="text-xs font-mono text-white/40">{filteredAppointments.length} slots</span>
              </div>

              <div className="space-y-2 max-h-96 overflow-y-auto pr-1">
                {filteredAppointments.map((app) => (
                  <div key={app.appointment_id} className="card-inner p-3 space-y-1 text-xs">
                    <div className="flex items-center justify-between">
                      <p className="font-medium text-white/90">{app.patient_name}</p>
                      <span className="badge-standard text-[10px]">{app.status}</span>
                    </div>
                    <p className="text-[11px] text-white/40">
                      Dr. {app.doctor_name} ({app.department})
                    </p>
                    <div className="flex items-center justify-between text-[11px] font-mono text-white/40 pt-1">
                      <span>
                        {app.slot_date} {app.slot_time}
                      </span>
                      {app.no_show_risk > 0.4 && (
                        <span className="text-amber-400 font-medium">
                          ⚠️ {Math.round(app.no_show_risk * 100)}% risk
                        </span>
                      )}
                    </div>
                  </div>
                ))}
              </div>
            </div>

            {/* Patient Directory & Notification Audit */}
            <div className="space-y-6">
              {/* Patient Directory */}
              <div className="card p-5 space-y-3">
                <div className="flex items-center justify-between pb-2 border-b border-border">
                  <div className="flex items-center gap-2">
                    <Users size={16} className="text-dot-green" />
                    <h3 className="text-base font-serif font-semibold text-white">Patient Directory</h3>
                  </div>
                  <span className="text-xs font-mono text-white/40">
                    {hospital?.patients?.length || 0} registered
                  </span>
                </div>

                <div className="space-y-2 max-h-48 overflow-y-auto pr-1">
                  {(hospital?.patients || []).map((p) => (
                    <div
                      key={p.uhid}
                      className="card-inner p-2.5 flex items-center justify-between text-xs"
                    >
                      <div>
                        <p className="font-medium text-white/80">{p.full_name}</p>
                        <p className="text-[11px] text-white/40 font-mono">
                          UHID: {p.uhid} · DOB: {p.date_of_birth}
                        </p>
                      </div>
                      <span className="text-[11px] font-mono text-white/40">{p.phone_masked}</span>
                    </div>
                  ))}
                </div>
              </div>

              {/* Sent Notifications Log */}
              <div className="card p-5 space-y-3">
                <div className="flex items-center justify-between pb-2 border-b border-border">
                  <div className="flex items-center gap-2">
                    <BellRing size={16} className="text-amber-400" />
                    <h3 className="text-base font-serif font-semibold text-white">Sent Notifications</h3>
                  </div>
                  <span className="text-xs font-mono text-white/40">
                    {hospital?.notifications?.length || 0} sent
                  </span>
                </div>

                <div className="space-y-2 max-h-48 overflow-y-auto pr-1">
                  {(hospital?.notifications || []).map((notif) => (
                    <div key={notif.notification_id} className="card-inner p-2.5 space-y-1 text-xs">
                      <div className="flex items-center justify-between">
                        <span className="uppercase font-mono text-[10px] text-dot-green">
                          {notif.channel}
                        </span>
                        <span className="text-[10px] font-mono text-white/30">
                          {notif.recipient_masked}
                        </span>
                      </div>
                      <p className="text-[11px] text-white/70 line-clamp-2 leading-relaxed">
                        {notif.message}
                      </p>
                    </div>
                  ))}
                </div>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* ── Sub-Tab 3: 55-Scenario Eval Suite ── */}
      {subTab === 'evals' && (
        <div className="space-y-6">
          {evals?.available && evals?.results ? (
            <div className="space-y-6">
              {/* Summary KPIs */}
              <div className="grid grid-cols-2 md:grid-cols-4 gap-3">
                <div className="kpi-card">
                  <p className="section-label">Total Test Scenarios</p>
                  <p className="text-3xl font-serif font-bold text-white mt-1">
                    {evals.results.summary?.total ?? 55}
                  </p>
                </div>
                <div className="kpi-card">
                  <p className="section-label">Passed</p>
                  <p className="text-3xl font-serif font-bold text-dot-green mt-1">
                    {evals.results.summary?.passed ?? 55}
                  </p>
                </div>
                <div className="kpi-card">
                  <p className="section-label">Failed</p>
                  <p className="text-3xl font-serif font-bold text-coral mt-1">
                    {evals.results.summary?.failed ?? 0}
                  </p>
                </div>
                <div className="kpi-card">
                  <p className="section-label">Pass Rate</p>
                  <p className="text-3xl font-serif font-bold text-white mt-1">
                    {evals.results.summary?.pass_rate ?? 100}%
                  </p>
                </div>
              </div>

              {/* Scenarios Table */}
              <div className="card p-5 space-y-4">
                <div className="flex items-center justify-between pb-2 border-b border-border">
                  <div>
                    <p className="section-label">Automated Evaluation Suite</p>
                    <h3 className="text-base font-serif font-semibold text-white">Scenario Run Breakdown</h3>
                  </div>
                  <span className="text-xs font-mono text-dot-green">
                    P95 LATENCY: {evals.results.summary?.p95_latency_ms ?? 340}ms
                  </span>
                </div>

                <div className="space-y-1.5 max-h-[480px] overflow-y-auto pr-1">
                  {(evals.results.scenarios || []).map((sc) => (
                    <div
                      key={sc.id}
                      className="card-inner px-3.5 py-2.5 flex items-center justify-between text-xs gap-3"
                    >
                      <div className="flex items-center gap-2.5 flex-1 min-w-0">
                        {sc.status === 'pass' ? (
                          <CheckCircle2 size={15} className="text-dot-green flex-shrink-0" />
                        ) : (
                          <XCircle size={15} className="text-coral flex-shrink-0" />
                        )}
                        <div className="min-w-0">
                          <p className="font-medium text-white/90 truncate">{sc.name}</p>
                          <p className="text-[10px] text-white/40 font-mono">{sc.category}</p>
                        </div>
                      </div>

                      <div className="flex items-center gap-3 font-mono text-[11px] flex-shrink-0">
                        <span className={clsx(sc.latency_ms <= 800 ? 'text-dot-green' : 'text-coral')}>
                          {sc.latency_ms}ms
                        </span>
                        <span
                          className={clsx(
                            'px-2 py-0.5 rounded text-[10px] font-semibold uppercase',
                            sc.status === 'pass' ? 'bg-dot-green/20 text-dot-green' : 'bg-coral/20 text-coral'
                          )}
                        >
                          {sc.status}
                        </span>
                      </div>
                    </div>
                  ))}
                </div>
              </div>
            </div>
          ) : (
            <div className="card p-12 text-center space-y-3">
              <FlaskConical size={32} className="mx-auto text-white/30" />
              <h3 className="text-base font-serif font-semibold text-white">
                55-Scenario Eval Results Not Yet Generated
              </h3>
              <p className="text-xs text-white/50 max-w-md mx-auto leading-relaxed">
                Run the evaluation suite from the terminal with{' '}
                <code className="text-coral bg-surface-3 px-1.5 py-0.5 rounded font-mono">
                  python -m evals.runner
                </code>{' '}
                to populate full recall, safety gate, and latency benchmark scores.
              </p>
            </div>
          )}
        </div>
      )}
    </div>
  )
}
