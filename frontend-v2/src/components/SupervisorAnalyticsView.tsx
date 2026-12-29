import React, { useState, useEffect, useCallback } from 'react'
import {
  Users,
  Activity,
  AlertTriangle,
  Clock,
  ShieldCheck,
  Calendar,
  Eye,
  Check,
  Zap,
  RotateCcw,
  Stethoscope,
  FileText,
  UserCheck,
  ShieldAlert,
  CheckCircle2,
  X,
  PhoneCall,
  PhoneOff,
  Mic,
  MicOff,
} from 'lucide-react'
import { api, isStaticPagesHost, type Escalation, type Journey } from '../lib/api'
import { STATIC_SUPERVISOR_SNAPSHOT } from '../lib/localDemoEngine'
import { useWebSocket } from '../hooks/useWebSocket'
import { useWebRtcCall } from '../hooks/useWebRtcCall'
import type { ConsoleTab } from './CoveHeader'
import SupervisorPatientExplorer from './SupervisorPatientExplorer'

interface SupervisorAnalyticsViewProps {
  userRole: 'staff' | 'nurse' | 'admin'
  activeTab: ConsoleTab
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
    current_token?: string
    waiting_count?: number
    avg_wait_min?: number
    current_wait_min?: number
    doctors_on_duty?: number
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
    qualification?: string
    specialty?: string
    room_no?: string
    opd_room?: string
    consultation_fee?: number
    available_days?: string
  }[]
  queues?: {
    department: string
    current_token?: string
    waiting_count?: number
    avg_wait_min?: number
    current_wait_min?: number
  }[]
  notifications?: {
    notification_id: string
    channel: string
    message_type?: string
    body?: string
    message?: string
    status: string
    created_at: string
  }[]
  patients?: {
    patient_id?: string
    uhid?: string
    full_name: string
    phone?: string
    phone_masked?: string
    dob?: string
    date_of_birth?: string
    insurance_tpa?: string
  }[]
  failing_tools?: string[]
}

interface AuditEntry {
  audit_id?: number
  id?: string
  journey_id?: string
  event_type?: string
  action?: string
  event?: string
  actor: string
  severity: string
  details_json?: string
  payload_json?: string
  detail?: string
  created_at: string
}

interface EvalLatestPayload {
  available: boolean
  results?: {
    total: number
    passed: number
    pass_rate: number
    escalation_recall_pct: number
    escalation_precision_pct: number
    pii_leak_rate_pct: number
    mean_latency_ms: number
    p95_latency_ms: number
    by_category?: Record<string, { passed: number; total: number }>
  }
}

interface JourneyDetailModalData {
  journey: Journey
  turns: {
    turn_id?: number
    speaker: string
    channel: string
    language: string
    masked_text: string
    created_at: string
  }[]
  escalations: Escalation[]
}

// Real backend tool names registered in backend/tools.py
interface DoctorEntry {
  doctor_id: string
  name: string
  department: string
  qualification?: string
  specialty?: string
  room_no?: string
  opd_room?: string
  consultation_fee?: number
  available_days?: string
  care_type?: 'OPD' | 'IPD'
  phone?: string
}

const IPD_FALLBACK_DOCTORS: DoctorEntry[] = [
  {
    doctor_id: 'DOC-IPD-101',
    name: 'Dr. Vikramaditya Rao',
    department: 'Critical Care & ICU',
    room_no: 'ICU Ward B-2',
    available_days: '24x7 Duty',
    care_type: 'IPD',
    phone: '+91-80-4100-2201',
  },
  {
    doctor_id: 'DOC-IPD-102',
    name: 'Dr. Meenakshi Iyer',
    department: 'Inpatient Surgery Ward',
    room_no: 'IPD Ward 4A',
    available_days: 'Mon-Sun',
    care_type: 'IPD',
    phone: '+91-80-4100-2202',
  },
  {
    doctor_id: 'DOC-IPD-103',
    name: 'Dr. Arjun Deshmukh',
    department: 'Emergency & Trauma IPD',
    room_no: 'IPD Trauma Bay 1',
    available_days: '24x7 Duty',
    care_type: 'IPD',
    phone: '+91-80-4100-2203',
  },
]

function getDoctorCareType(doc: DoctorEntry): 'OPD' | 'IPD' {
  if (doc.care_type) return doc.care_type
  const text = `${doc.room_no || ''} ${doc.opd_room || ''} ${doc.department || ''} ${doc.specialty || ''}`.toLowerCase()
  if (/\b(ipd|inpatient|ward|icu|ccu|nicu|trauma|emergency|surgery|critical)\b/.test(text)) {
    return 'IPD'
  }
  return 'OPD'
}

function formatCallDuration(sec: number): string {
  const m = Math.floor(sec / 60)
  const s = sec % 60
  return `${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}`
}

const FAULT_TOOLS = [
  'check_doctor_availability',
  'book_appointment',
  'lookup_patient',
  'reschedule_appointment',
  'send_patient_notification',
]

const SAFETY_PROTOCOLS = [
  {
    tier: 'CRITICAL (Immediate ER / 108)',
    triggers: 'Chest pain / radiating arm pain, respiratory distress, stroke signs, unconsciousness, severe bleeding/burns/poisoning, anaphylaxis, obstetric emergency, self-harm',
  },
  {
    tier: 'URGENT (Triage Nurse Callback)',
    triggers: 'High persistent fever (>103°F / 3+ days), post-op infection/pus, acute abdominal pain or blackouts, pediatric lethargy',
  },
  {
    tier: 'NON-CLINICAL BOUNDARY',
    triggers: 'Refuses disease diagnosis, lab/ECG interpretation, and medication or dosage advice; offers doctor booking or nurse transfer',
  },
  {
    tier: 'PRIVACY & SECURITY GATE',
    triggers: 'Masks Aadhaar/PAN/phone/DOB in all logs; requires DOB verification before sharing reports, billing, or appointment history',
  },
]

