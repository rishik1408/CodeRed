import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { AnimatePresence, motion } from 'framer-motion'
import {
  Activity,
  ArrowRightLeft,
  Bot,
  Calendar,
  Check,
  ChevronDown,
  Clock,
  FileText,
  History,
  LogOut,
  MessageSquare,
  Phone,
  PhoneCall,
  Search,
  ShieldAlert,
  ShieldCheck,
  User,
  Users,
  Wrench,
} from 'lucide-react'
import { api, isStaticPagesHost } from '../lib/api'

export const AI_WORKFLOW_STAGES: {
  id: string
  label: string
  short: string
}[] = [
  { id: 'CALL_STARTED', label: 'Call Started', short: 'Start' },
  { id: 'INTENT_CLASSIFIED', label: 'Intent Classified', short: 'Intent' },
  { id: 'VERIFICATION_OR_REGISTRATION', label: 'Verify / Register', short: 'Verify' },
  { id: 'PRE_VISIT_INTAKE', label: 'Pre-Visit Intake', short: 'Intake' },
  { id: 'APPOINTMENT_ORCHESTRATION', label: 'Appointment Slot', short: 'Book' },
  { id: 'CONFIRMATION_AND_PREP', label: 'Confirm & Prep', short: 'Prep' },
  { id: 'IN_HOSPITAL_COORDINATION', label: 'OPD Queue Check-In', short: 'OPD' },
  { id: 'POST_VISIT_FOLLOWUP', label: 'Post-Visit Follow-Up', short: 'Follow-Up' },
  { id: 'COMPLETED', label: 'Journey Completed', short: 'Done' },
]

export interface MaskedPatientRecord {
  patient_id: string
  full_name: string
  phone: string
  dob: string
  gender?: string
  preferred_language?: string
  aadhaar_last4?: string
  insurance_tpa?: string
  emergency_contact_name?: string
  emergency_contact_phone?: string
  allergies?: string
  created_at?: string
}

export interface PatientJourneySummary {
  journey_id: string
  patient_id?: string | null
  active_channel: string
  language: string
  current_state: string
  intent?: string
  intent_category?: string
  verified?: number
  slots?: Record<string, unknown>
  intake?: Record<string, unknown>
  turn_count?: number
  status?: string
  created_at?: string
  updated_at?: string
}

interface PatientDirectoryEntry {
  patient: MaskedPatientRecord
  latest_journey: PatientJourneySummary | null
  journey_count: number
  appointment_count: number
  report_count: number
  open_escalation_count: number
}

interface PatientTurn {
  turn_id: number
  journey_id: string
  channel: string
  speaker: string
  language: string
  masked_text: string
  interrupted?: number
  latency_json?: string
  created_at: string
}

interface ToolCallEntry {
  call_id: number
  tool_name: string
  masked_args_json: string
  result_json: string
  status: string
  latency_ms: number
  created_at: string
}

interface EscalationEntry {
  escalation_id: string
  journey_id: string
  urgency: string
  reason: string
  matched_triggers_json: string
  summary: string
  status: string
  assigned_staff?: string
  staff_notes?: string
  created_at: string
}

interface PatientDetailPayload {
  patient: MaskedPatientRecord
  appointments: {
    appointment_id: string
    doctor_name: string
    doctor_qualification?: string
    room_no?: string
    department: string
    slot_date: string
    slot_time: string
    visit_type?: string
    status: string
    prep_sent?: number
    token_number?: string
    no_show_risk?: number
    notes?: string
  }[]
  reports_and_billing: {
    record_id: string
    record_type: string
    title: string
    status: string
    amount_inr: number
    summary: string
    updated_at: string
  }[]
  notifications: {
    notification_id: string
    channel: string
    message_type: string
    body: string
    status: string
    created_at: string
  }[]
  patient_escalations: EscalationEntry[]
  journeys: PatientJourneySummary[]
  selected_journey: PatientJourneySummary | null
  turns: PatientTurn[]
  tool_calls: ToolCallEntry[]
  escalations: EscalationEntry[]
  audit_logs: {
    audit_id: number
    event_type: string
    actor: string
    severity: string
    details_json: string
    created_at: string
  }[]
}

interface UnlinkedJourneyDetailPayload {
  journey: PatientJourneySummary
  turns: PatientTurn[]
  tool_calls: ToolCallEntry[]
  escalations: EscalationEntry[]
  notifications: PatientDetailPayload['notifications']
  audit_logs?: PatientDetailPayload['audit_logs']
}

interface SupervisorPatientExplorerProps {
  refreshNonce: number
  userRole: 'staff' | 'nurse' | 'admin'
  onOpenInDesk?: (journeyId: string) => void
  onStartCall?: (journeyId: string) => void
  callState?: string
  initialPatientId?: string | null
}

function getStageProgress(state?: string) {
  if (!state) {
    return { index: -1, pct: 0, label: 'No AI session yet', isEscalated: false }
  }
  if (state === 'ESCALATED_TO_HUMAN') {
    return { index: -1, pct: 100, label: 'Escalated to Human Staff', isEscalated: true }
  }
  const idx = AI_WORKFLOW_STAGES.findIndex((s) => s.id === state)
  if (idx === -1) {
    return { index: 0, pct: 12, label: state.replace(/_/g, ' '), isEscalated: false }
  }
  const pct = Math.round(((idx + 1) / AI_WORKFLOW_STAGES.length) * 100)
  return { index: idx, pct, label: AI_WORKFLOW_STAGES[idx].label, isEscalated: false }
}

function formatLatency(latencyJson?: string): string | null {
  if (!latencyJson) return null
  try {
    const parsed = JSON.parse(latencyJson)
    if (typeof parsed?.total_ms === 'number') return `${Math.round(parsed.total_ms)}ms`
  } catch {}
  return null
}

function getJourneyCareType(
  journey?: PatientJourneySummary | null,
  openEscalationCount = 0
): 'OPD' | 'IPD' {
  if (!journey) return openEscalationCount > 0 ? 'IPD' : 'OPD'
  const slots = (journey.slots || {}) as Record<string, unknown>
  const explicit = String(slots.care_type || slots.visit_type || slots.admission_type || '').toUpperCase()
  if (explicit === 'IPD' || explicit === 'INPATIENT') return 'IPD'
  if (explicit === 'OPD' || explicit === 'OUTPATIENT') return 'OPD'
  const text = `${journey.intent || ''} ${slots.department || ''} ${slots.ward || ''} ${slots.room_no || ''}`.toLowerCase()
  if (
    journey.current_state === 'ESCALATED_TO_HUMAN' ||
    openEscalationCount > 0 ||
    /\b(ipd|inpatient|ward|icu|ccu|nicu|admit|admission|emergency|bed|ot|surgery)\b/.test(text)
  ) {
    return 'IPD'
  }
  return 'OPD'
}

