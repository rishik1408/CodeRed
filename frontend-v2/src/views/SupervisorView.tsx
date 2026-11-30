import React, { useState, useCallback, useEffect } from 'react'
import {
  Users,
  AlertTriangle,
  CheckCircle,
  Eye,
  ChevronDown,
  ChevronUp,
  Clock,
  ShieldAlert,
  FileText,
  Terminal,
  Activity,
  UserCheck,
  Check,
} from 'lucide-react'
import clsx from 'clsx'
import { api, type Escalation, type Journey, type AuditLog } from '../lib/api'
import { useWebSocket } from '../hooks/useWebSocket'

const WORKFLOW_STAGES = [
  'CALL_STARTED',
  'INTENT_CLASSIFIED',
  'VERIFICATION_OR_REGISTRATION',
  'PRE_VISIT_INTAKE',
  'APPOINTMENT_ORCHESTRATION',
  'CONFIRMATION_AND_PREP',
  'IN_HOSPITAL_COORDINATION',
  'POST_VISIT_FOLLOWUP',
  'ESCALATED_TO_HUMAN',
  'COMPLETED',
]

interface JourneyDetail {
  journey: Journey
  tool_calls: { tool_name: string; latency_ms: number; status: string; result?: unknown }[]
  transcript: string
  audit_logs: AuditLog[]
}