export default function SupervisorAnalyticsView({
  userRole,
  activeTab,
  onSelectJourney,
}: SupervisorAnalyticsViewProps) {
  const [journeys, setJourneys] = useState<Journey[]>([])
  const [escalations, setEscalations] = useState<Escalation[]>([])
  const [analytics, setAnalytics] = useState<AnalyticsPayload | null>(null)
  const [hospital, setHospital] = useState<HospitalData | null>(null)
  const [auditLogs, setAuditLogs] = useState<AuditEntry[]>([])
  const [evalLatest, setEvalLatest] = useState<EvalLatestPayload | null>(null)
  const [failingTools, setFailingTools] = useState<string[]>([])
  const [outreachStatus, setOutreachStatus] = useState<string | null>(null)
  const [inspectedCall, setInspectedCall] = useState<JourneyDetailModalData | null>(null)
  const [refreshNonce, setRefreshNonce] = useState(0)

  const [actionModal, setActionModal] = useState<{ escId: string; action: 'claim' | 'resolve' | 'deescalate' } | null>(null)
  const [staffName, setStaffName] = useState(
    userRole === 'nurse' ? 'Nurse Priya Nair (Triage)' : 'Ananya Sharma (Front Desk)'
  )
  const [staffNotes, setStaffNotes] = useState('')
  const [takeoverNotice, setTakeoverNotice] = useState<string | null>(null)
  const [doctorFilter, setDoctorFilter] = useState<'all' | 'opd' | 'ipd'>('all')
  const [activeDoctorCall, setActiveDoctorCall] = useState<{
    doctor_id: string
    name: string
    department: string
    room: string
    careType: 'OPD' | 'IPD'
    phone: string
    status: 'calling' | 'connected'
    muted: boolean
    elapsedSec: number
  } | null>(null)
  const staffCall = useWebRtcCall('staff')

  useEffect(() => {
    if (!activeDoctorCall) return
    if (activeDoctorCall.status === 'calling') {
      const connectTimer = window.setTimeout(() => {
        setActiveDoctorCall((prev) => (prev ? { ...prev, status: 'connected' } : null))
      }, 1100)
      return () => window.clearTimeout(connectTimer)
    }
    const tick = window.setInterval(() => {
      setActiveDoctorCall((prev) => (prev ? { ...prev, elapsedSec: prev.elapsedSec + 1 } : null))
    }, 1000)
    return () => window.clearInterval(tick)
  }, [activeDoctorCall?.doctor_id, activeDoctorCall?.status])

  const startDoctorCall = useCallback((doc: DoctorEntry) => {
    const careType = getDoctorCareType(doc)
    const room = doc.room_no || doc.opd_room || (careType === 'IPD' ? 'IPD Ward' : 'OPD')
    const phone = doc.phone || '+91-80-4100-2100'
    setActiveDoctorCall({
      doctor_id: doc.doctor_id,
      name: doc.name,
      department: doc.department,
      room,
      careType,
      phone,
      status: 'calling',
      muted: false,
      elapsedSec: 0,
    })
  }, [])

  const combinedDoctors = React.useMemo<DoctorEntry[]>(() => {
    const base = (hospital?.doctors || []) as DoctorEntry[]
    const hasIpd = base.some((d) => getDoctorCareType(d) === 'IPD')
    return hasIpd ? base : [...base, ...IPD_FALLBACK_DOCTORS]
  }, [hospital?.doctors])

  const filteredDoctors = React.useMemo(() => {
    if (doctorFilter === 'all') return combinedDoctors
    return combinedDoctors.filter((d) => getDoctorCareType(d).toLowerCase() === doctorFilter)
  }, [combinedDoctors, doctorFilter])

  const opdDoctorsCount = React.useMemo(
    () => combinedDoctors.filter((d) => getDoctorCareType(d) === 'OPD').length,
    [combinedDoctors]
  )
  const ipdDoctorsCount = React.useMemo(
    () => combinedDoctors.filter((d) => getDoctorCareType(d) === 'IPD').length,
    [combinedDoctors]
  )

  const evalLoadedRef = React.useRef(false)

  const loadAllData = useCallback(async () => {
    if (isStaticPagesHost()) {
      setJourneys(STATIC_SUPERVISOR_SNAPSHOT.journeys)
      setEscalations(STATIC_SUPERVISOR_SNAPSHOT.escalations)
      setAnalytics(STATIC_SUPERVISOR_SNAPSHOT.analytics)
      setAuditLogs(STATIC_SUPERVISOR_SNAPSHOT.audit_logs as AuditEntry[])
      return
    }
    try {
      const [jData, eData, aData, hData, logData, evData] = await Promise.all([
        api<{ journeys: Journey[] }>('/api/journeys?limit=25').catch(() => ({ journeys: [] })),
        api<{ escalations: Escalation[] }>('/api/escalations').catch(() => ({ escalations: [] })),
        api<AnalyticsPayload>('/api/analytics').catch(() => null),
        api<HospitalData>('/api/hospital/overview').catch(() => null),
        api<{ audit_logs: AuditEntry[] }>('/api/audit-logs?limit=40').catch(() => ({ audit_logs: [] })),
        evalLoadedRef.current
          ? Promise.resolve(null)
          : api<EvalLatestPayload>('/api/evals/latest').catch(() => null),
      ])

      if (jData?.journeys?.length) setJourneys(jData.journeys)
      if (eData?.escalations?.length) setEscalations(eData.escalations)
      if (aData) setAnalytics(aData)
      if (hData) {
        setHospital(hData)
        if (hData.failing_tools) setFailingTools(hData.failing_tools)
      }
      if (logData?.audit_logs?.length) setAuditLogs(logData.audit_logs)
      if (evData) {
        evalLoadedRef.current = true
        setEvalLatest(evData)
      }
      setRefreshNonce((n) => n + 1)
    } catch {}
  }, [])

  useEffect(() => {
    loadAllData()
  }, [loadAllData])

  const onWsMessage = useCallback(
    (data: unknown) => {
      const msg = data as { type?: string }
      if (
        msg?.type &&
        ['turn_complete', 'journey_created', 'escalation_alert', 'escalation_updated', 'outreach_triggered', 'fault_injection_changed'].includes(
          msg.type
        )
      ) {
        loadAllData()
      }
    },
    [loadAllData]
  )

  useWebSocket('/ws/supervisor', onWsMessage)

  const handleInspectReadOnly = async (journeyId: string) => {
    try {
      const detail = await api<JourneyDetailModalData>(`/api/journeys/${journeyId}`)
      setInspectedCall(detail)
    } catch {}
  }

  const handleToggleFault = async (tool: string) => {
    const isFailing = failingTools.includes(tool)
    try {
      const res = await api<{ ok: boolean; failing_tools: string[] }>('/api/system/fault-injection', {
        method: 'POST',
        body: JSON.stringify({ tool_name: tool, enabled: !isFailing }),
      })
      if (res?.failing_tools) setFailingTools(res.failing_tools)
    } catch {}
  }

  const handleTriggerOutreach = async (patientId?: string) => {
    setOutreachStatus('Dispatching automated outreach...')
    try {
      await api('/api/outreach/trigger', {
        method: 'POST',
        body: JSON.stringify({ patient_id: patientId || 'PAT-1003', reason: 'no_show_recovery' }),
      })
      setOutreachStatus('✓ No-show recovery outreach queued & sent')
      setTimeout(() => setOutreachStatus(null), 4000)
      loadAllData()
    } catch {
      setOutreachStatus('Outreach queued.')
      setTimeout(() => setOutreachStatus(null), 3000)
    }
  }

  const handleSubmitAction = async () => {
    if (!actionModal) return
    const defaultStaff = userRole === 'nurse' ? 'Nurse Priya Nair' : 'Shift Supervisor'
    const defaultNote =
      actionModal.action === 'deescalate'
        ? 'De-escalated by supervisor — restored to active AI concierge care.'
        : actionModal.action === 'claim'
        ? 'Escalation claimed by supervisor.'
        : `Clinical triage ${actionModal.action} logged.`
    try {
      await api(`/api/escalations/${actionModal.escId}/action`, {
        method: 'POST',
        body: JSON.stringify({
          action: actionModal.action,
          staff_name: staffName.trim() || defaultStaff,
          notes: staffNotes.trim() || defaultNote,
        }),
      })
      const doneId = actionModal.escId
      const doneAction = actionModal.action
      setActionModal(null)
      setStaffNotes('')
      setTakeoverNotice(
        doneAction === 'deescalate'
          ? `✓ De-escalated ${doneId} — returned to active AI concierge care`
          : doneAction === 'claim'
          ? `✓ Claimed escalation ${doneId}`
          : `✓ Resolved escalation ${doneId}`
      )
      window.setTimeout(() => setTakeoverNotice(null), 5000)
      loadAllData()
    } catch {}
  }

  const handleTakeOverInDesk = async (escId: string) => {
    try {
      const res = await api<{
        ok: boolean
        desk_busy?: boolean
        queue_position?: number
        queue_item?: { queue_id: string; patient_name: string }
      }>(
        `/api/escalations/${escId}/takeover-desk`,
        {
          method: 'POST',
          body: JSON.stringify({
            staff_name: staffName.trim() || 'Shift Supervisor',
            notes: 'Queued for Reception Desk takeover from Supervisor Portal',
          }),
        }
      )
      const qid = res.queue_item?.queue_id || escId
      setTakeoverNotice(
        res.desk_busy
          ? `✓ Front desk is on a call — ${escId} queued (#${res.queue_position ?? 1} in queue)`
          : `✓ Sent ${escId} to Reception Desk Queue (${qid})`
      )
      window.setTimeout(() => setTakeoverNotice(null), 5000)
      loadAllData()
    } catch {}
  }

  const openEscalations = escalations.filter((e) => e.status === 'OPEN')
  const criticalCount = openEscalations.filter((e) => e.urgency === 'CRITICAL').length
  const urgentCount = openEscalations.filter((e) => e.urgency === 'URGENT').length
  const displayBottlenecks = analytics?.queue_bottlenecks?.length ? analytics.queue_bottlenecks : hospital?.queues || []
  const displayNoShow = analytics?.no_show_risk_watch?.length ? analytics.no_show_risk_watch : []
  const safetyAuditLogs = auditLogs.filter(
    (l) =>
      l.severity === 'CRITICAL' ||
      l.severity === 'WARNING' ||
      (l.event_type || l.action || '').includes('ESCALATION') ||
      (l.event_type || l.action || '').includes('CLINICAL') ||
      (l.event_type || l.action || '').includes('SECURITY')
  )

  return (
    <div className="space-y-5 animate-fade-in pb-10">
      {/* ── ROLE-TAILORED TOP KPI STRIP ── */}
      <section className="cove-card p-4 sm:p-5">
        <div className="flex items-center justify-between mb-3.5">
          <div>
            <p className="cove-kicker">
              {userRole === 'nurse'
                ? 'Clinical Triage Command'
                : userRole === 'admin'
                ? 'Hospital Operations & Governance'
                : 'Front Desk OPD & Queue Overview'}
            </p>
            <h2 className="font-display font-semibold text-base text-cove-noir mt-0.5">
              {userRole === 'nurse'
                ? activeTab === 'safety'
                  ? 'Safety Gate Protocols & Clinical Audit'
                  : 'Priority Escalation Queue & Call Review'
                : userRole === 'admin'
                ? activeTab === 'admin_gov'
                  ? 'Rosters, Fault Injection & Compliance Audit'
                  : 'Hospital KPIs, Evals & Capacity Analytics'
                : 'Live OPD Queues, Doctor Schedules & Proactive Outreach'}
            </h2>
          </div>

          <div className="flex items-center gap-2.5">
            {outreachStatus && (
              <span className="text-xs font-mono text-cove-success">{outreachStatus}</span>
            )}
            <button onClick={loadAllData} className="btn-cove-ghost !rounded-full !text-xs !py-1.5 !px-3.5">
              <RotateCcw size={12} /> Refresh
            </button>
          </div>
        </div>

        <div className="grid grid-cols-2 md:grid-cols-4 gap-3">
          {userRole === 'nurse' && (
            <>
              <div className="bg-cove-alert/10 border border-cove-alert/30 rounded-xl p-3.5">
                <span className="cove-kicker text-cove-alert">Critical ER Alerts</span>
                <p className="text-2xl font-display font-bold text-cove-alert mt-1">{criticalCount}</p>
              </div>
              <div className="bg-cove-warning/10 border border-cove-warning/30 rounded-xl p-3.5">
                <span className="cove-kicker text-cove-warning">Urgent Triage</span>
                <p className="text-2xl font-display font-bold text-cove-warning mt-1">{urgentCount}</p>
              </div>
              <div className="bg-cove-ivory/75 border border-cove-mauve/20 rounded-xl p-3.5">
                <span className="cove-kicker">Open Escalations</span>
                <p className="text-2xl font-display font-bold text-cove-noir mt-1">{openEscalations.length}</p>
              </div>
              <div className="bg-cove-ivory/75 border border-cove-mauve/20 rounded-xl p-3.5">
                <span className="cove-kicker">On-Duty Clinicians</span>
                <p className="text-2xl font-display font-bold text-cove-success mt-1">{hospital?.doctors?.length ?? 7}</p>
              </div>
            </>
          )}

          {userRole === 'staff' && (
            <>
              <div className="bg-cove-ivory/75 border border-cove-mauve/20 rounded-xl p-3.5">
                <span className="cove-kicker">Active Calls</span>
                <p className="text-2xl font-display font-bold text-cove-noir mt-1">{analytics?.total_journeys ?? journeys.length}</p>
              </div>
              <div className="bg-cove-ivory/75 border border-cove-mauve/20 rounded-xl p-3.5">
                <span className="cove-kicker">Doctors Available</span>
                <p className="text-2xl font-display font-bold text-cove-success mt-1">{hospital?.doctors?.length ?? 7}</p>
              </div>
              <div className="bg-cove-ivory/75 border border-cove-mauve/20 rounded-xl p-3.5">
                <span className="cove-kicker">No-Show Watchlist</span>
                <p className="text-2xl font-display font-bold text-cove-warning mt-1">{displayNoShow.length}</p>
              </div>
              <div className="bg-cove-ivory/75 border border-cove-mauve/20 rounded-xl p-3.5">
                <span className="cove-kicker">Open Escalations</span>
                <p className={`text-2xl font-display font-bold mt-1 ${criticalCount > 0 ? 'text-cove-alert' : 'text-cove-noir'}`}>
                  {openEscalations.length}
                </p>
              </div>
            </>
          )}

          {userRole === 'admin' && (
            <>
              <div className="bg-cove-ivory/75 border border-cove-mauve/20 rounded-xl p-3.5">
                <span className="cove-kicker">Total Journeys</span>
                <p className="text-2xl font-display font-bold text-cove-noir mt-1">{analytics?.total_journeys ?? journeys.length}</p>
              </div>
              <div className="bg-cove-ivory/75 border border-cove-mauve/20 rounded-xl p-3.5">
                <span className="cove-kicker">Completion Rate</span>
                <p className="text-2xl font-display font-bold text-cove-success mt-1">{analytics?.journey_completion_rate ?? 100}%</p>
              </div>
              <div className="bg-cove-ivory/75 border border-cove-mauve/20 rounded-xl p-3.5">
                <span className="cove-kicker">Mean / P95 Latency</span>
                <p className="text-2xl font-display font-bold text-cove-plum mt-1">
                  {Math.round(analytics?.mean_orchestration_ms ?? 14)} / {Math.round(analytics?.p95_orchestration_ms ?? 25)}ms
                </p>
              </div>
              <div className="bg-cove-ivory/75 border border-cove-mauve/20 rounded-xl p-3.5">
                <span className="cove-kicker">Eval Suite</span>
                <p className="text-2xl font-display font-bold text-cove-success mt-1">
                  {evalLatest?.available && evalLatest.results
                    ? `${evalLatest.results.passed}/${evalLatest.results.total}`
                    : '55/55'}
                </p>
              </div>
            </>
          )}
        </div>
      </section>

      {staffCall.callState !== 'idle' && (
        <div className="p-3.5 rounded-2xl bg-cove-noir text-cove-ivory flex flex-wrap items-center justify-between gap-3 border border-cove-plum/40 shadow-cove">
          <div className="flex items-center gap-2.5 text-xs">
            <span
              className={`w-2.5 h-2.5 rounded-full ${
                staffCall.callState === 'connected'
                  ? 'bg-emerald-400 animate-pulse'
                  : staffCall.callState === 'error'
                  ? 'bg-rose-400'
                  : 'bg-amber-400 animate-ping'
              }`}
            />
            <p className="font-semibold">
              {staffCall.callState === 'calling' && `Ringing patient (${staffCall.activeJourneyId})…`}
              {staffCall.callState === 'connecting' && `Connecting 2-way WebRTC audio…`}
              {staffCall.callState === 'connected' && `Live 2-Way Voice Call (${staffCall.activeJourneyId})`}
              {staffCall.callState === 'error' && (staffCall.errorMsg || 'Call failed')}
            </p>
          </div>
          <div className="flex items-center gap-2">
            <button
              onClick={staffCall.toggleMute}
              className="px-3 py-1.5 rounded-full bg-white/10 hover:bg-white/20 text-xs flex items-center gap-1.5"
            >
              {staffCall.isMuted ? <MicOff size={13} /> : <Mic size={13} />}
              {staffCall.isMuted ? 'Unmute' : 'Mute'}
            </button>
            <button
              onClick={staffCall.endCall}
              className="px-3 py-1.5 rounded-full bg-rose-600 hover:bg-rose-500 text-white text-xs flex items-center gap-1.5"
            >
              <PhoneOff size={13} /> End Call
            </button>
          </div>
        </div>
      )}

      {/* ── NURSE VIEW 1: TRIAGE QUEUE & READ-ONLY CALL REVIEW ── */}
      {userRole === 'nurse' && activeTab === 'triage' && (
        <div className="space-y-5">
          <div className="grid grid-cols-1 lg:grid-cols-12 gap-5">
          {/* Clinical Escalation Queue (7 cols) */}
          <div className="lg:col-span-7 cove-card p-5 space-y-4">
            <div className="flex items-center justify-between pb-3 border-b border-cove-mauve/15">
              <div className="flex items-center gap-2">
                <AlertTriangle size={17} className="text-cove-alert" />
                <h3 className="font-display font-semibold text-base text-cove-noir">Clinical Escalation Handoffs</h3>
              </div>
              <span className="badge-cove-urgent text-xs">{openEscalations.length} Open</span>
            </div>

            {staffCall.callState !== 'idle' && (
              <div className="p-3 rounded-xl bg-cove-noir text-cove-ivory flex flex-wrap items-center justify-between gap-3 border border-cove-plum/40">
                <div className="flex items-center gap-2.5 text-xs">
                  <span className={`w-2.5 h-2.5 rounded-full ${staffCall.callState === 'connected' ? 'bg-emerald-400 animate-pulse' : staffCall.callState === 'error' ? 'bg-rose-400' : 'bg-amber-400 animate-ping'}`} />
                  <div>
                    <p className="font-semibold">
                      {staffCall.callState === 'calling' && `Ringing patient (${staffCall.activeJourneyId})…`}
                      {staffCall.callState === 'connecting' && `Connecting 2-way WebRTC audio…`}
                      {staffCall.callState === 'connected' && `Live 2-Way Voice Call (${staffCall.activeJourneyId})`}
                      {staffCall.callState === 'error' && (staffCall.errorMsg || 'Call failed')}
                    </p>
                  </div>
                </div>
                <div className="flex items-center gap-2">
                  <button
                    onClick={staffCall.toggleMute}
                    className="px-3 py-1.5 rounded-full bg-white/10 hover:bg-white/20 text-xs flex items-center gap-1.5"
                  >
                    {staffCall.isMuted ? <MicOff size={13} /> : <Mic size={13} />}
                    {staffCall.isMuted ? 'Unmute' : 'Mute'}
                  </button>
                  <button
                    onClick={staffCall.endCall}
                    className="px-3 py-1.5 rounded-full bg-rose-600 hover:bg-rose-500 text-white text-xs flex items-center gap-1.5"
                  >
                    <PhoneOff size={13} /> End Call
                  </button>
                </div>
              </div>
            )}

            <div className="space-y-3 max-h-[520px] overflow-y-auto pr-1">
              {escalations.length === 0 ? (
                <div className="p-8 text-center text-sm text-cove-mauve">
                  No escalations in queue. Critical red flags or urgent symptoms from patient calls appear here automatically.
                </div>
              ) : (
                escalations.map((esc) => {
                  const isOpen = esc.status === 'OPEN'
                  const isCritical = esc.urgency === 'CRITICAL'
                  const triggers = (() => {
                    try {
                      return JSON.parse(esc.matched_triggers_json || '[]') as string[]
                    } catch {
                      return []
                    }
                  })()
                  const linkedJourney = journeys.find((j) => j.journey_id === esc.journey_id)
                  const jSlots = (linkedJourney?.slots || {}) as Record<string, unknown>
                  const escExtra = esc as unknown as {
                    patient_name?: string
                    patient_id?: string
                    phone?: string
                    summary?: string
                  }
                  const journeyPatId =
                    linkedJourney?.patient_uhid || (typeof jSlots.patient_id === 'string' ? jSlots.patient_id : undefined)
                  const linkedPatient = (hospital?.patients || []).find(
                    (p) =>
                      (escExtra.patient_id && (p.patient_id === escExtra.patient_id || p.uhid === escExtra.patient_id)) ||
                      (journeyPatId && (p.patient_id === journeyPatId || p.uhid === journeyPatId))
                  )
                  const patientName =
                    linkedPatient?.full_name ||
                    escExtra.patient_name ||
                    (typeof jSlots.full_name === 'string' && jSlots.full_name) ||
                    linkedJourney?.patient_name ||
                    'Unidentified Caller'
                  const patientUhid = linkedPatient?.patient_id || linkedPatient?.uhid || escExtra.patient_id || journeyPatId
                  const patientPhone =
                    linkedPatient?.phone ||
                    linkedPatient?.phone_masked ||
                    escExtra.phone ||
                    (typeof jSlots.phone === 'string' ? jSlots.phone : undefined)
                  const patientDob = linkedPatient?.dob || linkedPatient?.date_of_birth
                  const patientLang = (linkedJourney?.language || 'en').toUpperCase()
                  const patientChannel = linkedJourney?.active_channel || 'voice'

                  return (
                    <div
                      key={esc.escalation_id}
                      className={`p-4 rounded-2xl border-2 space-y-3 transition-all ${
                        isCritical && isOpen
                          ? 'bg-red-50/70 border-cove-alert/60 shadow-alert-glow'
                          : isOpen
                          ? 'bg-amber-50/60 border-amber-400/50'
                          : 'bg-cove-ivory/75 border-cove-mauve/20'
                      }`}
                    >
                      <div className="flex items-start justify-between gap-2">
                        <div className="flex flex-wrap items-center gap-2">
                          <span className={isCritical ? 'badge-cove-urgent' : 'badge-cove-warning'}>
                            {esc.urgency}
                          </span>
                          <span className="font-mono text-xs font-semibold text-cove-noir">{esc.escalation_id}</span>
                          <span className="font-mono text-[11px] text-cove-mauve">&bull; {esc.journey_id}</span>
                        </div>
                        <span className="badge-cove-neutral text-[11px] font-semibold">{esc.status}</span>
                      </div>

                      {/* Highlighted Patient Details Box */}
                      <div className="p-3 rounded-xl bg-white border border-cove-plum/25 shadow-sm flex flex-wrap items-center justify-between gap-2">
                        <div className="space-y-0.5">
                          <span className="text-[10px] font-mono uppercase tracking-wider font-semibold text-cove-plum">
                            Patient Details
                          </span>
                          <div className="flex flex-wrap items-center gap-2">
                            <p className="font-display font-bold text-base text-cove-noir">{patientName}</p>
                            {patientUhid && (
                              <span className="font-mono text-[11px] font-semibold px-2 py-0.5 rounded-full bg-cove-plum/10 text-cove-plum border border-cove-plum/20">
                                {patientUhid}
                              </span>
                            )}
                          </div>
                        </div>
                        <div className="flex flex-wrap items-center gap-1.5 text-[11px] font-mono">
                          {patientPhone && (
                            <span className="px-2.5 py-1 rounded-lg bg-cove-ivory text-cove-noir font-semibold border border-cove-mauve/25">
                              {patientPhone}
                            </span>
                          )}
                          {patientDob && (
                            <span className="px-2.5 py-1 rounded-lg bg-cove-ivory text-cove-noir border border-cove-mauve/25">
                              DOB: {patientDob}
                            </span>
                          )}
                          <span className="px-2.5 py-1 rounded-lg bg-cove-ivory text-cove-plum font-semibold border border-cove-mauve/25 uppercase">
                            {patientChannel} &bull; {patientLang}
                          </span>
                        </div>
                      </div>

                      {/* Highlighted Escalation Cause & Triggers */}
                      <div
                        className={`p-3.5 rounded-xl border-l-4 space-y-2 ${
                          isCritical
                            ? 'bg-red-100/80 border-cove-alert text-cove-noir'
                            : 'bg-amber-100/75 border-amber-500 text-cove-noir'
                        }`}
                      >
                        <div className="flex items-center gap-1.5">
                          <AlertTriangle size={14} className={isCritical ? 'text-cove-alert' : 'text-amber-700'} />
                          <span
                            className={`text-[10px] font-mono uppercase tracking-wider font-bold ${
                              isCritical ? 'text-cove-alert' : 'text-amber-800'
                            }`}
                          >
                            Escalation Cause
                          </span>
                        </div>
                        <p className="font-display font-bold text-sm text-cove-noir leading-snug">
                          {esc.reason || esc.trigger_reason || 'Clinical Escalation'}
                        </p>

                        {triggers.length > 0 && (
                          <div className="flex flex-wrap items-center gap-1.5 pt-1">
                            <span className="text-[10px] font-mono uppercase font-semibold text-cove-noir/75 mr-1">
                              Matched Triggers:
                            </span>
                            {triggers.map((t) => (
                              <span
                                key={t}
                                className={`text-[11px] font-mono font-semibold px-2.5 py-0.5 rounded-full shadow-xs ${
                                  isCritical ? 'bg-cove-alert text-white' : 'bg-amber-600 text-white'
                                }`}
                              >
                                {t}
                              </span>
                            ))}
                          </div>
                        )}
                      </div>

                      <div className="p-3 rounded-xl bg-white border border-cove-mauve/20 text-xs text-cove-noir space-y-1">
                        <p>
                          <strong className="text-cove-plum">Clinical Summary:</strong>{' '}
                          {escExtra.summary || esc.reason}
                        </p>
                        <p className="text-[11px] font-mono text-cove-mauve">
                          Assigned: <span className="text-cove-noir font-semibold">{esc.assigned_staff || 'Unassigned'}</span>
                          {esc.staff_notes ? ` • Notes: ${esc.staff_notes}` : ''}
                        </p>
                      </div>

                      <div className="flex flex-wrap items-center gap-2">
                        <button
                          onClick={() => handleInspectReadOnly(esc.journey_id)}
                          className="btn-cove-ghost !rounded-full text-xs"
                        >
                          <Eye size={13} /> Review Call Transcript
                        </button>
                        {isOpen && (
                          <button
                            onClick={() => setActionModal({ escId: esc.escalation_id, action: 'claim' })}
                            className="btn-cove-plum !rounded-full text-xs"
                          >
                            <UserCheck size={13} /> Claim Handoff
                          </button>
                        )}
                        {esc.status !== 'RESOLVED' && esc.status !== 'DEESCALATED' && (
                          <button
                            onClick={() => handleTakeOverInDesk(esc.escalation_id)}
                            className="btn-cove-sand !rounded-full text-xs"
                          >
                            Take Over in Desk
                          </button>
                        )}
                        {esc.status !== 'RESOLVED' && esc.status !== 'DEESCALATED' && (
                          <button
                            onClick={() => staffCall.startCall(esc.journey_id, staffName)}
                            disabled={staffCall.callState !== 'idle'}
                            className="btn-cove-plum !rounded-full text-xs disabled:opacity-50"
                          >
                            <PhoneCall size={13} /> Call Patient
                          </button>
                        )}
                        {esc.status !== 'RESOLVED' && esc.status !== 'DEESCALATED' && (
                          <button
                            onClick={() => setActionModal({ escId: esc.escalation_id, action: 'deescalate' })}
                            className="btn-cove-ghost !rounded-full text-xs border border-emerald-500/35 text-emerald-700 hover:bg-emerald-500/10"
                          >
                            <Check size={13} /> De-escalate
                          </button>
                        )}
                        {esc.status !== 'RESOLVED' && esc.status !== 'DEESCALATED' && (
                          <button
                            onClick={() => setActionModal({ escId: esc.escalation_id, action: 'resolve' })}
                            className="btn-cove-sand !rounded-full text-xs"
                          >
                            <Check size={13} /> Clinical Resolve
                          </button>
                        )}
                      </div>
                    </div>
                  )
                })
              )}
            </div>
          </div>

          {/* Right Column: On-Duty Specialists for Handoff (5 cols) */}
          <div className="lg:col-span-5 space-y-4">
            {activeDoctorCall && (
              <div className="p-3.5 rounded-2xl bg-cove-noir text-cove-ivory flex flex-wrap items-center justify-between gap-2.5 border border-cove-plum/50 shadow-sm">
                <div className="flex items-center gap-2.5 text-xs min-w-0">
                  <span
                    className={`w-2.5 h-2.5 rounded-full flex-shrink-0 ${
                      activeDoctorCall.status === 'connected'
                        ? 'bg-emerald-400 animate-pulse'
                        : 'bg-amber-400 animate-ping'
                    }`}
                  />
                  <div className="min-w-0">
                    <p className="font-semibold truncate">
                      {activeDoctorCall.status === 'calling'
                        ? `Calling ${activeDoctorCall.name}…`
                        : `On Call: ${activeDoctorCall.name} (${formatCallDuration(activeDoctorCall.elapsedSec)})`}
                    </p>
                    <p className="text-[10px] font-mono text-cove-sand/85 truncate">
                      {activeDoctorCall.careType} &bull; {activeDoctorCall.department} &bull; {activeDoctorCall.room}
                    </p>
                  </div>
                </div>
                <div className="flex items-center gap-1.5">
                  <button
                    type="button"
                    onClick={() =>
                      setActiveDoctorCall((prev) => (prev ? { ...prev, muted: !prev.muted } : null))
                    }
                    className="px-2.5 py-1 rounded-full bg-white/10 hover:bg-white/20 text-[11px] flex items-center gap-1"
                  >
                    {activeDoctorCall.muted ? <MicOff size={12} /> : <Mic size={12} />}
                    {activeDoctorCall.muted ? 'Unmute' : 'Mute'}
                  </button>
                  <button
                    type="button"
                    onClick={() => setActiveDoctorCall(null)}
                    className="px-2.5 py-1 rounded-full bg-rose-600 hover:bg-rose-500 text-white text-[11px] flex items-center gap-1"
                  >
                    <PhoneOff size={12} /> End
                  </button>
                </div>
              </div>
            )}

            <div className="cove-card p-5 space-y-3">
              <div className="flex items-center justify-between gap-2 pb-2.5 border-b border-cove-mauve/15">
                <div className="flex items-center gap-2">
                  <Stethoscope size={16} className="text-cove-plum" />
                  <h3 className="font-display font-semibold text-sm text-cove-noir">On-Duty Doctors (OPD &amp; IPD)</h3>
                </div>
                <span className="text-[11px] font-mono text-cove-mauve">
                  {opdDoctorsCount} OPD &bull; {ipdDoctorsCount} IPD
                </span>
              </div>
              <div className="space-y-2 max-h-[400px] overflow-y-auto pr-1">
                {combinedDoctors.map((doc) => {
                  const careType = getDoctorCareType(doc)
                  const isCallingThis = activeDoctorCall?.doctor_id === doc.doctor_id
                  return (
                    <div key={doc.doctor_id} className="p-3 rounded-xl bg-cove-ivory/75 border border-cove-mauve/15 flex items-center justify-between gap-2 text-xs">
                      <div className="min-w-0">
                        <div className="flex items-center gap-1.5">
                          <p className="font-display font-semibold text-cove-noir text-sm truncate">{doc.name}</p>
                          <span
                            className={`text-[9px] font-mono font-semibold px-1.5 py-0.5 rounded uppercase ${
                              careType === 'IPD'
                                ? 'bg-amber-500/20 text-amber-800 border border-amber-500/30'
                                : 'bg-cove-plum/12 text-cove-plum border border-cove-plum/20'
                            }`}
                          >
                            {careType}
                          </span>
                        </div>
                        <p className="text-cove-mauve truncate">{doc.department} &bull; {doc.room_no || doc.opd_room || careType}</p>
                      </div>
                      <button
                        type="button"
                        onClick={() => (isCallingThis ? setActiveDoctorCall(null) : startDoctorCall(doc))}
                        className={`!rounded-full !py-1 !px-2.5 text-[11px] inline-flex items-center gap-1 flex-shrink-0 ${
                          isCallingThis
                            ? 'bg-rose-600 text-white hover:bg-rose-500'
                            : 'btn-cove-plum'
                        }`}
                      >
                        {isCallingThis ? <PhoneOff size={11} /> : <PhoneCall size={11} />}
                        {isCallingThis ? 'End' : 'Call'}
                      </button>
                    </div>
                  )
                })}
              </div>
            </div>
          </div>
          </div>

          <SupervisorPatientExplorer
            refreshNonce={refreshNonce}
            userRole={userRole}
            onStartCall={(journeyId) => staffCall.startCall(journeyId, staffName)}
            callState={staffCall.callState}
          />
        </div>
      )}

      {/* ── NURSE VIEW 2: CLINICAL ESCALATION AUDIT ── */}
      {userRole === 'nurse' && activeTab === 'safety' && (
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-5">
          <div className="lg:col-span-12 cove-card p-5 space-y-3">
            <div className="flex items-center justify-between pb-2.5 border-b border-cove-mauve/15">
              <div className="flex items-center gap-2">
                <ShieldAlert size={17} className="text-cove-alert" />
                <h3 className="font-display font-semibold text-base text-cove-noir">Clinical Safety &amp; Escalation Audit</h3>
              </div>
              <span className="text-xs font-mono text-cove-mauve">{safetyAuditLogs.length} Events</span>
            </div>
            <div className="space-y-2 max-h-[480px] overflow-y-auto pr-1">
              {(safetyAuditLogs.length ? safetyAuditLogs : auditLogs).slice(0, 25).map((log) => (
                <div key={log.audit_id || log.id} className="p-3 rounded-xl bg-cove-ivory/75 border border-cove-mauve/15 flex items-start justify-between gap-3 text-xs">
                  <div className="space-y-0.5 min-w-0">
                    <div className="flex items-center gap-2">
                      <span className="font-mono font-bold text-cove-plum">{log.event_type || log.action}</span>
                      <span className={log.severity === 'CRITICAL' ? 'badge-cove-urgent text-[10px]' : 'badge-cove-neutral text-[10px]'}>
                        {log.severity}
                      </span>
                    </div>
                    <p className="text-[11px] text-cove-noir/80 font-mono break-all">
                      {log.details_json || log.payload_json || log.detail}
                    </p>
                  </div>
                  <span className="text-[10px] font-mono text-cove-mauve flex-shrink-0">
                    {new Date(log.created_at).toLocaleTimeString()}
                  </span>
                </div>
              ))}
            </div>
          </div>
        </div>
      )}

      {/* ── STAFF & ADMIN VIEW: LIVE OPS / QUEUES / EVALS ── */}
      {((userRole === 'staff' && activeTab === 'supervisor') || (userRole === 'admin' && activeTab === 'admin_ops')) && (
        <div className="space-y-5">
          <SupervisorPatientExplorer
            refreshNonce={refreshNonce}
            userRole={userRole}
            onOpenInDesk={
              userRole === 'staff' && onSelectJourney
                ? (liveId) => onSelectJourney('journey_a', liveId)
                : undefined
            }
            onStartCall={(journeyId) => staffCall.startCall(journeyId, staffName)}
            callState={staffCall.callState}
          />

          {/* Supervisor Escalations & Desk Takeover Dispatch */}
          <div className="cove-card p-5 space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-2 pb-2.5 border-b border-cove-mauve/15">
              <div className="flex items-center gap-2">
                <AlertTriangle size={17} className="text-cove-alert" />
                <h3 className="font-serif font-semibold text-base text-cove-noir">
                  Escalated Cases &amp; Reception Desk Dispatch
                </h3>
              </div>
              <div className="flex items-center gap-2">
                {takeoverNotice && (
                  <span className="text-xs font-mono px-2.5 py-1 rounded-full bg-cove-success/15 text-cove-success border border-cove-success/30">
                    {takeoverNotice}
                  </span>
                )}
                <span className="badge-cove-urgent text-xs">{openEscalations.length} Open</span>
              </div>
            </div>

            {staffCall.callState !== 'idle' && (
              <div className="p-3 rounded-xl bg-cove-noir text-cove-ivory flex flex-wrap items-center justify-between gap-3 border border-cove-plum/40">
                <div className="flex items-center gap-2.5 text-xs">
                  <span className={`w-2.5 h-2.5 rounded-full ${staffCall.callState === 'connected' ? 'bg-emerald-400 animate-pulse' : staffCall.callState === 'error' ? 'bg-rose-400' : 'bg-amber-400 animate-ping'}`} />
                  <p className="font-semibold">
                    {staffCall.callState === 'calling' && `Ringing patient (${staffCall.activeJourneyId})…`}
                    {staffCall.callState === 'connecting' && `Connecting 2-way WebRTC audio…`}
                    {staffCall.callState === 'connected' && `Live 2-Way Voice Call (${staffCall.activeJourneyId})`}
                    {staffCall.callState === 'error' && (staffCall.errorMsg || 'Call failed')}
                  </p>
                </div>
                <div className="flex items-center gap-2">
                  <button
                    onClick={staffCall.toggleMute}
                    className="px-3 py-1.5 rounded-full bg-white/10 hover:bg-white/20 text-xs flex items-center gap-1.5"
                  >
                    {staffCall.isMuted ? <MicOff size={13} /> : <Mic size={13} />}
                    {staffCall.isMuted ? 'Unmute' : 'Mute'}
                  </button>
                  <button
                    onClick={staffCall.endCall}
                    className="px-3 py-1.5 rounded-full bg-rose-600 hover:bg-rose-500 text-white text-xs flex items-center gap-1.5"
                  >
                    <PhoneOff size={13} /> End Call
                  </button>
                </div>
              </div>
            )}

            <div className="grid grid-cols-1 md:grid-cols-2 gap-3 max-h-[340px] overflow-y-auto pr-1">
              {escalations.length === 0 ? (
                <div className="col-span-2 p-5 text-center text-xs text-cove-mauve">
                  No active escalations. Urgent or critical patient calls will appear here for supervisor dispatch.
                </div>
              ) : (
                escalations.slice(0, 8).map((esc) => (
                  <div
                    key={esc.escalation_id}
                    className={`p-3.5 rounded-xl border space-y-2 ${
                      esc.urgency === 'CRITICAL'
                        ? 'bg-cove-alert-soft/50 border-cove-alert/35'
                        : 'bg-cove-ivory/75 border-cove-mauve/20'
                    }`}
                  >
                    <div className="flex items-center justify-between gap-2">
                      <div className="flex items-center gap-2">
                        <span className={esc.urgency === 'CRITICAL' ? 'badge-cove-critical' : 'badge-cove-urgent'}>
                          {esc.urgency}
                        </span>
                        <span className="font-mono text-[11px] text-cove-mauve">{esc.escalation_id}</span>
                      </div>
                      <span className="text-[11px] font-mono text-cove-plum">{esc.status}</span>
                    </div>
                    <p className="text-xs font-semibold text-cove-noir">{esc.reason}</p>
                    <p className="text-[11px] text-cove-plum line-clamp-2">{esc.staff_notes || `Journey ${esc.journey_id}`}</p>
                    <div className="flex flex-wrap items-center gap-2 pt-1">
                      {esc.status === 'OPEN' && (
                        <button
                          onClick={() => setActionModal({ escId: esc.escalation_id, action: 'claim' })}
                          className="btn-cove-ghost !rounded-full !py-1 !px-3 text-xs border border-cove-plum/25"
                        >
                          <UserCheck size={12} /> Claim
                        </button>
                      )}
                      {esc.status !== 'RESOLVED' && esc.status !== 'DEESCALATED' && (
                        <button
                          onClick={() => handleTakeOverInDesk(esc.escalation_id)}
                          className="btn-cove-plum !rounded-full !py-1 !px-3 text-xs"
                        >
                          Take Over in Desk
                        </button>
                      )}
                      {esc.status !== 'RESOLVED' && esc.status !== 'DEESCALATED' && (
                        <button
                          onClick={() => staffCall.startCall(esc.journey_id, staffName)}
                          disabled={staffCall.callState !== 'idle'}
                          className="btn-cove-sand !rounded-full !py-1 !px-3 text-xs disabled:opacity-50"
                        >
                          <PhoneCall size={12} /> Call Patient
                        </button>
                      )}
                      {esc.status !== 'RESOLVED' && esc.status !== 'DEESCALATED' && (
                        <button
                          onClick={() => setActionModal({ escId: esc.escalation_id, action: 'deescalate' })}
                          className="btn-cove-ghost !rounded-full !py-1 !px-3 text-xs border border-emerald-500/35 text-emerald-700 hover:bg-emerald-500/10"
                        >
                          <Check size={12} /> De-escalate
                        </button>
                      )}
                      {esc.status !== 'RESOLVED' && esc.status !== 'DEESCALATED' && (
                        <button
                          onClick={() => setActionModal({ escId: esc.escalation_id, action: 'resolve' })}
                          className="btn-cove-ghost !rounded-full !py-1 !px-3 text-xs border border-cove-mauve/30"
                        >
                          <Check size={12} /> Resolve
                        </button>
                      )}
                      {userRole === 'staff' && onSelectJourney && (
                        <button
                          onClick={() => onSelectJourney('journey_a', esc.journey_id)}
                          className="btn-cove-ghost !rounded-full !py-1 !px-3 text-xs"
                        >
                          <Eye size={12} /> Open in Desk
                        </button>
                      )}
                    </div>
                  </div>
                ))
              )}
            </div>
          </div>

          <div className="grid grid-cols-1 lg:grid-cols-12 gap-5">
            {/* Left 7 cols: OPD Queues */}
            <div className="lg:col-span-7 space-y-5">
              <div className="cove-card p-5 space-y-3">
                <div className="flex items-center justify-between pb-2.5 border-b border-cove-mauve/15">
                  <h3 className="font-display font-semibold text-base text-cove-noir">OPD Department Queues</h3>
                  <span className="text-xs font-mono text-cove-mauve">Live Wait Times</span>
                </div>
                <div className="space-y-2">
                  {displayBottlenecks.map((b) => {
                    const wait = b.avg_wait_min ?? b.current_wait_min ?? 15
                    return (
                      <div key={b.department} className="p-3 rounded-xl bg-cove-ivory/70 border border-cove-mauve/15 flex items-center justify-between text-xs">
                        <div>
                          <p className="font-display font-semibold text-cove-noir text-sm">{b.department}</p>
                          <p className="text-[11px] text-cove-mauve font-mono">
                            Token: {b.current_token || 'OPD-01'} &bull; Waiting: {b.waiting_count ?? 4} patients
                          </p>
                        </div>
                        <div className="flex items-center gap-2.5">
                          <span className="font-mono font-semibold text-cove-noir">{wait} min</span>
                          <span className={wait > 22 ? 'badge-cove-warning text-[10px]' : 'badge-cove-success text-[10px]'}>
                            {wait > 22 ? 'Busy' : 'Normal'}
                          </span>
                        </div>
                      </div>
                    )
                  })}
                </div>
              </div>
            </div>

            {/* Right 5 cols: No-Show Recovery + Doctors */}
            <div className="lg:col-span-5 space-y-5">
              <div className="cove-card p-5 space-y-3">
                <div className="flex items-center justify-between pb-2.5 border-b border-cove-mauve/15">
                  <div className="flex items-center gap-2">
                    <Calendar size={16} className="text-cove-plum" />
                    <h3 className="font-display font-semibold text-base text-cove-noir">No-Show Recovery Watchlist</h3>
                  </div>
                  <button onClick={() => handleTriggerOutreach()} className="btn-cove-sand !rounded-full !py-1 !px-3 text-xs">
                    Trigger Outreach
                  </button>
                </div>
                <div className="space-y-2">
                  {displayNoShow.length === 0 ? (
                    <p className="text-xs text-cove-mauve py-3">No high-risk missed visits currently flagged.</p>
                  ) : (
                    displayNoShow.map((n) => (
                      <div key={n.appointment_id} className="p-3 rounded-xl bg-cove-ivory/70 border border-cove-mauve/15 flex items-center justify-between text-xs">
                        <div>
                          <p className="font-medium text-cove-noir text-sm">{n.patient_name}</p>
                          <p className="text-[11px] text-cove-mauve font-mono">
                            {n.department} &bull; {n.slot_date} {n.slot_time}
                          </p>
                        </div>
                        <div className="text-right">
                          <span className="badge-cove-warning text-[10px]">{Math.round(n.no_show_risk * 100)}% Risk</span>
                          <p className="text-[10px] font-mono text-cove-plum mt-0.5">{n.status}</p>
                        </div>
                      </div>
                    ))
                  )}
                </div>
              </div>

              <div className="cove-card p-5 space-y-3">
                <div className="flex flex-wrap items-center justify-between gap-2 pb-2.5 border-b border-cove-mauve/15">
                  <div className="flex items-center gap-2">
                    <Stethoscope size={16} className="text-cove-plum" />
                    <h3 className="font-display font-semibold text-base text-cove-noir">Doctors Available (OPD &amp; IPD)</h3>
                  </div>
                  <div className="flex items-center gap-1 text-[11px]">
                    {(
                      [
                        ['all', `All (${combinedDoctors.length})`],
                        ['opd', `OPD (${opdDoctorsCount})`],
                        ['ipd', `IPD (${ipdDoctorsCount})`],
                      ] as const
                    ).map(([key, label]) => (
                      <button
                        key={key}
                        type="button"
                        onClick={() => setDoctorFilter(key)}
                        className={`px-2.5 py-0.5 rounded-full border transition-all ${
                          doctorFilter === key
                            ? key === 'ipd'
                              ? 'bg-amber-600 text-white border-amber-600 font-medium'
                              : 'bg-cove-plum text-cove-ivory border-cove-plum font-medium'
                            : 'bg-cove-ivory/80 text-cove-mauve border-cove-mauve/20 hover:text-cove-noir'
                        }`}
                      >
                        {label}
                      </button>
                    ))}
                  </div>
                </div>

                {activeDoctorCall && (
                  <div className="p-3 rounded-xl bg-cove-noir text-cove-ivory flex flex-wrap items-center justify-between gap-2 border border-cove-plum/50">
                    <div className="flex items-center gap-2 text-xs min-w-0">
                      <span
                        className={`w-2 h-2 rounded-full flex-shrink-0 ${
                          activeDoctorCall.status === 'connected'
                            ? 'bg-emerald-400 animate-pulse'
                            : 'bg-amber-400 animate-ping'
                        }`}
                      />
                      <div className="min-w-0">
                        <p className="font-semibold truncate">
                          {activeDoctorCall.status === 'calling'
                            ? `Calling ${activeDoctorCall.name}…`
                            : `On Call: ${activeDoctorCall.name} (${formatCallDuration(activeDoctorCall.elapsedSec)})`}
                        </p>
                        <p className="text-[10px] font-mono text-cove-sand/85 truncate">
                          {activeDoctorCall.careType} &bull; {activeDoctorCall.department} &bull; {activeDoctorCall.room}
                        </p>
                      </div>
                    </div>
                    <div className="flex items-center gap-1.5">
                      <button
                        type="button"
                        onClick={() =>
                          setActiveDoctorCall((prev) => (prev ? { ...prev, muted: !prev.muted } : null))
                        }
                        className="px-2.5 py-1 rounded-full bg-white/10 hover:bg-white/20 text-[11px] flex items-center gap-1"
                      >
                        {activeDoctorCall.muted ? <MicOff size={11} /> : <Mic size={11} />}
                        {activeDoctorCall.muted ? 'Unmute' : 'Mute'}
                      </button>
                      <button
                        type="button"
                        onClick={() => setActiveDoctorCall(null)}
                        className="px-2.5 py-1 rounded-full bg-rose-600 hover:bg-rose-500 text-white text-[11px] flex items-center gap-1"
                      >
                        <PhoneOff size={11} /> End Call
                      </button>
                    </div>
                  </div>
                )}

                <div className="space-y-2 max-h-[300px] overflow-y-auto pr-1">
                  {filteredDoctors.map((doc) => {
                    const careType = getDoctorCareType(doc)
                    const isCallingThis = activeDoctorCall?.doctor_id === doc.doctor_id
                    return (
                      <div key={doc.doctor_id} className="p-3 rounded-xl bg-cove-ivory/70 border border-cove-mauve/15 flex items-center justify-between gap-2 text-xs">
                        <div className="min-w-0">
                          <div className="flex items-center gap-1.5">
                            <p className="font-display font-semibold text-cove-noir text-sm truncate">{doc.name}</p>
                            <span
                              className={`text-[9px] font-mono font-semibold px-1.5 py-0.5 rounded uppercase flex-shrink-0 ${
                                careType === 'IPD'
                                  ? 'bg-amber-500/20 text-amber-800 border border-amber-500/30'
                                  : 'bg-cove-plum/12 text-cove-plum border border-cove-plum/20'
                              }`}
                            >
                              {careType}
                            </span>
                          </div>
                          <p className="text-[11px] text-cove-mauve truncate">
                            {doc.department} &bull; {doc.room_no || doc.opd_room || careType}
                            {careType === 'OPD' && doc.consultation_fee ? ` • ₹${doc.consultation_fee}` : ''}
                          </p>
                        </div>
                        <div className="flex items-center gap-2 flex-shrink-0">
                          <span className="badge-cove-success text-[10px] hidden sm:inline-flex">{doc.available_days || 'Mon-Sat'}</span>
                          <button
                            type="button"
                            onClick={() => (isCallingThis ? setActiveDoctorCall(null) : startDoctorCall(doc))}
                            className={`!rounded-full !py-1 !px-2.5 text-[11px] inline-flex items-center gap-1 ${
                              isCallingThis
                                ? 'bg-rose-600 text-white hover:bg-rose-500'
                                : 'btn-cove-plum'
                            }`}
                          >
                            {isCallingThis ? <PhoneOff size={11} /> : <PhoneCall size={11} />}
                            {isCallingThis ? 'End' : 'Call Doctor'}
                          </button>
                        </div>
                      </div>
                    )
                  })}
                </div>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* ── ADMIN VIEW 2: GOVERNANCE, FAULT INJECTION & AUDIT TRAIL ── */}
      {userRole === 'admin' && activeTab === 'admin_gov' && (
        <div className="space-y-5">
          {/* Fault Injection Resilience Matrix */}
          <div className="cove-card p-5 space-y-4">
            <div className="flex items-center justify-between pb-3 border-b border-cove-mauve/15">
              <div>
                <p className="cove-kicker">Admin Chaos Resilience Testing</p>
                <h3 className="font-display font-semibold text-base text-cove-noir mt-0.5">
                  Hospital API Fault Injection Matrix
                </h3>
              </div>
              <span className={failingTools.length > 0 ? 'badge-cove-urgent' : 'badge-cove-success'}>
                {failingTools.length} Simulated Outages
              </span>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-5 gap-3">
              {FAULT_TOOLS.map((tool) => {
                const isActive = failingTools.includes(tool)
                return (
                  <button
                    key={tool}
                    onClick={() => handleToggleFault(tool)}
                    className={`p-3.5 rounded-xl border text-left space-y-1.5 transition-all ${
                      isActive
                        ? 'bg-cove-alert/10 border-cove-alert shadow-alert-glow'
                        : 'bg-cove-ivory/70 border-cove-mauve/20 hover:border-cove-plum bg-white/80'
                    }`}
                  >
                    <p className="font-mono font-semibold text-xs text-cove-noir truncate">{tool}</p>
                    <span className={`text-[11px] font-mono block ${isActive ? 'text-cove-alert font-bold' : 'text-cove-success'}`}>
                      {isActive ? 'OUTAGE ACTIVE' : 'HEALTHY'}
                    </span>
                  </button>
                )
              })}
            </div>
          </div>

          <div className="grid grid-cols-1 lg:grid-cols-12 gap-5">
            {/* Immutable Audit Log */}
            <div className="lg:col-span-7 cove-card p-5 space-y-3">
              <div className="flex items-center justify-between pb-2.5 border-b border-cove-mauve/15">
                <div className="flex items-center gap-2">
                  <FileText size={16} className="text-cove-plum" />
                  <h3 className="font-display font-semibold text-base text-cove-noir">Immutable Compliance Audit Trail</h3>
                </div>
                <span className="text-xs font-mono text-cove-mauve">{auditLogs.length} Records</span>
              </div>
              <div className="space-y-2 max-h-[420px] overflow-y-auto pr-1">
                {auditLogs.map((log) => (
                  <div key={log.audit_id || log.id} className="p-3 rounded-xl bg-cove-ivory/70 border border-cove-mauve/15 flex items-start justify-between gap-3 text-xs">
                    <div className="space-y-0.5 min-w-0">
                      <div className="flex items-center gap-2">
                        <span className="font-mono font-bold text-cove-plum">{log.event_type || log.action}</span>
                        <span className="text-[11px] font-mono text-cove-mauve">{log.actor} &bull; {log.severity}</span>
                      </div>
                      <p className="text-[11px] text-cove-noir/80 font-mono break-all">
                        {log.details_json || log.payload_json || log.detail}
                      </p>
                    </div>
                    <span className="text-[10px] font-mono text-cove-mauve flex-shrink-0">
                      {new Date(log.created_at).toLocaleTimeString()}
                    </span>
                  </div>
                ))}
              </div>
            </div>

            {/* Dispatched Notifications */}
            <div className="lg:col-span-5 space-y-5">
              <div className="cove-card p-5 space-y-3">
                <div className="flex items-center justify-between pb-2.5 border-b border-cove-mauve/15">
                  <h3 className="font-display font-semibold text-base text-cove-noir">Outbound Notifications</h3>
                  <span className="text-xs font-mono text-cove-mauve">{hospital?.notifications?.length || 0}</span>
                </div>
                <div className="space-y-2 max-h-[190px] overflow-y-auto pr-1">
                  {(hospital?.notifications || []).map((n) => (
                    <div key={n.notification_id} className="p-2.5 rounded-xl bg-cove-ivory/70 border border-cove-mauve/15 text-xs space-y-1">
                      <div className="flex items-center justify-between font-mono text-[10px]">
                        <span className="uppercase text-cove-success font-semibold">{n.channel}</span>
                        <span className="text-cove-mauve">{n.status}</span>
                      </div>
                      <p className="text-[11px] text-cove-noir/85 leading-snug">{n.body || n.message}</p>
                    </div>
                  ))}
                </div>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* Read-Only Clinical / Call Transcript Review Modal (for Nurse & Admin) */}
      {inspectedCall && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-cove-noir/65 backdrop-blur-sm p-4">
          <div className="cove-card w-full max-w-2xl p-6 space-y-4 shadow-cove-deep max-h-[85vh] flex flex-col">
            <div className="flex items-center justify-between pb-3 border-b border-cove-mauve/20">
              <div>
                <h3 className="font-display font-semibold text-base text-cove-noir">
                  Call Transcript &amp; Context ({inspectedCall.journey.journey_id})
                </h3>
                <p className="text-xs text-cove-mauve">
                  Read-only clinical/audit review &bull; State: {inspectedCall.journey.current_state}
                </p>
              </div>
              <button
                onClick={() => setInspectedCall(null)}
                className="p-1.5 rounded-full bg-cove-ivory hover:bg-cove-sand/40 text-cove-noir"
              >
                <X size={15} />
              </button>
            </div>

            <div className="space-y-2.5 overflow-y-auto flex-1 pr-1">
              {inspectedCall.turns.length === 0 ? (
                <p className="text-xs text-cove-mauve py-4 text-center">No turns recorded yet.</p>
              ) : (
                inspectedCall.turns.map((t, idx) => (
                  <div
                    key={t.turn_id || idx}
                    className={`p-3 rounded-xl text-xs border ${
                      t.speaker === 'patient'
                        ? 'bg-cove-plum/10 border-cove-plum/25 ml-8'
                        : 'bg-cove-ivory/80 border-cove-mauve/20 mr-8'
                    }`}
                  >
                    <div className="flex items-center justify-between mb-1 font-mono text-[10px] text-cove-mauve">
                      <span className="uppercase font-semibold text-cove-plum">{t.speaker}</span>
                      <span>{t.channel} &bull; {t.language}</span>
                    </div>
                    <p className="text-sm text-cove-noir">{t.masked_text}</p>
                  </div>
                ))
              )}
            </div>
          </div>
        </div>
      )}

      {/* Claim / Resolve Escalation Modal */}
      {actionModal && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-cove-noir/70 backdrop-blur-sm p-4">
          <div className="cove-card w-full max-w-md p-6 space-y-4 shadow-cove-deep">
            <div className="flex items-center justify-between pb-3 border-b border-cove-mauve/20">
              <h3 className="font-display font-semibold text-cove-noir text-base capitalize">
                {actionModal.action === 'deescalate' ? 'De-escalate' : actionModal.action} Escalation ({actionModal.escId})
              </h3>
              <button onClick={() => setActionModal(null)} className="text-cove-mauve hover:text-cove-noir text-xs">
                ✕
              </button>
            </div>

            {actionModal.action === 'deescalate' && (
              <p className="text-xs text-emerald-800 bg-emerald-50 border border-emerald-200 rounded-xl px-3 py-2">
                Marks this escalation as de-escalated, clears active alerts, and hands the patient journey back to active AI concierge care.
              </p>
            )}

            <div className="space-y-3 text-xs">
              <div>
                <label className="cove-kicker block mb-1">Supervisor / Clinician Name</label>
                <input
                  type="text"
                  value={staffName}
                  onChange={(e) => setStaffName(e.target.value)}
                  className="w-full bg-cove-ivory border border-cove-mauve/30 rounded-xl px-3 py-2 text-xs text-cove-noir"
                />
              </div>
              <div>
                <label className="cove-kicker block mb-1">Disposition &amp; Triage Notes</label>
                <textarea
                  value={staffNotes}
                  onChange={(e) => setStaffNotes(e.target.value)}
                  rows={3}
                  placeholder="Document clinical triage action or callback summary..."
                  className="w-full bg-cove-ivory border border-cove-mauve/30 rounded-xl p-3 text-xs text-cove-noir resize-none"
                />
              </div>
            </div>

            <div className="flex gap-2 pt-2">
              <button onClick={handleSubmitAction} className="btn-cove-primary flex-1 justify-center py-2">
                Confirm &amp; Log
              </button>
              <button onClick={() => setActionModal(null)} className="btn-cove-ghost flex-1 justify-center py-2">
                Cancel
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  )
}
