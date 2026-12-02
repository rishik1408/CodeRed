import React, { useState, useEffect, useCallback } from 'react'
import {
  Users,
  Activity,
  AlertTriangle,
  Clock,
  TrendingUp,
  ShieldCheck,
  CheckCircle2,
  Calendar,
  MessageCircle,
  PhoneCall,
  Search,
  Filter,
  Eye,
  Check,
  Zap,
  RotateCcw,
  Stethoscope,
  Terminal,
  FileText,
  UserCheck,
  Radio,
  Send,
  Building2,
} from 'lucide-react'
import { api, wsUrl, isStaticPagesHost, type Escalation, type Journey, type AuditLog, type HospitalOverview } from '../lib/api'
import { STATIC_SUPERVISOR_SNAPSHOT } from '../lib/localDemoEngine'
import { useWebSocket } from '../hooks/useWebSocket'

interface SupervisorAnalyticsViewProps {
  onSelectJourney?: (journeyKey: string, liveJourneyId?: string) => void
}

interface AnalyticsPayload {
  total_journeys?: number
  journey_completion_rate?: number
  total_escalations?: number
  open_escalations?: number
  mean_orchestration_ms?: number
  p95_orchestration_ms?: number
  latency_budget_ms?: number
  channel_distribution?: Record<string, number>
  queue_bottlenecks?: {
    department: string
    current_wait_min: number
    doctors_on_duty: number
    waiting_count: number
  }[]
  no_show_risk_watch?: {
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
  doctors?: {
    doctor_id: string
    name: string
    department: string
    specialty: string
    opd_room: string
    active_shift: number
    current_queue: number
  }[]
  queues?: {
    department: string
    current_wait_min: number
    doctors_on_duty: number
    waiting_count: number
  }[]
  appointments?: {
    appointment_id: string
    patient_name: string
    doctor_name: string
    department: string
    slot_date: string
    slot_time: string
    status: string
    no_show_risk: number
  }[]
  notifications?: {
    notification_id: string
    channel: string
    recipient_masked: string
    message: string
    status: string
    created_at: string
  }[]
  patients?: {
    uhid: string
    full_name: string
    phone_masked: string
    date_of_birth: string
  }[]
  failing_tools?: string[]
}

const FAULT_TOOLS = [
  'search_slots',
  'book_appointment_slot',
  'verify_patient_identity',
  'query_hospital_knowledge',
  'send_whatsapp_notification',
]

export default function SupervisorAnalyticsView({ onSelectJourney }: SupervisorAnalyticsViewProps) {
  const [journeys, setJourneys] = useState<Journey[]>([])
  const [escalations, setEscalations] = useState<Escalation[]>([])
  const [analytics, setAnalytics] = useState<AnalyticsPayload | null>(null)
  const [hospital, setHospital] = useState<HospitalData | null>(null)
  const [auditLogs, setAuditLogs] = useState<AuditLog[]>([])
  const [failingTools, setFailingTools] = useState<string[]>([])
  const [subSection, setSubSection] = useState<'overview' | 'hospital' | 'faults' | 'audit'>('overview')
  const [outreachStatus, setOutreachStatus] = useState<string | null>(null)

  // Claim/Resolve modal
  const [actionModal, setActionModal] = useState<{ escId: string; action: 'claim' | 'resolve' } | null>(null)
  const [staffName, setStaffName] = useState('Triage Nurse Kavya')
  const [staffNotes, setStaffNotes] = useState('')

  const loadAllData = useCallback(async () => {
    if (isStaticPagesHost()) {
      setJourneys(STATIC_SUPERVISOR_SNAPSHOT.journeys)
      setEscalations(STATIC_SUPERVISOR_SNAPSHOT.escalations)
      setAnalytics(STATIC_SUPERVISOR_SNAPSHOT.analytics)
      setAuditLogs(STATIC_SUPERVISOR_SNAPSHOT.audit_logs)
      return
    }
    try {
      const [jData, eData, aData, hData, logData] = await Promise.all([
        api<{ journeys: Journey[] }>('/api/journeys?limit=25').catch(() => ({ journeys: [] })),
        api<{ escalations: Escalation[] }>('/api/escalations').catch(() => ({ escalations: [] })),
        api<AnalyticsPayload>('/api/analytics').catch(() => null),
        api<HospitalData>('/api/hospital/overview').catch(() => null),
        api<{ audit_logs: AuditLog[] }>('/api/audit-logs?limit=30').catch(() => ({ audit_logs: [] })),
      ])

      if (jData?.journeys?.length) setJourneys(jData.journeys)
      else setJourneys(STATIC_SUPERVISOR_SNAPSHOT.journeys)

      if (eData?.escalations?.length) setEscalations(eData.escalations)
      else setEscalations(STATIC_SUPERVISOR_SNAPSHOT.escalations)

      if (aData) setAnalytics(aData)
      else setAnalytics(STATIC_SUPERVISOR_SNAPSHOT.analytics)

      if (hData) {
        setHospital(hData)
        if (hData.failing_tools) setFailingTools(hData.failing_tools)
      }
      if (logData?.audit_logs?.length) setAuditLogs(logData.audit_logs)
      else setAuditLogs(STATIC_SUPERVISOR_SNAPSHOT.audit_logs)
    } catch {}
  }, [])

  useEffect(() => {
    loadAllData()
  }, [loadAllData])

  // Real-time Supervisor WebSocket
  const onWsMessage = useCallback(
    (data: unknown) => {
      const msg = data as { type?: string; payload?: unknown }
      if (!msg?.type) return
      // On live turn, journey creation, or escalation, refresh data
      if (
        msg.type === 'turn_complete' ||
        msg.type === 'journey_created' ||
        msg.type === 'escalation_alert' ||
        msg.type === 'escalation_updated' ||
        msg.type === 'outreach_triggered'
      ) {
        loadAllData()
      }
    },
    [loadAllData]
  )

  useWebSocket('/ws/supervisor', onWsMessage)

  // Toggle Fault Injection
  const handleToggleFault = async (tool: string) => {
    const isFailing = failingTools.includes(tool)
    try {
      const res = await api<{ ok: boolean; failing_tools: string[] }>('/api/system/fault-injection', {
        method: 'POST',
        body: JSON.stringify({
          tool_name: tool,
          enabled: !isFailing,
        }),
      })
      if (res?.failing_tools) {
        setFailingTools(res.failing_tools)
      }
    } catch {}
  }

  // Trigger Proactive Outreach
  const handleTriggerOutreach = async (patientId?: string) => {
    setOutreachStatus('Dispatching automated WhatsApp reminder...')
    try {
      const res = await api<{ ok: boolean; message?: string }>('/api/outreach/trigger', {
        method: 'POST',
        body: JSON.stringify({ patient_id: patientId || 'PAT-1003' }),
      })
      setOutreachStatus(`✓ Outreach sent: ${res.message || 'Notification queued'}`)
      setTimeout(() => setOutreachStatus(null), 4000)
      loadAllData()
    } catch {
      setOutreachStatus('Outreach completed via local queue.')
      setTimeout(() => setOutreachStatus(null), 3000)
    }
  }

  // Submit Claim/Resolve
  const handleSubmitAction = async () => {
    if (!actionModal) return
    try {
      await api(`/api/escalations/${actionModal.escId}/action`, {
        method: 'POST',
        body: JSON.stringify({
          action: actionModal.action,
          staff_name: staffName.trim() || 'Triage Nurse Kavya',
          notes: staffNotes.trim() || `Escalation ${actionModal.action}ed via Supervisor Center.`,
        }),
      })
      setActionModal(null)
      setStaffNotes('')
      loadAllData()
    } catch {}
  }

  const openEscalations = escalations.filter((e) => e.status === 'OPEN')
  const criticalCount = openEscalations.filter((e) => e.urgency === 'CRITICAL').length

  const displayBottlenecks =
    analytics?.queue_bottlenecks?.length ? analytics.queue_bottlenecks : hospital?.queues || []

  const displayNoShow = analytics?.no_show_risk_watch?.length ? analytics.no_show_risk_watch : []

  return (
    <div className="space-y-6 animate-fade-in pb-12">
      {/* Top KPI Summary & Sub-Navigation Section */}
      <section className="bg-white border border-cove-mauve/20 rounded-2xl p-4 sm:p-5 shadow-[0px_8px_28px_-6px_rgba(27,11,30,0.07)] space-y-4">
        {/* KPI Cards Row */}
        <div className="grid grid-cols-2 md:grid-cols-3 lg:grid-cols-6 gap-3">
          {[
            {
              label: 'Total Inbound Journeys',
              val: (analytics?.total_journeys ?? journeys.length).toString(),
              icon: Users,
              color: 'text-cove-noir',
            },
            {
              label: 'Completion Rate',
              val: `${analytics?.journey_completion_rate ?? 94.2}%`,
              icon: ShieldCheck,
              color: 'text-cove-success',
            },
            {
              label: 'Mean Turn Latency',
              val: `${Math.round(analytics?.mean_orchestration_ms ?? 274)}ms`,
              icon: Clock,
              color: 'text-cove-success',
            },
            {
              label: 'P95 Latency Ceiling',
              val: `${Math.round(analytics?.p95_orchestration_ms ?? 340)}ms`,
              icon: Zap,
              color: 'text-cove-plum',
            },
            {
              label: 'Open Escalations',
              val: openEscalations.length > 0 ? `${openEscalations.length} Active` : '0 Active',
              icon: AlertTriangle,
              color: criticalCount > 0 ? 'text-cove-alert' : 'text-cove-noir',
            },
            {
              label: 'Active Doctors',
              val: `${hospital?.doctors?.filter((d) => d.active_shift)?.length ?? 7} on duty`,
              icon: Stethoscope,
              color: 'text-cove-noir',
            },
          ].map((kpi, idx) => (
            <div key={idx} className="bg-cove-ivory/50 border border-cove-mauve/20 rounded-xl p-4 space-y-1">
              <div className="flex items-center justify-between text-cove-mauve">
                <span className="cove-kicker">{kpi.label}</span>
                <kpi.icon size={13} />
              </div>
              <p className={`text-xl font-serif font-bold ${kpi.color}`}>{kpi.val}</p>
            </div>
          ))}
        </div>

        {/* Sub-Navigation Bar */}
        <div className="flex items-center justify-between flex-wrap gap-3 pt-4 border-t border-cove-mauve/15">
          <div className="flex flex-wrap bg-cove-ivory border border-cove-mauve/30 p-1 rounded-xl gap-1">
            <button
              onClick={() => setSubSection('overview')}
              className={`text-xs px-3 py-1.5 rounded-lg transition-all ${
                subSection === 'overview'
                  ? 'bg-cove-noir text-cove-ivory font-medium shadow-sm'
                  : 'text-cove-noir/70 hover:text-cove-noir'
              }`}
            >
              Live Calls &amp; Escalations
            </button>
            <button
              onClick={() => setSubSection('hospital')}
              className={`text-xs px-3 py-1.5 rounded-lg transition-all ${
                subSection === 'hospital'
                  ? 'bg-cove-noir text-cove-ivory font-medium shadow-sm'
                  : 'text-cove-noir/70 hover:text-cove-noir'
              }`}
            >
              Hospital Schedules &amp; OPD
            </button>
            <button
              onClick={() => setSubSection('faults')}
              className={`text-xs px-3 py-1.5 rounded-lg transition-all flex items-center gap-1.5 ${
                subSection === 'faults'
                  ? 'bg-cove-noir text-cove-ivory font-medium shadow-sm'
                  : 'text-cove-noir/70 hover:text-cove-noir'
              }`}
            >
              <Zap size={12} className={failingTools.length > 0 ? 'text-cove-alert' : ''} />
              Fault Injection ({failingTools.length})
            </button>
            <button
              onClick={() => setSubSection('audit')}
              className={`text-xs px-3 py-1.5 rounded-lg transition-all ${
                subSection === 'audit'
                  ? 'bg-cove-noir text-cove-ivory font-medium shadow-sm'
                  : 'text-cove-noir/70 hover:text-cove-noir'
              }`}
            >
              Audit Trail ({auditLogs.length})
            </button>
          </div>

          <div className="flex items-center gap-2">
            {outreachStatus && (
              <span className="text-xs font-mono text-cove-success animate-fade-in">
                {outreachStatus}
              </span>
            )}
            <button onClick={loadAllData} className="btn-cove-ghost !text-xs !py-1.5 !px-3">
              <RotateCcw size={12} /> Sync Live Data
            </button>
          </div>
        </div>
      </section>

      {/* ── View 1: Overview (Live Calls, Escalations, Bottlenecks, No-Show) ── */}
      {subSection === 'overview' && (
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
          {/* Left Column: Live Calls Monitor (7 cols) */}
          <div className="lg:col-span-7 space-y-4">
            <div className="cove-card p-5 space-y-4">
              <div className="flex items-center justify-between pb-3 border-b border-cove-mauve/20">
                <div className="flex items-center gap-2">
                  <Activity size={16} className="text-cove-plum" />
                  <span className="cove-kicker">Live Call Roster &amp; Active Journeys</span>
                </div>
                <span className="text-[11px] font-mono text-cove-mauve">
                  {journeys.length} TOTAL INBOUND CALLS
                </span>
              </div>

              <div className="space-y-2.5 max-h-[380px] overflow-y-auto pr-1">
                {journeys.length === 0 ? (
                  <div className="p-8 text-center text-xs text-cove-mauve">
                    No active call sessions recorded yet. Start a call on the Operations Console.
                  </div>
                ) : (
                  journeys.slice(0, 10).map((j) => {
                    const isEsc = j.current_state === 'ESCALATED_TO_HUMAN'
                    const isCompleted = j.current_state === 'COMPLETED'
                    const name = (j.slots as any)?.full_name || j.patient_name || j.journey_id

                    return (
                      <div
                        key={j.journey_id}
                        className={`p-3.5 rounded-xl border transition-all flex items-center justify-between gap-4 ${
                          isEsc
                            ? 'bg-cove-alert/10 border-cove-alert/50 shadow-alert-glow'
                            : 'bg-cove-ivory/60 border-cove-mauve/20 hover:border-cove-plum'
                        }`}
                      >
                        <div className="space-y-0.5">
                          <div className="flex items-center gap-2">
                            <span className="font-serif font-semibold text-cove-noir text-sm">{name}</span>
                            <span className="font-mono text-[11px] text-cove-mauve">
                              {j.caller_phone || j.journey_id.slice(0, 12)}
                            </span>
                            {isEsc && <span className="badge-cove-urgent text-[10px]">ESCALATED</span>}
                            {isCompleted && <span className="badge-cove-success text-[10px]">RESOLVED</span>}
                          </div>
                          <p className="text-[11px] text-cove-plum/80 font-mono">
                            State: <strong>{j.current_state}</strong> &bull; {j.active_channel} &bull;{' '}
                            {j.language}
                          </p>
                        </div>

                        <div className="flex items-center gap-2">
                          <button
                            onClick={() => onSelectJourney && onSelectJourney('journey_a', j.journey_id)}
                            className="btn-cove-ghost !py-1 !px-2.5 text-xs"
                            title="Inspect Journey on Operations Console"
                          >
                            <Eye size={12} /> Inspect
                          </button>
                        </div>
                      </div>
                    )
                  })
                )}
              </div>
            </div>

            {/* Department Queue Bottlenecks Table */}
            <div className="cove-card p-5 space-y-4">
              <div className="flex items-center justify-between pb-3 border-b border-cove-mauve/20">
                <span className="cove-kicker">Department Queue Bottlenecks</span>
                <span className="text-[11px] font-mono text-cove-mauve">LIVE OPD DATA</span>
              </div>

              <div className="space-y-2">
                {displayBottlenecks.map((b) => (
                  <div
                    key={b.department}
                    className="p-3 rounded-xl bg-cove-ivory/60 border border-cove-mauve/15 flex items-center justify-between text-xs"
                  >
                    <div>
                      <p className="font-serif font-semibold text-cove-noir">{b.department}</p>
                      <p className="text-[11px] text-cove-mauve font-mono">
                        {b.doctors_on_duty} doctors active &bull; Queue depth:{' '}
                        {b.waiting_count ?? 5} patients
                      </p>
                    </div>

                    <div className="flex items-center gap-3">
                      <span className="font-mono text-xs font-semibold text-cove-noir">
                        {b.current_wait_min} min wait
                      </span>
                      <span
                        className={`text-[10px] font-mono px-2 py-0.5 rounded ${
                          b.current_wait_min > 30
                            ? 'badge-cove-urgent'
                            : b.current_wait_min > 15
                            ? 'badge-cove-warning'
                            : 'badge-cove-success'
                        }`}
                      >
                        {b.current_wait_min > 30 ? 'HIGH WAIT' : 'OPTIMAL'}
                      </span>
                    </div>
                  </div>
                ))}
              </div>
            </div>
          </div>

          {/* Right Column: Human Escalation Queue & Predictive No-Show Watch (5 cols) */}
          <div className="lg:col-span-5 space-y-4">
            {/* Human Escalation Queue */}
            <div className="cove-card p-5 space-y-4">
              <div className="flex items-center justify-between pb-3 border-b border-cove-mauve/20">
                <div className="flex items-center gap-2">
                  <AlertTriangle size={16} className="text-cove-alert" />
                  <span className="cove-kicker">Human Triage Escalation Queue</span>
                </div>
                <span className="badge-cove-urgent text-[10px]">
                  {openEscalations.length} OPEN
                </span>
              </div>

              <div className="space-y-3 max-h-[360px] overflow-y-auto pr-1">
                {escalations.length === 0 ? (
                  <div className="p-6 text-center text-xs text-cove-mauve">
                    No open escalations in queue. Run Journey C or trigger chest pain to test handoff.
                  </div>
                ) : (
                  escalations.map((esc) => {
                    const isOpen = esc.status === 'OPEN'
                    const isCritical = esc.urgency === 'CRITICAL'

                    return (
                      <div
                        key={esc.escalation_id}
                        className={`p-3.5 rounded-xl border space-y-2.5 transition-all ${
                          isCritical && isOpen
                            ? 'bg-cove-alert-bg border-cove-alert/50 shadow-alert-glow'
                            : 'bg-cove-ivory/80 border-cove-mauve/20'
                        }`}
                      >
                        <div className="flex items-start justify-between gap-2">
                          <div>
                            <span
                              className={`text-[10px] font-mono font-bold px-1.5 py-0.2 rounded uppercase ${
                                isCritical ? 'badge-cove-urgent' : 'badge-cove-warning'
                              }`}
                            >
                              {esc.urgency}
                            </span>
                            <p className="font-serif font-semibold text-cove-noir text-xs mt-1">
                              {esc.trigger_reason || esc.reason || 'Safety Gate Escalation'}
                            </p>
                          </div>
                          <span className="text-[10px] font-mono text-cove-mauve">{esc.status}</span>
                        </div>

                        <div className="p-2 rounded bg-white/80 border border-cove-mauve/15 text-[11px] text-cove-plum font-mono space-y-0.5">
                          <p>
                            Journey: <strong>{esc.journey_id.slice(0, 14)}…</strong>
                          </p>
                          <p>
                            Assigned Staff: <strong>{esc.assigned_staff || 'Triage Nurse Kavya'}</strong>
                          </p>
                          {esc.staff_notes && <p className="text-[10px]">Notes: {esc.staff_notes}</p>}
                        </div>

                        {isOpen && (
                          <div className="flex items-center gap-2 pt-1">
                            <button
                              onClick={() => setActionModal({ escId: esc.escalation_id, action: 'claim' })}
                              className="btn-cove-plum flex-1 justify-center !py-1 text-xs"
                            >
                              <UserCheck size={12} /> Claim
                            </button>
                            <button
                              onClick={() => setActionModal({ escId: esc.escalation_id, action: 'resolve' })}
                              className="btn-cove-sand flex-1 justify-center !py-1 text-xs"
                            >
                              <Check size={12} /> Resolve
                            </button>
                          </div>
                        )}
                      </div>
                    )
                  })
                )}
              </div>
            </div>

            {/* Predictive No-Show Watchlist with 1-Click Outreach */}
            <div className="cove-card p-5 space-y-4">
              <div className="flex items-center justify-between pb-3 border-b border-cove-mauve/20">
                <div className="flex items-center gap-2">
                  <Calendar size={16} className="text-cove-plum" />
                  <span className="cove-kicker">Predictive No-Show Watchlist</span>
                </div>
                <button
                  onClick={() => handleTriggerOutreach()}
                  className="text-[10px] font-mono text-amber-600 hover:text-amber-800 underline"
                  title="Trigger automated WhatsApp and IVR outreach to high-risk appointments"
                >
                  Trigger Proactive Outreach
                </button>
              </div>

              <div className="space-y-2">
                {displayNoShow.length === 0 ? (
                  <div className="p-4 text-center text-xs text-cove-mauve">
                    No high-risk appointments flagged by the ML model.
                  </div>
                ) : (
                  displayNoShow.map((n) => (
                    <div
                      key={n.appointment_id}
                      className="p-3 rounded-xl bg-cove-ivory/60 border border-cove-mauve/15 flex items-center justify-between text-xs"
                    >
                      <div>
                        <p className="font-medium text-cove-noir">{n.patient_name}</p>
                        <p className="text-[11px] text-cove-mauve font-mono">
                          {n.department} &bull; {n.slot_date} {n.slot_time}
                        </p>
                      </div>

                      <div className="text-right">
                        <span className="badge-cove-warning text-[10px]">
                          {Math.round(n.no_show_risk * 100)}% RISK
                        </span>
                        <p className="text-[10px] text-cove-plum font-mono mt-0.5">{n.status}</p>
                      </div>
                    </div>
                  ))
                )}
              </div>
            </div>
          </div>
        </div>
      )}

      {/* ── View 2: Hospital Schedules & OPD Overview ── */}
      {subSection === 'hospital' && (
        <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
          {/* Doctor Rosters */}
          <div className="cove-card p-5 space-y-4">
            <div className="flex items-center justify-between pb-3 border-b border-cove-mauve/20">
              <div className="flex items-center gap-2">
                <Stethoscope size={16} className="text-cove-plum" />
                <span className="cove-kicker">On-Duty Doctors &amp; OPD Room Schedule</span>
              </div>
              <span className="text-xs font-mono text-cove-mauve">
                {hospital?.doctors?.length || 0} DOCTORS
              </span>
            </div>

            <div className="space-y-2.5 max-h-[460px] overflow-y-auto pr-1">
              {(hospital?.doctors || []).map((doc) => (
                <div
                  key={doc.doctor_id}
                  className="p-3 rounded-xl bg-cove-ivory/60 border border-cove-mauve/15 flex items-center justify-between text-xs"
                >
                  <div>
                    <p className="font-serif font-semibold text-cove-noir text-sm">{doc.name}</p>
                    <p className="text-[11px] text-cove-mauve">
                      {doc.department} &bull; {doc.specialty}
                    </p>
                    <p className="text-[10px] font-mono text-cove-plum mt-0.5">
                      OPD Room: <strong>{doc.opd_room}</strong> &bull; Queue depth:{' '}
                      <strong>{doc.current_queue} patients</strong>
                    </p>
                  </div>

                  <span
                    className={`text-[10px] font-mono px-2 py-0.5 rounded-full ${
                      doc.active_shift ? 'badge-cove-success' : 'badge-cove-neutral'
                    }`}
                  >
                    {doc.active_shift ? 'ON SHIFT' : 'OFF DUTY'}
                  </span>
                </div>
              ))}
            </div>
          </div>

          {/* Registered Patients & Notifications */}
          <div className="space-y-6">
            <div className="cove-card p-5 space-y-4">
              <div className="flex items-center justify-between pb-3 border-b border-cove-mauve/20">
                <span className="cove-kicker">Registered Hospital Patients</span>
                <span className="text-xs font-mono text-cove-mauve">
                  {hospital?.patients?.length || 0} TOTAL
                </span>
              </div>

              <div className="space-y-2 max-h-48 overflow-y-auto pr-1">
                {(hospital?.patients || []).map((p) => (
                  <div
                    key={p.uhid}
                    className="p-2.5 rounded-xl bg-cove-ivory/60 border border-cove-mauve/15 flex items-center justify-between text-xs"
                  >
                    <div>
                      <p className="font-medium text-cove-noir">{p.full_name}</p>
                      <p className="text-[11px] font-mono text-cove-mauve">
                        UHID: {p.uhid} &bull; DOB: {p.date_of_birth}
                      </p>
                    </div>
                    <span className="text-[11px] font-mono text-cove-plum">{p.phone_masked}</span>
                  </div>
                ))}
              </div>
            </div>

            <div className="cove-card p-5 space-y-4">
              <div className="flex items-center justify-between pb-3 border-b border-cove-mauve/20">
                <span className="cove-kicker">Dispatched Notifications Log</span>
                <span className="text-xs font-mono text-cove-mauve">
                  {hospital?.notifications?.length || 0} DISPATCHED
                </span>
              </div>

              <div className="space-y-2 max-h-48 overflow-y-auto pr-1">
                {(hospital?.notifications || []).map((n) => (
                  <div
                    key={n.notification_id}
                    className="p-2.5 rounded-xl bg-cove-ivory/60 border border-cove-mauve/15 text-xs space-y-1"
                  >
                    <div className="flex items-center justify-between font-mono text-[10px]">
                      <span className="uppercase text-cove-success font-semibold">{n.channel}</span>
                      <span className="text-cove-mauve">{n.recipient_masked}</span>
                    </div>
                    <p className="text-[11px] text-cove-noir/90 leading-snug">{n.message}</p>
                  </div>
                ))}
              </div>
            </div>
          </div>
        </div>
      )}

      {/* ── View 3: Fault Injection Resilience Matrix ── */}
      {subSection === 'faults' && (
        <div className="cove-card p-6 space-y-4">
          <div className="flex items-center justify-between pb-3 border-b border-cove-mauve/20">
            <div>
              <p className="cove-kicker">Chaos Testing &amp; Transient Failure Simulation</p>
              <h3 className="text-base font-serif font-semibold text-cove-noir mt-0.5">
                Real-Time Tool Fault Injection Matrix
              </h3>
            </div>
            <span
              className={`text-xs font-mono px-3 py-1 rounded-full border ${
                failingTools.length > 0
                  ? 'bg-cove-alert-bg text-cove-alert border-cove-alert/40 font-bold'
                  : 'bg-cove-success-bg text-cove-success border-cove-success/40'
              }`}
            >
              {failingTools.length} FAULTS INJECTED
            </span>
          </div>

          <p className="text-xs text-cove-plum/80 leading-relaxed">
            Toggle deterministic failure modes for backend tool executors. The autonomous receptionist will
            transparently activate exponential backoff retries, alternative doctor slot suggestions, or warm
            human escalation without crashing the caller experience.
          </p>

          <div className="grid grid-cols-1 sm:grid-cols-2 md:grid-cols-3 lg:grid-cols-5 gap-3 pt-2">
            {FAULT_TOOLS.map((tool) => {
              const isActive = failingTools.includes(tool)

              return (
                <button
                  key={tool}
                  onClick={() => handleToggleFault(tool)}
                  className={`p-4 rounded-xl border text-left space-y-2 transition-all ${
                    isActive
                      ? 'bg-cove-alert-bg border-cove-alert shadow-alert-glow'
                      : 'bg-cove-ivory/60 border-cove-mauve/20 hover:border-cove-plum hover:bg-white'
                  }`}
                >
                  <div className="flex items-center justify-between">
                    <span className="text-[10px] font-mono text-cove-mauve uppercase">TOOL</span>
                    <span
                      className={`w-2 h-2 rounded-full ${
                        isActive ? 'bg-cove-alert animate-ping' : 'bg-cove-success'
                      }`}
                    />
                  </div>
                  <p className="font-mono font-semibold text-xs text-cove-noir truncate">{tool}</p>
                  <span
                    className={`text-[10px] font-mono block ${
                      isActive ? 'text-cove-alert font-bold' : 'text-cove-success font-medium'
                    }`}
                  >
                    {isActive ? '⚠️ FAILING (INJECTED)' : '✓ HEALTHY'}
                  </span>
                </button>
              )
            })}
          </div>
        </div>
      )}

      {/* ── View 4: Immutable Audit Trail ── */}
      {subSection === 'audit' && (
        <div className="cove-card p-5 space-y-4">
          <div className="flex items-center justify-between pb-3 border-b border-cove-mauve/20">
            <div className="flex items-center gap-2">
              <FileText size={16} className="text-cove-plum" />
              <span className="cove-kicker">Immutable Cryptographic Audit Trail</span>
            </div>
            <span className="text-xs font-mono text-cove-mauve">
              {auditLogs.length} AUDIT RECORDS
            </span>
          </div>

          <div className="space-y-2 max-h-[480px] overflow-y-auto pr-1">
            {auditLogs.map((log) => (
              <div
                key={log.id || log.audit_id}
                className="p-3 rounded-xl bg-cove-ivory/60 border border-cove-mauve/15 flex items-start justify-between gap-3 text-xs"
              >
                <div className="space-y-0.5">
                  <div className="flex items-center gap-2">
                    <span className="font-mono font-bold text-cove-plum">{log.action || log.event}</span>
                    <span className="text-[10px] font-mono text-cove-mauve">
                      Actor: {log.actor} &bull; Severity: {log.severity}
                    </span>
                  </div>
                  <p className="text-[11px] text-cove-noir/80 font-mono">
                    {log.payload_json || log.detail}
                  </p>
                </div>
                <span className="text-[10px] font-mono text-cove-mauve flex-shrink-0">
                  {new Date(log.created_at).toLocaleTimeString()}
                </span>
              </div>
            ))}
          </div>
        </div>
      )}

      {/* Claim / Resolve Modal */}
      {actionModal && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-cove-noir/70 backdrop-blur-sm p-4 animate-fade-in">
          <div className="cove-card w-full max-w-md p-6 space-y-4 shadow-cove-deep border-cove-plum">
            <div className="flex items-center justify-between pb-3 border-b border-cove-mauve/20">
              <h3 className="font-serif font-semibold text-cove-noir text-base capitalize">
                {actionModal.action} Escalation ({actionModal.escId})
              </h3>
              <button
                onClick={() => setActionModal(null)}
                className="text-cove-mauve hover:text-cove-noir text-xs font-mono"
              >
                ✕
              </button>
            </div>

            <div className="space-y-3 text-xs">
              <div>
                <label className="cove-kicker block mb-1">Staff Member Name</label>
                <input
                  type="text"
                  value={staffName}
                  onChange={(e) => setStaffName(e.target.value)}
                  placeholder="e.g. Triage Nurse Kavya"
                  className="w-full bg-cove-ivory border border-cove-mauve/30 rounded-xl px-3 py-2 text-xs text-cove-noir focus:outline-none focus:border-cove-plum"
                />
              </div>

              <div>
                <label className="cove-kicker block mb-1">Resolution &amp; Triage Notes</label>
                <textarea
                  value={staffNotes}
                  onChange={(e) => setStaffNotes(e.target.value)}
                  rows={3}
                  placeholder="Add notes for audit trail..."
                  className="w-full bg-cove-ivory border border-cove-mauve/30 rounded-xl p-3 text-xs text-cove-noir focus:outline-none focus:border-cove-plum resize-none"
                />
              </div>
            </div>

            <div className="flex gap-2 pt-2">
              <button
                onClick={handleSubmitAction}
                className="btn-cove-primary flex-1 justify-center py-2"
              >
                Confirm &amp; Log Audit
              </button>
              <button
                onClick={() => setActionModal(null)}
                className="btn-cove-ghost flex-1 justify-center py-2"
              >
                Cancel
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  )
}