export default function SupervisorView() {
  const [escalations, setEscalations] = useState<Escalation[]>([])
  const [journeys, setJourneys] = useState<Journey[]>([])
  const [auditLogs, setAuditLogs] = useState<AuditLog[]>([])
  const [selectedJourneyId, setSelectedJourneyId] = useState<string | null>(null)
  const [detail, setDetail] = useState<JourneyDetail | null>(null)
  const [interimMap, setInterimMap] = useState<Record<string, string>>({})

  // Claim/Resolve Modal
  const [modalAction, setModalAction] = useState<{ escId: string; action: 'claim' | 'resolve' } | null>(null)
  const [staffName, setStaffName] = useState('Triage Nurse Kavya')
  const [staffNotes, setStaffNotes] = useState('')
  const [actionLoading, setActionLoading] = useState(false)

  // Expandable escalation cards
  const [expandedEscId, setExpandedEscId] = useState<string | null>(null)

  const loadData = useCallback(async () => {
    try {
      const [jData, eData, aData] = await Promise.all([
        api<{ journeys: Journey[] }>('/api/journeys?limit=25'),
        api<{ escalations: Escalation[] }>('/api/escalations'),
        api<{ audit_logs: AuditLog[] }>('/api/audit-logs?limit=40'),
      ])
      const jList = jData.journeys || []
      setJourneys(jList)
      setEscalations(eData.escalations || [])
      setAuditLogs(aData.audit_logs || [])

      // Auto-select first journey if none selected
      if (!selectedJourneyId && jList.length > 0) {
        inspectJourney(jList[0].journey_id)
      }
    } catch (e) {
      console.error(e)
    }
  }, [selectedJourneyId])

  useEffect(() => {
    loadData()
  }, [loadData])

  const inspectJourney = async (journeyId: string) => {
    setSelectedJourneyId(journeyId)
    try {
      const res = await api<JourneyDetail>(`/api/journeys/${journeyId}`)
      setDetail(res)
    } catch {}
  }

  // Supervisor WebSocket listener
  const onWsMessage = useCallback(
    (data: unknown) => {
      const d = data as { type?: string; payload?: Record<string, unknown> }
      if (!d) return

      if (d.type === 'interim_transcript') {
        const jId = d.payload?.journey_id as string
        const text = d.payload?.text as string
        if (jId && text !== undefined) {
          setInterimMap((m) => ({ ...m, [jId]: text }))
        }
        return // Avoid heavy data reload on pure interim
      }

      // Reload on significant events
      if (
        d.type === 'escalation_alert' ||
        d.type === 'escalation_updated' ||
        d.type === 'turn_complete' ||
        d.type === 'journey_created'
      ) {
        loadData()
        if (selectedJourneyId) {
          inspectJourney(selectedJourneyId)
        }
      }
    },
    [loadData, selectedJourneyId]
  )

  useWebSocket('/ws/supervisor', onWsMessage)

  const handleActionSubmit = async () => {
    if (!modalAction) return
    setActionLoading(true)
    try {
      await api(`/api/escalations/${modalAction.escId}/action`, {
        method: 'POST',
        body: JSON.stringify({
          action: modalAction.action,
          staff_name: staffName.trim() || 'Staff',
          notes: staffNotes.trim() || 'Escalation handled via Supervisor Console',
        }),
      })
      setModalAction(null)
      setStaffNotes('')
      await loadData()
      if (selectedJourneyId) inspectJourney(selectedJourneyId)
    } catch (err) {
      console.error(err)
    } finally {
      setActionLoading(false)
    }
  }

  const openEscalations = escalations.filter((e) => e.status === 'OPEN')
  const criticalCount = openEscalations.filter((e) => e.urgency === 'CRITICAL').length

  return (
    <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 animate-fade-in">
      {/* ── Left Rail: Escalation Queue & Active Journeys (5 cols) ── */}
      <div className="lg:col-span-5 space-y-6">
        {/* Escalation Queue Card */}
        <div className="card p-5 space-y-4">
          <div className="flex items-center justify-between pb-3 border-b border-border">
            <div className="flex items-center gap-2.5">
              <ShieldAlert size={18} className="text-coral" />
              <div>
                <p className="section-label">Human Triage</p>
                <h3 className="text-base font-serif font-semibold text-white">Escalation Queue</h3>
              </div>
            </div>

            <div className="flex items-center gap-2">
              {criticalCount > 0 && (
                <span className="badge-critical flex items-center gap-1">
                  <span className="live-dot !w-1.5 !h-1.5" />
                  {criticalCount} CRITICAL
                </span>
              )}
              <span className="text-xs font-mono text-white/50 bg-surface-3 px-2 py-0.5 rounded-full border border-border">
                {openEscalations.length} OPEN
              </span>
            </div>
          </div>

          <div className="space-y-2.5 max-h-[380px] overflow-y-auto pr-1">
            {escalations.length === 0 ? (
              <div className="card-inner p-6 text-center text-xs text-white/30">
                No human escalations recorded. Run Journey 3 (Emergency) in Patient tab to test.
              </div>
            ) : (
              escalations.map((esc) => {
                const isCritical = esc.urgency === 'CRITICAL'
                const isUrgent = esc.urgency === 'URGENT'
                const isOpen = esc.status === 'OPEN'
                const isClaimed = esc.status === 'CLAIMED'
                const isResolved = esc.status === 'RESOLVED'
                const isExpanded = expandedEscId === esc.escalation_id

                let triggers: string[] = []
                try {
                  triggers = JSON.parse(esc.matched_triggers_json || '[]')
                } catch {}

                return (
                  <div
                    key={esc.escalation_id}
                    className={clsx(
                      'card-inner p-3.5 transition-all space-y-2 border',
                      isCritical && isOpen && 'border-coral/60 bg-coral/10 shadow-glow-red',
                      isUrgent && isOpen && 'border-amber-500/40 bg-amber-500/5',
                      isResolved && 'opacity-60 bg-surface-3/40'
                    )}
                  >
                    <div
                      onClick={() => setExpandedEscId(isExpanded ? null : esc.escalation_id)}
                      className="flex items-start justify-between gap-2 cursor-pointer"
                    >
                      <div className="space-y-1">
                        <div className="flex items-center gap-2">
                          <span
                            className={clsx(
                              'text-[10px] font-mono px-2 py-0.5 rounded-full uppercase font-medium',
                              isCritical ? 'badge-critical' : isUrgent ? 'badge-urgent' : 'badge-standard'
                            )}
                          >
                            {esc.urgency}
                          </span>
                          <span className="text-[10px] font-mono text-white/40">
                            {esc.status}
                          </span>
                        </div>
                        <p className="text-xs font-medium text-white/90 leading-snug">
                          {esc.trigger_reason || esc.reason || 'Escalation triggered by safety gate'}
                        </p>
                      </div>

                      <button className="text-white/30 hover:text-white/70 mt-1">
                        {isExpanded ? <ChevronUp size={14} /> : <ChevronDown size={14} />}
                      </button>
                    </div>

                    {/* Live interim transcript if currently active */}
                    {interimMap[esc.journey_id] && (
                      <div className="p-2 rounded-lg bg-surface-1 border border-border text-[11px] text-coral/80 font-mono italic">
                        ⚡ Live caller speech: &ldquo;{interimMap[esc.journey_id]}&hellip;&rdquo;
                      </div>
                    )}

                    {/* Triggers list */}
                    {triggers.length > 0 && (
                      <div className="flex flex-wrap gap-1">
                        {triggers.map((t, idx) => (
                          <span key={idx} className="text-[10px] font-mono text-coral/90 bg-coral/20 px-1.5 py-0.2 rounded">
                            ⚠️ {t}
                          </span>
                        ))}
                      </div>
                    )}

                    {/* Expanded details & Claim/Resolve buttons */}
                    {isExpanded && (
                      <div className="pt-2 border-t border-border space-y-2.5 text-xs text-white/60">
                        <div className="grid grid-cols-2 gap-2 text-[11px] font-mono">
                          <div>
                            <span className="text-white/30 block">JOURNEY ID</span>
                            <span className="text-white/80">{esc.journey_id.slice(0, 10)}…</span>
                          </div>
                          <div>
                            <span className="text-white/30 block">ASSIGNED STAFF</span>
                            <span className="text-white/80">{esc.assigned_staff || 'Unclaimed'}</span>
                          </div>
                        </div>

                        {esc.staff_notes && (
                          <div className="p-2 rounded bg-surface-1 text-[11px] text-white/70">
                            <strong>Notes:</strong> {esc.staff_notes}
                          </div>
                        )}

                        <div className="flex gap-2 pt-1">
                          {isOpen && (
                            <button
                              onClick={() => setModalAction({ escId: esc.escalation_id, action: 'claim' })}
                              className="btn-primary !py-1 !px-3 !text-xs flex-1 justify-center"
                            >
                              <UserCheck size={13} /> Claim Call
                            </button>
                          )}
                          {!isResolved && (
                            <button
                              onClick={() => setModalAction({ escId: esc.escalation_id, action: 'resolve' })}
                              className="btn-ghost !py-1 !px-3 !text-xs flex-1 justify-center text-dot-green border-dot-green/30 hover:border-dot-green"
                            >
                              <CheckCircle size={13} /> Mark Resolved
                            </button>
                          )}
                          <button
                            onClick={() => inspectJourney(esc.journey_id)}
                            className="btn-ghost !py-1 !px-2.5 !text-xs"
                            title="Inspect in right pane"
                          >
                            <Eye size={13} />
                          </button>
                        </div>
                      </div>
                    )}
                  </div>
                )
              })
            )}
          </div>
        </div>

        {/* Active Journeys List */}
        <div className="card p-5 space-y-3">
          <div className="flex items-center justify-between pb-2 border-b border-border">
            <div className="flex items-center gap-2">
              <Activity size={16} className="text-dot-blue" />
              <p className="section-label">Active / Recent Journeys</p>
            </div>
            <span className="text-xs font-mono text-white/40">{journeys.length} total</span>
          </div>

          <div className="space-y-1.5 max-h-60 overflow-y-auto pr-1">
            {journeys.map((j) => (
              <div
                key={j.journey_id}
                onClick={() => inspectJourney(j.journey_id)}
                className={clsx(
                  'card-inner p-2.5 flex items-center justify-between cursor-pointer transition-all',
                  selectedJourneyId === j.journey_id
                    ? 'border-coral/50 bg-coral/5'
                    : 'hover:border-border-strong hover:bg-surface-4'
                )}
              >
                <div>
                  <p className="text-xs font-medium text-white/80 font-mono">
                    {j.journey_id.slice(0, 12)}…
                  </p>
                  <p className="text-[11px] text-white/40">
                    {j.current_state} · {j.language} · {j.active_channel}
                  </p>
                </div>

                <div className="flex items-center gap-2">
                  {interimMap[j.journey_id] && <span className="live-dot" title="Live speaking" />}
                  <span
                    className={clsx(
                      'text-[10px] font-mono px-2 py-0.5 rounded-full',
                      j.current_state === 'ESCALATED_TO_HUMAN'
                        ? 'bg-coral/20 text-coral'
                        : j.current_state === 'COMPLETED'
                        ? 'bg-dot-green/20 text-dot-green'
                        : 'bg-surface-3 text-white/50'
                    )}
                  >
                    {j.current_state}
                  </span>
                </div>
              </div>
            ))}
          </div>
        </div>
      </div>

      {/* ── Right Pane: Deep Inspector (7 cols) ── */}
      <div className="lg:col-span-7 space-y-6">
        {!detail ? (
          <div className="card p-12 flex flex-col items-center justify-center text-center text-white/30 text-xs">
            <Eye size={32} className="mb-2 opacity-30" />
            Select an active journey or escalation from the left to view the 10-state FSM track and immutable audit trail.
          </div>
        ) : (
          <div className="space-y-6">
            {/* Top Detail Card */}
            <div className="card p-6 space-y-5">
              <div className="flex items-start justify-between pb-4 border-b border-border">
                <div>
                  <div className="flex items-center gap-2">
                    <p className="section-label">Deep Inspector</p>
                    <span className="text-xs font-mono text-dot-green">
                      VERIFIED: {detail.journey.verified ? 'YES' : 'NO'}
                    </span>
                  </div>
                  <h3 className="text-lg font-serif font-semibold text-white font-mono mt-0.5">
                    {detail.journey.journey_id}
                  </h3>
                  <p className="text-xs text-white/40 mt-0.5">
                    Channel: <span className="uppercase text-white/70">{detail.journey.active_channel}</span> · Language:{' '}
                    <span className="uppercase text-white/70">{detail.journey.language}</span> · Intent:{' '}
                    <span className="text-white/70">{detail.journey.intent || 'pending classification'}</span>
                  </p>
                </div>

                <div className="text-right">
                  <span
                    className={clsx(
                      'badge-standard text-xs uppercase font-mono',
                      detail.journey.current_state === 'ESCALATED_TO_HUMAN' && 'badge-critical'
                    )}
                  >
                    {detail.journey.current_state}
                  </span>
                </div>
              </div>

              {/* 10-State FSM Progress Track */}
              <div className="space-y-2">
                <p className="section-label">10-State FSM Track</p>
                <div className="grid grid-cols-2 sm:grid-cols-5 gap-2">
                  {WORKFLOW_STAGES.map((st, idx) => {
                    const isCurrent = detail.journey.current_state === st
                    const isEsc = st === 'ESCALATED_TO_HUMAN'
                    return (
                      <div
                        key={st}
                        className={clsx(
                          'p-2 rounded-xl border text-[11px] font-mono flex flex-col justify-between transition-all',
                          isCurrent && isEsc
                            ? 'border-coral bg-coral/20 text-coral shadow-glow-red'
                            : isCurrent
                            ? 'border-dot-green bg-dot-green/15 text-dot-green font-medium'
                            : 'border-border bg-surface-3/50 text-white/30'
                        )}
                      >
                        <span className="text-[9px] text-white/20">{(idx + 1).toString().padStart(2, '0')}</span>
                        <span className="truncate leading-tight mt-1">{st}</span>
                      </div>
                    )
                  })}
                </div>
              </div>

              {/* PII-Masked Slots and Intake JSON */}
              <div className="space-y-2">
                <p className="section-label">PII-Masked Intake & Slot State</p>
                <pre className="card-inner p-3.5 text-xs text-white/70 font-mono overflow-x-auto max-h-40 leading-relaxed">
                  {JSON.stringify(
                    {
                      slots: detail.journey.slots || {},
                      intake: detail.journey.intake || {},
                    },
                    null,
                    2
                  )}
                </pre>
              </div>

              {/* Tool Execution Log */}
              <div className="space-y-2">
                <div className="flex items-center justify-between">
                  <p className="section-label">AI Tool Calls Log</p>
                  <span className="text-[11px] font-mono text-white/40">
                    {detail.tool_calls.length} executed
                  </span>
                </div>

                <div className="space-y-1.5 max-h-36 overflow-y-auto pr-1">
                  {detail.tool_calls.length === 0 ? (
                    <div className="card-inner p-3 text-center text-xs text-white/30">
                      No tool calls executed in this journey yet.
                    </div>
                  ) : (
                    detail.tool_calls.map((tc, idx) => (
                      <div
                        key={idx}
                        className="card-inner px-3 py-2 flex items-center justify-between text-xs font-mono"
                      >
                        <div className="flex items-center gap-2">
                          <Terminal size={12} className="text-coral" />
                          <span className="text-white/80">{tc.tool_name}</span>
                        </div>
                        <div className="flex items-center gap-2 text-white/40">
                          <span>{tc.latency_ms}ms</span>
                          <span className="text-dot-green">{tc.status}</span>
                        </div>
                      </div>
                    ))
                  )}
                </div>
              </div>

              {/* Redacted Transcript */}
              {detail.transcript && (
                <div className="space-y-2">
                  <p className="section-label">Redacted Conversation Transcript</p>
                  <div className="card-inner p-3.5 text-xs text-white/60 font-mono leading-relaxed max-h-36 overflow-y-auto whitespace-pre-wrap">
                    {detail.transcript}
                  </div>
                </div>
              )}
            </div>

            {/* Immutable Audit Trail Card */}
            <div className="card p-6 space-y-3">
              <div className="flex items-center justify-between pb-2 border-b border-border">
                <div className="flex items-center gap-2">
                  <FileText size={16} className="text-dot-blue" />
                  <p className="section-label">Immutable Audit Trail</p>
                </div>
                <span className="text-xs font-mono text-white/40">
                  {detail.audit_logs.length} audit records
                </span>
              </div>

              <div className="space-y-2 max-h-44 overflow-y-auto pr-1">
                {detail.audit_logs.length === 0 ? (
                  <div className="card-inner p-3 text-center text-xs text-white/30">
                    No audit records recorded yet.
                  </div>
                ) : (
                  detail.audit_logs.map((a, idx) => (
                    <div
                      key={idx}
                      className="card-inner p-2.5 flex items-start justify-between gap-3 text-xs"
                    >
                      <div>
                        <div className="flex items-center gap-2">
                          <span className="font-mono text-coral font-medium">{a.action}</span>
                          <span className="text-[10px] text-white/40 font-mono">actor: {a.actor}</span>
                        </div>
                        <p className="text-white/60 text-[11px] mt-0.5">
                          {a.payload_json || a.detail || 'State transition audited.'}
                        </p>
                      </div>
                      <span className="text-[10px] text-white/30 font-mono flex-shrink-0">
                        {new Date(a.created_at).toLocaleTimeString()}
                      </span>
                    </div>
                  ))
                )}
              </div>
            </div>
          </div>
        )}
      </div>

      {/* ── Claim / Resolve Staff Notes Modal ── */}
      {modalAction && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/75 backdrop-blur-sm animate-fade-in">
          <div className="card p-6 w-full max-w-md space-y-4 shadow-card border-border-strong">
            <div className="flex items-center justify-between pb-3 border-b border-border">
              <h3 className="font-serif text-lg font-semibold text-white capitalize">
                {modalAction.action === 'claim' ? 'Claim Escalation & Join Call' : 'Resolve Escalation'}
              </h3>
              <button
                onClick={() => setModalAction(null)}
                className="text-white/40 hover:text-white text-sm"
              >
                ✕
              </button>
            </div>

            <div className="space-y-3">
              <div>
                <label className="section-label block mb-1">Staff Member Name</label>
                <input
                  value={staffName}
                  onChange={(e) => setStaffName(e.target.value)}
                  placeholder="e.g., Triage Nurse Kavya"
                  className="w-full bg-surface-3 border border-border rounded-xl px-4 py-2.5 text-xs text-white placeholder-white/30 focus:outline-none focus:border-white/50"
                />
              </div>

              <div>
                <label className="section-label block mb-1">Clinical / Triage Notes</label>
                <textarea
                  value={staffNotes}
                  onChange={(e) => setStaffNotes(e.target.value)}
                  rows={4}
                  placeholder={
                    modalAction.action === 'claim'
                      ? 'e.g., Taking over caller experiencing acute chest tightness, routing to ER.'
                      : 'e.g., Confirmed with cardiology resident, patient appointment locked.'
                  }
                  className="w-full bg-surface-3 border border-border rounded-xl px-4 py-2.5 text-xs text-white placeholder-white/30 focus:outline-none focus:border-white/50 resize-none leading-relaxed"
                />
              </div>
            </div>

            <div className="flex gap-3 pt-2">
              <button
                disabled={actionLoading}
                onClick={handleActionSubmit}
                className="btn-primary flex-1 justify-center py-2.5"
              >
                <Check size={14} /> Confirm & Save Audit Log
              </button>
              <button
                onClick={() => setModalAction(null)}
                className="btn-ghost flex-1 justify-center py-2.5"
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