export default function SupervisorPatientExplorer({
  refreshNonce,
  userRole,
  onOpenInDesk,
  onStartCall,
  callState = 'idle',
  initialPatientId,
}: SupervisorPatientExplorerProps) {
  const [directory, setDirectory] = useState<PatientDirectoryEntry[]>([])
  const [unlinkedJourneys, setUnlinkedJourneys] = useState<PatientJourneySummary[]>([])
  const [searchQuery, setSearchQuery] = useState('')
  const [filterMode, setFilterMode] = useState<'all' | 'active' | 'escalated'>('all')
  const [careFilter, setCareFilter] = useState<'all' | 'opd' | 'ipd'>('all')

  const [selectedTarget, setSelectedTarget] = useState<
    { kind: 'patient'; id: string; journeyId?: string } | { kind: 'unlinked'; id: string } | null
  >(initialPatientId ? { kind: 'patient', id: initialPatientId } : null)

  const [patientDetail, setPatientDetail] = useState<PatientDetailPayload | null>(null)
  const [unlinkedDetail, setUnlinkedDetail] = useState<UnlinkedJourneyDetailPayload | null>(null)
  const [detailTab, setDetailTab] = useState<'chat' | 'records' | 'tools'>(
    userRole === 'nurse' ? 'records' : 'chat'
  )
  const [careOverrides, setCareOverrides] = useState<Record<string, 'OPD' | 'IPD'>>(() => {
    try {
      const raw = window.localStorage.getItem('cove_patient_care_overrides')
      return raw ? (JSON.parse(raw) as Record<string, 'OPD' | 'IPD'>) : {}
    } catch {
      return {}
    }
  })
  const [dischargedIds, setDischargedIds] = useState<Record<string, string>>(() => {
    try {
      const raw = window.localStorage.getItem('cove_patient_discharged_ids')
      return raw ? (JSON.parse(raw) as Record<string, string>) : {}
    } catch {
      return {}
    }
  })
  const [openSections, setOpenSections] = useState<Record<'appointments' | 'reports' | 'notifications', boolean>>({
    appointments: false,
    reports: false,
    notifications: false,
  })
  const [careToast, setCareToast] = useState<string | null>(null)
  const [loadingList, setLoadingList] = useState(false)
  const [loadingDetail, setLoadingDetail] = useState(false)

  const resolveCareType = useCallback(
    (id: string | undefined, journey?: PatientJourneySummary | null, openEsc = 0): 'OPD' | 'IPD' => {
      if (id && careOverrides[id]) return careOverrides[id]
      return getJourneyCareType(journey, openEsc)
    },
    [careOverrides]
  )

  const handleConvertToIpd = useCallback((id: string, name: string) => {
    setCareOverrides((prev) => {
      const next = { ...prev, [id]: 'IPD' as const }
      try {
        window.localStorage.setItem('cove_patient_care_overrides', JSON.stringify(next))
      } catch {}
      return next
    })
    setDischargedIds((prev) => {
      if (!prev[id]) return prev
      const next = { ...prev }
      delete next[id]
      try {
        window.localStorage.setItem('cove_patient_discharged_ids', JSON.stringify(next))
      } catch {}
      return next
    })
    setCareToast(`${name} converted from OPD to IPD`)
    window.setTimeout(() => setCareToast(null), 3500)
  }, [])

  const handleDischargeIpd = useCallback((id: string, name: string) => {
    setCareOverrides((prev) => {
      const next = { ...prev, [id]: 'OPD' as const }
      try {
        window.localStorage.setItem('cove_patient_care_overrides', JSON.stringify(next))
      } catch {}
      return next
    })
    setDischargedIds((prev) => {
      const next = { ...prev, [id]: new Date().toLocaleTimeString() }
      try {
        window.localStorage.setItem('cove_patient_discharged_ids', JSON.stringify(next))
      } catch {}
      return next
    })
    setCareToast(`${name} discharged from IPD`)
    window.setTimeout(() => setCareToast(null), 3500)
  }, [])

  const toggleSection = useCallback((key: 'appointments' | 'reports' | 'notifications') => {
    setOpenSections((prev) => ({ ...prev, [key]: !prev[key] }))
  }, [])

  const chatEndRef = useRef<HTMLDivElement | null>(null)

  const fetchDirectory = useCallback(async () => {
    if (isStaticPagesHost()) return
    setLoadingList(true)
    try {
      const res = await api<{
        patients: PatientDirectoryEntry[]
        unlinked_journeys: PatientJourneySummary[]
      }>('/api/patients')
      setDirectory(res.patients || [])
      setUnlinkedJourneys(res.unlinked_journeys || [])

      setSelectedTarget((prev) => {
        if (prev) return prev
        if (res.patients?.length) {
          return { kind: 'patient', id: res.patients[0].patient.patient_id }
        }
        if (res.unlinked_journeys?.length) {
          return { kind: 'unlinked', id: res.unlinked_journeys[0].journey_id }
        }
        return null
      })
    } catch {
      // ignore transient poll failures
    } finally {
      setLoadingList(false)
    }
  }, [])

  const fetchSelectedDetail = useCallback(async () => {
    if (isStaticPagesHost() || !selectedTarget) return
    setLoadingDetail(true)
    try {
      if (selectedTarget.kind === 'patient') {
        const q = selectedTarget.journeyId ? `?journey_id=${encodeURIComponent(selectedTarget.journeyId)}` : ''
        const detail = await api<PatientDetailPayload>(
          `/api/patients/${encodeURIComponent(selectedTarget.id)}${q}`
        )
        setPatientDetail(detail)
        setUnlinkedDetail(null)
      } else {
        const detail = await api<UnlinkedJourneyDetailPayload>(
          `/api/journeys/${encodeURIComponent(selectedTarget.id)}`
        )
        setUnlinkedDetail(detail)
        setPatientDetail(null)
      }
    } catch {
      // ignore
    } finally {
      setLoadingDetail(false)
    }
  }, [selectedTarget])

  useEffect(() => {
    fetchDirectory()
  }, [fetchDirectory, refreshNonce])

  useEffect(() => {
    fetchSelectedDetail()
  }, [fetchSelectedDetail, refreshNonce])

  useEffect(() => {
    if (initialPatientId) {
      setSelectedTarget({ kind: 'patient', id: initialPatientId })
    }
  }, [initialPatientId])

  useEffect(() => {
    if (detailTab === 'chat') {
      chatEndRef.current?.scrollIntoView({ behavior: 'smooth', block: 'nearest' })
    }
  }, [patientDetail?.turns?.length, unlinkedDetail?.turns?.length, detailTab])

  const opdPatientCount = useMemo(
    () =>
      directory.filter(
        (item) => resolveCareType(item.patient.patient_id, item.latest_journey, item.open_escalation_count) === 'OPD'
      ).length,
    [directory, resolveCareType]
  )
  const ipdPatientCount = useMemo(
    () =>
      directory.filter(
        (item) => resolveCareType(item.patient.patient_id, item.latest_journey, item.open_escalation_count) === 'IPD'
      ).length,
    [directory, resolveCareType]
  )

  const filteredPatients = useMemo(() => {
    const q = searchQuery.trim().toLowerCase()
    return directory.filter((item) => {
      const p = item.patient
      const lj = item.latest_journey
      const care = resolveCareType(p.patient_id, lj, item.open_escalation_count)
      if (careFilter === 'opd' && care !== 'OPD') return false
      if (careFilter === 'ipd' && care !== 'IPD') return false
      if (filterMode === 'active' && !lj) return false
      if (
        filterMode === 'escalated' &&
        lj?.current_state !== 'ESCALATED_TO_HUMAN' &&
        item.open_escalation_count === 0
      ) {
        return false
      }
      if (!q) return true
      return (
        p.full_name.toLowerCase().includes(q) ||
        p.patient_id.toLowerCase().includes(q) ||
        (p.phone || '').toLowerCase().includes(q) ||
        (lj?.current_state || '').toLowerCase().includes(q) ||
        (lj?.intent || '').toLowerCase().includes(q)
      )
    })
  }, [directory, searchQuery, filterMode, careFilter, resolveCareType])

  const filteredUnlinked = useMemo(() => {
    const q = searchQuery.trim().toLowerCase()
    return unlinkedJourneys.filter((j) => {
      const care = resolveCareType(j.journey_id, j, j.current_state === 'ESCALATED_TO_HUMAN' ? 1 : 0)
      if (careFilter === 'opd' && care !== 'OPD') return false
      if (careFilter === 'ipd' && care !== 'IPD') return false
      if (filterMode === 'escalated' && j.current_state !== 'ESCALATED_TO_HUMAN') return false
      if (!q) return true
      const callerName = String((j.slots as Record<string, unknown>)?.full_name || '')
      return (
        j.journey_id.toLowerCase().includes(q) ||
        callerName.toLowerCase().includes(q) ||
        j.current_state.toLowerCase().includes(q)
      )
    })
  }, [unlinkedJourneys, searchQuery, filterMode, careFilter, resolveCareType])

  const activeJourney: PatientJourneySummary | null =
    selectedTarget?.kind === 'patient'
      ? patientDetail?.selected_journey ?? null
      : unlinkedDetail?.journey ?? null

  const activeTurns: PatientTurn[] =
    selectedTarget?.kind === 'patient'
      ? patientDetail?.turns ?? []
      : unlinkedDetail?.turns ?? []

  const activeTools: ToolCallEntry[] =
    selectedTarget?.kind === 'patient'
      ? patientDetail?.tool_calls ?? []
      : unlinkedDetail?.tool_calls ?? []

  const activeEscalations: EscalationEntry[] =
    selectedTarget?.kind === 'patient'
      ? patientDetail?.escalations ?? []
      : unlinkedDetail?.escalations ?? []

  const activeAuditLogs =
    selectedTarget?.kind === 'patient'
      ? patientDetail?.audit_logs ?? []
      : unlinkedDetail?.audit_logs ?? []

  const progress = getStageProgress(activeJourney?.current_state)

  return (
    <div className="cove-card p-5 space-y-4">
      {/* Top Banner */}
      <div className="flex flex-wrap items-center justify-between gap-3 pb-3 border-b border-cove-mauve/20">
        <div className="flex items-center gap-2.5">
          <div className="w-9 h-9 rounded-xl bg-cove-plum/12 text-cove-plum flex items-center justify-center">
            <Users size={18} />
          </div>
          <div>
            <h3 className="font-display font-semibold text-base text-cove-noir">
              All Patients &amp; Live AI Journey Monitor
            </h3>
            <p className="text-xs text-cove-mauve">
              Click any patient to inspect live AI chat, hospital records, and exact workflow stage progress
            </p>
          </div>
        </div>
        <div className="flex items-center gap-2 text-xs font-mono">
          <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full bg-cove-success/10 text-cove-success font-medium">
            <span className="w-2 h-2 rounded-full bg-cove-success animate-pulse" />
            Live Sync
          </span>
          <span className="badge-cove-neutral">{directory.length} Patients</span>
          <span className="px-2.5 py-1 rounded-full bg-cove-plum/10 text-cove-plum font-medium">OPD: {opdPatientCount}</span>
          <span className="px-2.5 py-1 rounded-full bg-amber-500/15 text-amber-800 font-medium">IPD: {ipdPatientCount}</span>
          {unlinkedJourneys.length > 0 && (
            <span className="badge-cove-warning">{unlinkedJourneys.length} Active Walk-In / Unlinked Calls</span>
          )}
        </div>
      </div>

      {/* Master-Detail Grid */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-5 items-start">
        {/* LEFT 4 COLS: ALL PATIENTS LIST */}
        <div className="lg:col-span-4 space-y-3">
          <div className="relative">
            <Search size={14} className="absolute left-3 top-1/2 -translate-y-1/2 text-cove-mauve" />
            <input
              type="text"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder="Search name, UHID, phone, or state..."
              className="w-full bg-cove-ivory border border-cove-mauve/25 rounded-full pl-9 pr-3 py-1.5 text-xs text-cove-noir focus:outline-none focus:border-cove-plum"
            />
          </div>

          <div className="flex flex-wrap items-center gap-1.5 text-[11px]">
            {(
              [
                ['all', 'All'],
                ['active', 'Has AI Chat'],
                ['escalated', 'Escalated'],
              ] as const
            ).map(([key, label]) => (
              <button
                key={key}
                type="button"
                onClick={() => setFilterMode(key)}
                className={`px-2.5 py-1 rounded-full border transition-all ${
                  filterMode === key
                    ? 'bg-cove-noir text-cove-ivory border-cove-noir font-medium'
                    : 'bg-cove-ivory/80 text-cove-mauve border-cove-mauve/20 hover:text-cove-noir'
                }`}
              >
                {label}
              </button>
            ))}
            <span className="mx-0.5 text-cove-mauve/40">|</span>
            {(
              [
                ['all', 'All Care'],
                ['opd', 'OPD'],
                ['ipd', 'IPD'],
              ] as const
            ).map(([key, label]) => (
              <button
                key={key}
                type="button"
                onClick={() => setCareFilter(key)}
                className={`px-2.5 py-1 rounded-full border transition-all ${
                  careFilter === key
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

          <div className="space-y-2 max-h-[580px] overflow-y-auto pr-1">
            {loadingList && directory.length === 0 ? (
              <p className="text-xs text-cove-mauve py-6 text-center">Loading patient directory…</p>
            ) : (
              <>
                {filteredPatients.map((item) => {
                  const p = item.patient
                  const lj = item.latest_journey
                  const st = getStageProgress(lj?.current_state)
                  const isSelected = selectedTarget?.kind === 'patient' && selectedTarget.id === p.patient_id
                  const isEscalated = st.isEscalated || item.open_escalation_count > 0
                  const careType = resolveCareType(p.patient_id, lj, item.open_escalation_count)

                  return (
                    <button
                      key={p.patient_id}
                      type="button"
                      onClick={() => setSelectedTarget({ kind: 'patient', id: p.patient_id })}
                      className={`w-full text-left p-3 rounded-xl border transition-all space-y-2 ${
                        isSelected
                          ? 'bg-cove-plum/10 border-cove-plum shadow-sm'
                          : isEscalated
                          ? 'bg-cove-alert/5 border-cove-alert/35 hover:border-cove-alert'
                          : 'bg-cove-ivory/70 border-cove-mauve/15 hover:border-cove-plum/40 hover:bg-white'
                      }`}
                    >
                      <div className="flex items-start justify-between gap-2">
                        <div className="min-w-0">
                          <div className="flex items-center gap-1.5">
                            <p className="font-display font-semibold text-sm text-cove-noir truncate">
                              {p.full_name}
                            </p>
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
                          <p className="text-[11px] font-mono text-cove-mauve">
                            {p.patient_id}
                          </p>
                        </div>
                        {isEscalated ? (
                          <span className="badge-cove-urgent text-[10px] flex-shrink-0">Escalated</span>
                        ) : lj ? (
                          <span
                            className={`text-[10px] font-mono px-2 py-0.5 rounded-full flex-shrink-0 ${
                              lj.status === 'ACTIVE'
                                ? 'bg-cove-success/15 text-cove-success font-medium'
                                : 'bg-cove-plum/15 text-cove-plum'
                            }`}
                          >
                            {lj.status === 'ACTIVE' ? 'Live AI' : 'Logged'}
                          </span>
                        ) : (
                          <span className="text-[10px] font-mono text-cove-mauve/80 px-2 py-0.5 rounded-full bg-cove-mauve/10 flex-shrink-0">
                            EHR Only
                          </span>
                        )}
                      </div>

                      {/* Mini AI Progress Bar */}
                      <div className="space-y-1">
                        <div className="flex items-center justify-between text-[10px] font-mono">
                          <span className={isEscalated ? 'text-cove-alert font-medium' : 'text-cove-plum'}>
                            {lj ? st.label : 'No active AI conversation'}
                          </span>
                          {lj && !st.isEscalated && (
                            <span className="text-cove-mauve">
                              Step {st.index + 1}/{AI_WORKFLOW_STAGES.length}
                            </span>
                          )}
                        </div>
                        <div className="w-full h-1.5 rounded-full bg-cove-mauve/15 overflow-hidden">
                          <div
                            className={`h-full rounded-full transition-all ${
                              isEscalated
                                ? 'bg-cove-alert'
                                : st.index === AI_WORKFLOW_STAGES.length - 1
                                ? 'bg-cove-success'
                                : 'bg-cove-plum'
                            }`}
                            style={{ width: `${lj ? Math.max(10, st.pct) : 0}%` }}
                          />
                        </div>
                      </div>

                      <div className="flex items-center justify-between text-[10px] font-mono text-cove-mauve pt-0.5">
                        <span>{item.appointment_count} appts &bull; {item.report_count} reports</span>
                        <span>{lj ? `${lj.turn_count || 0} turns (${lj.active_channel})` : p.insurance_tpa || 'Self-Pay'}</span>
                      </div>
                    </button>
                  )
                })}

                {filteredUnlinked.length > 0 && (
                  <div className="pt-2 space-y-2">
                    <p className="text-[10px] font-mono uppercase tracking-wider text-cove-mauve px-1">
                      Unlinked Live Calls (Pre-Registration)
                    </p>
                    {filteredUnlinked.map((j) => {
                      const st = getStageProgress(j.current_state)
                      const callerName = String((j.slots as Record<string, unknown>)?.full_name || 'Unidentified Caller')
                      const isSelected = selectedTarget?.kind === 'unlinked' && selectedTarget.id === j.journey_id
                      return (
                        <button
                          key={j.journey_id}
                          type="button"
                          onClick={() => setSelectedTarget({ kind: 'unlinked', id: j.journey_id })}
                          className={`w-full text-left p-3 rounded-xl border transition-all space-y-1.5 ${
                            isSelected
                              ? 'bg-cove-plum/10 border-cove-plum shadow-sm'
                              : 'bg-cove-sand/15 border-cove-sand/40 hover:bg-cove-sand/25'
                          }`}
                        >
                          <div className="flex items-center justify-between gap-2">
                            <span className="font-display font-semibold text-xs text-cove-noir truncate">
                              {callerName}
                            </span>
                            <span className="font-mono text-[10px] text-cove-plum">{j.journey_id}</span>
                          </div>
                          <div className="flex items-center justify-between text-[10px] font-mono text-cove-mauve">
                            <span className={st.isEscalated ? 'text-cove-alert font-medium' : 'text-cove-plum'}>
                              {st.label}
                            </span>
                            <span>{j.turn_count || 0} turns &bull; {j.active_channel}</span>
                          </div>
                        </button>
                      )
                    })}
                  </div>
                )}

                {filteredPatients.length === 0 && filteredUnlinked.length === 0 && (
                  <p className="text-xs text-cove-mauve py-6 text-center">
                    No patients match "{searchQuery}".
                  </p>
                )}
              </>
            )}
          </div>
        </div>

        {/* RIGHT 8 COLS: SELECTED PATIENT LIVE CHAT, RECORDS & AI PROGRESS */}
        <div className="lg:col-span-8 space-y-4">
          {!selectedTarget || (!patientDetail && !unlinkedDetail) ? (
            <div className="rounded-2xl border border-dashed border-cove-mauve/30 bg-cove-ivory/50 p-10 text-center text-sm text-cove-mauve">
              {loadingDetail ? 'Loading patient journey & records…' : 'Select a patient from the list to inspect their live chat, records, and AI progress.'}
            </div>
          ) : (
            <>
              {/* Patient / Caller Summary Header */}
              <div className="rounded-2xl border border-cove-mauve/20 bg-cove-ivory/75 p-4 space-y-3">
                <div className="flex flex-wrap items-start justify-between gap-3">
                  <div className="flex items-start gap-3">
                    <div className="w-11 h-11 rounded-2xl bg-cove-plum text-cove-ivory flex items-center justify-center flex-shrink-0">
                      <User size={20} />
                    </div>
                    <div>
                      <div className="flex flex-wrap items-center gap-2">
                        <h4 className="font-display font-bold text-lg text-cove-noir">
                          {patientDetail
                            ? patientDetail.patient.full_name
                            : String((activeJourney?.slots as Record<string, unknown>)?.full_name || 'Unidentified Caller')}
                        </h4>
                        <span className="font-mono text-xs px-2 py-0.5 rounded-full bg-white border border-cove-mauve/25 text-cove-plum">
                          {patientDetail ? patientDetail.patient.patient_id : activeJourney?.journey_id}
                        </span>
                        {(() => {
                          const targetId = patientDetail ? patientDetail.patient.patient_id : activeJourney?.journey_id
                          const careType = resolveCareType(
                            targetId,
                            activeJourney,
                            activeEscalations.filter((e) => e.status === 'OPEN').length
                          )
                          const dischargedAt = targetId ? dischargedIds[targetId] : undefined
                          return (
                            <>
                              <span
                                className={`text-[10px] font-mono font-semibold px-2 py-0.5 rounded-full uppercase ${
                                  careType === 'IPD'
                                    ? 'bg-amber-500/20 text-amber-800 border border-amber-500/30'
                                    : 'bg-cove-plum/12 text-cove-plum border border-cove-plum/20'
                                }`}
                              >
                                {careType} Patient
                              </span>
                              {dischargedAt && (
                                <span className="badge-cove-success text-[10px]">Discharged</span>
                              )}
                            </>
                          )
                        })()}
                        {patientDetail?.patient.insurance_tpa && (
                          <span className="badge-cove-neutral text-[10px]">
                            {patientDetail.patient.insurance_tpa}
                          </span>
                        )}
                      </div>
                      <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-xs text-cove-mauve mt-1">
                        {patientDetail && (
                          <>
                            <span className="inline-flex items-center gap-1 font-mono">
                              <Phone size={11} /> {patientDetail.patient.phone}
                            </span>
                            <span>DOB: {patientDetail.patient.dob}</span>
                            <span>Gender: {patientDetail.patient.gender || 'Unspecified'}</span>
                            <span>Lang: {(patientDetail.patient.preferred_language || 'en').toUpperCase()}</span>
                            <span className="text-cove-plum font-medium">
                              Allergies: {patientDetail.patient.allergies || 'None reported'}
                            </span>
                          </>
                        )}
                        {!patientDetail && activeJourney && (
                          <span className="font-mono">
                            Channel: {activeJourney.active_channel} &bull; Language: {activeJourney.language}
                          </span>
                        )}
                      </div>
                    </div>
                  </div>

                  <div className="flex flex-wrap items-center gap-2">
                    {userRole === 'nurse' && (() => {
                      const targetId = patientDetail
                        ? patientDetail.patient.patient_id
                        : activeJourney?.journey_id
                      const targetName = patientDetail
                        ? patientDetail.patient.full_name
                        : String((activeJourney?.slots as Record<string, unknown>)?.full_name || 'Patient')
                      if (!targetId) return null
                      const careType = resolveCareType(
                        targetId,
                        activeJourney,
                        activeEscalations.filter((e) => e.status === 'OPEN').length
                      )
                      return careType === 'OPD' ? (
                        <button
                          type="button"
                          onClick={() => handleConvertToIpd(targetId, targetName)}
                          className="!rounded-full !py-1.5 !px-3.5 text-xs inline-flex items-center gap-1.5 bg-amber-600 hover:bg-amber-700 text-white font-semibold shadow-sm transition-colors"
                        >
                          <ArrowRightLeft size={13} />
                          Convert OPD &rarr; IPD
                        </button>
                      ) : (
                        <button
                          type="button"
                          onClick={() => handleDischargeIpd(targetId, targetName)}
                          className="!rounded-full !py-1.5 !px-3.5 text-xs inline-flex items-center gap-1.5 bg-emerald-600 hover:bg-emerald-700 text-white font-semibold shadow-sm transition-colors"
                        >
                          <LogOut size={13} />
                          Discharge IPD
                        </button>
                      )
                    })()}

                    {onStartCall && activeJourney && (
                      <button
                        type="button"
                        onClick={() => onStartCall(activeJourney.journey_id)}
                        disabled={callState !== 'idle'}
                        className={`!rounded-full !py-1.5 !px-3.5 text-xs inline-flex items-center gap-1.5 disabled:opacity-50 ${
                          progress.isEscalated
                            ? 'bg-cove-alert hover:bg-red-700 text-white font-semibold shadow-sm'
                            : 'btn-cove-plum'
                        }`}
                      >
                        <PhoneCall size={13} />
                        {progress.isEscalated ? 'Join Escalated Call' : 'Call Patient'}
                      </button>
                    )}

                    {userRole === 'staff' && onOpenInDesk && activeJourney && (
                      <button
                        type="button"
                        onClick={() => onOpenInDesk(activeJourney.journey_id)}
                        className="btn-cove-primary !rounded-full !py-1.5 !px-3.5 text-xs"
                      >
                        Take Over in Desk
                      </button>
                    )}
                  </div>
                </div>

                {/* HOW FAR THE AI HAS TAKEN THE PATIENT */}
                <div className="pt-2 border-t border-cove-mauve/15 space-y-2.5">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div className="flex items-center gap-2">
                      <Bot size={15} className="text-cove-plum" />
                      <span className="text-xs font-semibold text-cove-noir">
                        How Far the AI Has Taken This Patient
                      </span>
                      {activeJourney && (
                        <span
                          className={`text-[11px] font-mono px-2.5 py-0.5 rounded-full ${
                            progress.isEscalated
                              ? 'bg-cove-alert text-white font-semibold'
                              : 'bg-cove-plum/12 text-cove-plum font-medium'
                          }`}
                        >
                          {progress.label}
                          {!progress.isEscalated && progress.index >= 0
                            ? ` (${progress.index + 1}/${AI_WORKFLOW_STAGES.length} • ${progress.pct}%)`
                            : ''}
                        </span>
                      )}
                    </div>

                    {patientDetail && patientDetail.journeys.length > 1 && (
                      <div className="flex items-center gap-1.5 text-xs">
                        <span className="text-cove-mauve font-mono text-[11px]">Session:</span>
                        <select
                          value={activeJourney?.journey_id || ''}
                          onChange={(e) =>
                            setSelectedTarget({
                              kind: 'patient',
                              id: patientDetail.patient.patient_id,
                              journeyId: e.target.value,
                            })
                          }
                          className="bg-white border border-cove-mauve/30 rounded-full px-2.5 py-1 text-[11px] font-mono text-cove-noir focus:outline-none focus:border-cove-plum"
                        >
                          {patientDetail.journeys.map((j) => (
                            <option key={j.journey_id} value={j.journey_id}>
                              {j.journey_id} ({j.current_state} • {j.turn_count || 0} turns)
                            </option>
                          ))}
                        </select>
                      </div>
                    )}
                  </div>

                  {/* 9-Stage Visual Stepper */}
                  {activeJourney ? (
                    <>
                      <div className="overflow-x-auto pb-1">
                        <div className="flex items-center justify-between gap-1 min-w-[660px] bg-white rounded-xl p-2 border border-cove-mauve/20">
                          {AI_WORKFLOW_STAGES.map((stage, idx) => {
                            const isCurrent = !progress.isEscalated && activeJourney.current_state === stage.id
                            const isPassed = !progress.isEscalated && progress.index > idx
                            return (
                              <React.Fragment key={stage.id}>
                                <div
                                  className={`flex items-center gap-1.5 px-2 py-1 rounded-lg text-[11px] whitespace-nowrap ${
                                    isCurrent
                                      ? 'bg-cove-noir text-cove-ivory font-semibold'
                                      : isPassed
                                      ? 'bg-cove-success/10 text-cove-success font-medium'
                                      : 'text-cove-mauve'
                                  }`}
                                  title={stage.label}
                                >
                                  <span
                                    className={`w-4 h-4 rounded-full flex items-center justify-center text-[10px] font-mono ${
                                      isCurrent
                                        ? 'bg-cove-sand text-cove-noir font-bold'
                                        : isPassed
                                        ? 'bg-cove-success text-white'
                                        : 'bg-cove-mauve/15 text-cove-mauve'
                                    }`}
                                  >
                                    {isPassed ? <Check size={10} strokeWidth={3} /> : idx + 1}
                                  </span>
                                  <span>{stage.short}</span>
                                </div>
                                {idx < AI_WORKFLOW_STAGES.length - 1 && (
                                  <div
                                    className={`flex-1 h-0.5 min-w-[8px] ${
                                      isPassed ? 'bg-cove-success/50' : 'bg-cove-mauve/15'
                                    }`}
                                  />
                                )}
                              </React.Fragment>
                            )
                          })}
                        </div>
                      </div>

                      {progress.isEscalated && (
                        <div className="p-3 rounded-xl bg-cove-alert/10 border border-cove-alert/35 flex flex-wrap items-center justify-between gap-2.5 text-xs">
                          <div className="flex items-start gap-2.5">
                            <ShieldAlert size={16} className="text-cove-alert flex-shrink-0 mt-0.5" />
                            <div className="space-y-0.5">
                              <p className="font-semibold text-cove-alert">
                                AI Handoff Active: Escalated to Human Clinical / Front-Desk Staff
                              </p>
                              {activeEscalations[0] && (
                                <p className="text-cove-noir/85">
                                  <span className="font-mono font-semibold">[{activeEscalations[0].urgency}]</span>{' '}
                                  {activeEscalations[0].reason} &bull; Status: {activeEscalations[0].status}
                                </p>
                              )}
                            </div>
                          </div>
                          {onStartCall && (
                            <button
                              type="button"
                              onClick={() => onStartCall(activeJourney.journey_id)}
                              disabled={callState !== 'idle'}
                              className="px-3.5 py-1.5 rounded-full bg-cove-alert hover:bg-red-700 text-white font-semibold inline-flex items-center gap-1.5 shadow-sm disabled:opacity-50"
                            >
                              <PhoneCall size={13} />
                              {callState === 'idle' ? 'Get in Call Now' : 'Call Active…'}
                            </button>
                          )}
                        </div>
                      )}

                      {/* Extracted AI Context Chips */}
                      {(Object.keys(activeJourney.slots || {}).length > 0 ||
                        Object.keys(activeJourney.intake || {}).length > 0 ||
                        activeJourney.intent) && (
                        <div className="flex flex-wrap gap-1.5 text-[11px]">
                          {activeJourney.intent && (
                            <span className="px-2.5 py-0.5 rounded-full bg-white border border-cove-mauve/25 font-mono text-cove-plum">
                              Intent: {activeJourney.intent}
                            </span>
                          )}
                          <span
                            className={`px-2.5 py-0.5 rounded-full border font-mono ${
                              activeJourney.verified
                                ? 'bg-cove-success/10 border-cove-success/30 text-cove-success'
                                : 'bg-white border-cove-mauve/25 text-cove-mauve'
                            }`}
                          >
                            {activeJourney.verified ? 'Identity Verified' : 'Unverified'}
                          </span>
                          {Object.entries({ ...(activeJourney.slots || {}), ...(activeJourney.intake || {}) })
                            .filter(
                              ([k, v]) =>
                                v !== null &&
                                v !== undefined &&
                                !['existing_appointments', 'offered_slots', 'gemini_plan'].includes(k) &&
                                !(
                                  patientDetail &&
                                  [
                                    'full_name',
                                    'name',
                                    'patient_id',
                                    'uhid',
                                    'phone',
                                    'phone_masked',
                                    'dob',
                                    'date_of_birth',
                                    'insurance_tpa',
                                    'gender',
                                    'preferred_language',
                                    'language',
                                    'allergies',
                                  ].includes(k)
                                ) &&
                                typeof v !== 'object' &&
                                !(Array.isArray(v) && v.some((x) => typeof x === 'object')) &&
                                String(v).trim() !== ''
                            )
                            .slice(0, 8)
                            .map(([k, v]) => (
                              <span
                                key={k}
                                className="px-2.5 py-0.5 rounded-full bg-white border border-cove-mauve/20 font-mono text-cove-noir/80"
                              >
                                {k.replace(/_/g, ' ')}: {Array.isArray(v) ? v.join(', ') : String(v)}
                              </span>
                            ))}
                        </div>
                      )}
                    </>
                  ) : (
                    <p className="text-xs text-cove-mauve bg-white rounded-xl p-3 border border-cove-mauve/20">
                      This patient has seeded hospital EHR records on file, with no live AI call/chat session started yet.
                    </p>
                  )}
                </div>
              </div>

              {/* Detail Sub-Tabs */}
              <div className="flex flex-wrap items-center gap-2 border-b border-cove-mauve/20 pb-2">
                {userRole === 'nurse' ? (
                  <button
                    type="button"
                    onClick={() => setDetailTab('records')}
                    className="px-3.5 py-1.5 rounded-full text-xs font-medium inline-flex items-center gap-1.5 bg-cove-noir text-cove-ivory shadow-sm"
                  >
                    <FileText size={13} />
                    Patient Records &amp; Appointments (
                    {(patientDetail?.appointments.length || 0) + (patientDetail?.reports_and_billing.length || 0)})
                  </button>
                ) : (
                  <>
                    <button
                      type="button"
                      onClick={() => setDetailTab('chat')}
                      className={`px-3.5 py-1.5 rounded-full text-xs font-medium inline-flex items-center gap-1.5 transition-all ${
                        detailTab === 'chat'
                          ? 'bg-cove-noir text-cove-ivory shadow-sm'
                          : 'bg-cove-ivory text-cove-plum hover:bg-cove-sand/30'
                      }`}
                    >
                      <MessageSquare size={13} />
                      Live Chat ({activeTurns.length})
                    </button>
                    <button
                      type="button"
                      onClick={() => setDetailTab('tools')}
                      className={`px-3.5 py-1.5 rounded-full text-xs font-medium inline-flex items-center gap-1.5 transition-all ${
                        detailTab === 'tools'
                          ? 'bg-cove-noir text-cove-ivory shadow-sm'
                          : 'bg-cove-ivory text-cove-plum hover:bg-cove-sand/30'
                      }`}
                    >
                      <Wrench size={13} />
                      AI Tool Calls &amp; Audit ({activeTools.length + activeAuditLogs.length})
                    </button>
                  </>
                )}
              </div>

              {careToast && (
                <div className="rounded-xl bg-emerald-500/12 border border-emerald-500/30 px-3 py-2 text-xs font-medium text-emerald-800 flex items-center gap-2">
                  <Check size={14} className="text-emerald-600" />
                  <span>{careToast}</span>
                </div>
              )}

              {/* NURSE VIEW: PATIENT RECORDS, APPOINTMENTS & BILLING */}
              {userRole === 'nurse' && detailTab === 'records' && (
                <div className="space-y-3 max-h-[440px] overflow-y-auto pr-1">
                  {patientDetail ? (
                    <>
                      {/* Extended Profile Details (non-duplicated fields only) */}
                      <div className="rounded-2xl border border-cove-mauve/20 bg-cove-ivory/60 p-3.5 grid grid-cols-1 sm:grid-cols-2 gap-3 text-xs">
                        <div>
                          <p className="cove-kicker">Emergency Contact</p>
                          <p className="font-medium text-cove-noir mt-0.5">
                            {patientDetail.patient.emergency_contact_name || 'Not listed'}
                          </p>
                          <p className="font-mono text-[11px] text-cove-mauve">
                            {patientDetail.patient.emergency_contact_phone || '—'}
                          </p>
                        </div>
                        <div>
                          <p className="cove-kicker">Aadhaar (Masked)</p>
                          <p className="font-mono font-medium text-cove-noir mt-0.5">
                            {patientDetail.patient.aadhaar_last4 || 'Not linked'}
                          </p>
                        </div>
                      </div>

                      {/* Dropdown 1: Appointments & Bookings */}
                      <div className="rounded-2xl border border-cove-mauve/20 bg-white overflow-hidden">
                        <button
                          type="button"
                          onClick={() => toggleSection('appointments')}
                          className="w-full px-3.5 py-2.5 flex items-center justify-between text-xs font-semibold text-cove-noir hover:bg-cove-ivory/60 transition-colors"
                        >
                          <span className="flex items-center gap-2">
                            <Calendar size={14} className="text-cove-plum" />
                            <span>Appointments &amp; Bookings ({patientDetail.appointments.length})</span>
                          </span>
                          <ChevronDown
                            size={15}
                            className={`text-cove-mauve transition-transform duration-200 ${
                              openSections.appointments ? 'rotate-180' : ''
                            }`}
                          />
                        </button>
                        <AnimatePresence initial={false}>
                          {openSections.appointments && (
                            <motion.div
                              initial={{ height: 0, opacity: 0 }}
                              animate={{ height: 'auto', opacity: 1 }}
                              exit={{ height: 0, opacity: 0 }}
                              transition={{ duration: 0.2, ease: 'easeInOut' }}
                              className="overflow-hidden border-t border-cove-mauve/15"
                            >
                              <div className="p-3 space-y-2 bg-cove-ivory/35">
                                {patientDetail.appointments.length === 0 ? (
                                  <p className="text-xs text-cove-mauve">No appointments on file.</p>
                                ) : (
                                  patientDetail.appointments.map((a) => (
                                    <div
                                      key={a.appointment_id}
                                      className="p-3 rounded-xl bg-white border border-cove-mauve/20 flex flex-wrap items-center justify-between gap-2 text-xs"
                                    >
                                      <div>
                                        <p className="font-display font-semibold text-cove-noir">
                                          {a.doctor_name} &bull; {a.department}
                                        </p>
                                        <p className="font-mono text-[11px] text-cove-mauve">
                                          {a.slot_date} at {a.slot_time} &bull; {a.room_no || 'OPD'} &bull; Token:{' '}
                                          {a.token_number || 'Pending'}
                                        </p>
                                        {a.notes && <p className="text-[11px] text-cove-noir/75 mt-1">{a.notes}</p>}
                                      </div>
                                      <div className="text-right space-y-1">
                                        <span
                                          className={`text-[10px] ${
                                            a.status === 'BOOKED' || a.status === 'CONFIRMED'
                                              ? 'badge-cove-success'
                                              : a.status === 'CANCELLED'
                                              ? 'badge-cove-urgent'
                                              : 'badge-cove-neutral'
                                          }`}
                                        >
                                          {a.status}
                                        </span>
                                        <p className="font-mono text-[10px] text-cove-mauve">
                                          {a.prep_sent ? 'Prep Sent' : 'Prep Pending'}
                                        </p>
                                      </div>
                                    </div>
                                  ))
                                )}
                              </div>
                            </motion.div>
                          )}
                        </AnimatePresence>
                      </div>

                      {/* Dropdown 2: Lab Reports & Billing */}
                      <div className="rounded-2xl border border-cove-mauve/20 bg-white overflow-hidden">
                        <button
                          type="button"
                          onClick={() => toggleSection('reports')}
                          className="w-full px-3.5 py-2.5 flex items-center justify-between text-xs font-semibold text-cove-noir hover:bg-cove-ivory/60 transition-colors"
                        >
                          <span className="flex items-center gap-2">
                            <FileText size={14} className="text-cove-plum" />
                            <span>Lab Reports &amp; Billing ({patientDetail.reports_and_billing.length})</span>
                          </span>
                          <ChevronDown
                            size={15}
                            className={`text-cove-mauve transition-transform duration-200 ${
                              openSections.reports ? 'rotate-180' : ''
                            }`}
                          />
                        </button>
                        <AnimatePresence initial={false}>
                          {openSections.reports && (
                            <motion.div
                              initial={{ height: 0, opacity: 0 }}
                              animate={{ height: 'auto', opacity: 1 }}
                              exit={{ height: 0, opacity: 0 }}
                              transition={{ duration: 0.2, ease: 'easeInOut' }}
                              className="overflow-hidden border-t border-cove-mauve/15"
                            >
                              <div className="p-3 space-y-2 bg-cove-ivory/35">
                                {patientDetail.reports_and_billing.length === 0 ? (
                                  <p className="text-xs text-cove-mauve">No lab reports or billing statements on file.</p>
                                ) : (
                                  patientDetail.reports_and_billing.map((r) => (
                                    <div
                                      key={r.record_id}
                                      className="p-3 rounded-xl bg-white border border-cove-mauve/20 space-y-1 text-xs"
                                    >
                                      <div className="flex items-center justify-between gap-2">
                                        <span className="font-display font-semibold text-cove-noir">{r.title}</span>
                                        <div className="flex items-center gap-2 font-mono text-[10px]">
                                          {r.amount_inr > 0 && <span className="text-cove-noir font-semibold">₹{r.amount_inr}</span>}
                                          <span className="badge-cove-neutral">{r.status}</span>
                                        </div>
                                      </div>
                                      <p className="text-[11px] text-cove-noir/80">{r.summary}</p>
                                    </div>
                                  ))
                                )}
                              </div>
                            </motion.div>
                          )}
                        </AnimatePresence>
                      </div>

                      {/* Dropdown 3: Notifications & Reminders */}
                      <div className="rounded-2xl border border-cove-mauve/20 bg-white overflow-hidden">
                        <button
                          type="button"
                          onClick={() => toggleSection('notifications')}
                          className="w-full px-3.5 py-2.5 flex items-center justify-between text-xs font-semibold text-cove-noir hover:bg-cove-ivory/60 transition-colors"
                        >
                          <span className="flex items-center gap-2">
                            <Clock size={14} className="text-cove-plum" />
                            <span>Notifications &amp; Reminders ({patientDetail.notifications.length})</span>
                          </span>
                          <ChevronDown
                            size={15}
                            className={`text-cove-mauve transition-transform duration-200 ${
                              openSections.notifications ? 'rotate-180' : ''
                            }`}
                          />
                        </button>
                        <AnimatePresence initial={false}>
                          {openSections.notifications && (
                            <motion.div
                              initial={{ height: 0, opacity: 0 }}
                              animate={{ height: 'auto', opacity: 1 }}
                              exit={{ height: 0, opacity: 0 }}
                              transition={{ duration: 0.2, ease: 'easeInOut' }}
                              className="overflow-hidden border-t border-cove-mauve/15"
                            >
                              <div className="p-3 space-y-2 bg-cove-ivory/35">
                                {patientDetail.notifications.length === 0 ? (
                                  <p className="text-xs text-cove-mauve">No notifications sent to this patient yet.</p>
                                ) : (
                                  patientDetail.notifications.map((n) => (
                                    <div
                                      key={n.notification_id}
                                      className="p-2.5 rounded-xl bg-white border border-cove-mauve/15 text-xs space-y-1"
                                    >
                                      <div className="flex items-center justify-between font-mono text-[10px]">
                                        <span className="uppercase font-semibold text-cove-success">
                                          {n.channel} &bull; {n.message_type}
                                        </span>
                                        <span className="text-cove-mauve">
                                          {n.status} &bull; {new Date(n.created_at).toLocaleString()}
                                        </span>
                                      </div>
                                      <p className="text-[11px] text-cove-noir/85">{n.body}</p>
                                    </div>
                                  ))
                                )}
                              </div>
                            </motion.div>
                          )}
                        </AnimatePresence>
                      </div>
                    </>
                  ) : (
                    <p className="text-xs text-cove-mauve p-4 rounded-xl bg-cove-ivory/60 border border-cove-mauve/20">
                      Unlinked caller session — hospital EHR records will attach automatically once the patient registers or verifies with their phone/DOB.
                    </p>
                  )}
                </div>
              )}

              {/* TAB 1: LIVE CHAT */}
              {userRole !== 'nurse' && detailTab === 'chat' && (
                <div className="rounded-2xl border border-cove-mauve/20 bg-white p-4 space-y-3 max-h-[380px] overflow-y-auto">
                  {activeTurns.length === 0 ? (
                    <div className="py-10 text-center space-y-1">
                      <MessageSquare size={22} className="mx-auto text-cove-mauve/60" />
                      <p className="text-xs text-cove-mauve">
                        No conversation turns logged for this patient yet. New voice, web, WhatsApp, or Telegram turns will appear here live.
                      </p>
                    </div>
                  ) : (
                    activeTurns.map((t, idx) => {
                      const isPatient = t.speaker === 'patient'
                      const latency = formatLatency(t.latency_json)
                      return (
                        <div
                          key={t.turn_id || idx}
                          className={`p-3 rounded-2xl text-xs border ${
                            isPatient
                              ? 'bg-cove-plum text-cove-ivory border-cove-plum ml-10'
                              : 'bg-cove-ivory/85 text-cove-noir border-cove-mauve/25 mr-10'
                          }`}
                        >
                          <div
                            className={`flex items-center justify-between gap-2 mb-1 font-mono text-[10px] ${
                              isPatient ? 'text-cove-sand/90' : 'text-cove-mauve'
                            }`}
                          >
                            <span className="uppercase font-semibold">
                              {isPatient ? 'Patient' : 'Asha AI Receptionist'} &bull; {t.channel} ({t.language})
                            </span>
                            <span>
                              {latency ? `${latency} • ` : ''}
                              {new Date(t.created_at).toLocaleTimeString()}
                            </span>
                          </div>
                          <p className="text-[13px] leading-relaxed whitespace-pre-wrap">{t.masked_text}</p>
                        </div>
                      )
                    })
                  )}
                  <div ref={chatEndRef} />
                </div>
              )}

              {/* TAB 2: AI TOOL CALLS & AUDIT TRAIL */}
              {userRole !== 'nurse' && detailTab === 'tools' && (
                <div className="space-y-3 max-h-[420px] overflow-y-auto pr-1">
                  <div className="space-y-2">
                    <div className="flex items-center gap-1.5 text-xs font-semibold text-cove-noir">
                      <Activity size={14} className="text-cove-plum" />
                      <span>Executed Backend Tool Calls ({activeTools.length})</span>
                    </div>
                    {activeTools.length === 0 ? (
                      <p className="text-xs text-cove-mauve p-3 rounded-xl bg-cove-ivory/50 border border-cove-mauve/15">
                        No tool calls executed in this session yet.
                      </p>
                    ) : (
                      activeTools.map((tc) => (
                        <div
                          key={tc.call_id}
                          className="p-3 rounded-xl bg-cove-ivory/70 border border-cove-mauve/20 text-xs space-y-1"
                        >
                          <div className="flex items-center justify-between font-mono text-[11px]">
                            <span className="font-semibold text-cove-plum">{tc.tool_name}</span>
                            <span className="text-cove-mauve">
                              {tc.status} &bull; {Math.round(tc.latency_ms)}ms
                            </span>
                          </div>
                          <p className="text-[11px] font-mono text-cove-noir/80 break-all">
                            args: {tc.masked_args_json}
                          </p>
                        </div>
                      ))
                    )}
                  </div>

                  <div className="space-y-2">
                    <div className="flex items-center gap-1.5 text-xs font-semibold text-cove-noir">
                      <History size={14} className="text-cove-plum" />
                      <span>Audit Trail ({activeAuditLogs.length})</span>
                    </div>
                    {activeAuditLogs.length === 0 ? (
                      <p className="text-xs text-cove-mauve p-3 rounded-xl bg-cove-ivory/50 border border-cove-mauve/15">
                        No audit events recorded for this journey yet.
                      </p>
                    ) : (
                      activeAuditLogs.map((log) => (
                        <div
                          key={log.audit_id}
                          className="p-2.5 rounded-xl bg-white border border-cove-mauve/15 text-xs flex items-start justify-between gap-2"
                        >
                          <div className="space-y-0.5 min-w-0">
                            <div className="flex items-center gap-1.5 font-mono text-[10px]">
                              <ShieldCheck size={11} className="text-cove-success" />
                              <span className="font-semibold text-cove-noir">{log.event_type}</span>
                              <span className="text-cove-mauve">&bull; {log.actor}</span>
                            </div>
                            <p className="text-[11px] font-mono text-cove-noir/75 break-all">{log.details_json}</p>
                          </div>
                          <span className="font-mono text-[10px] text-cove-mauve flex-shrink-0">
                            {new Date(log.created_at).toLocaleTimeString()}
                          </span>
                        </div>
                      ))
                    )}
                  </div>
                </div>
              )}
            </>
          )}
        </div>
      </div>
    </div>
  )
}
