import React, { useEffect, useMemo, useRef, useState } from 'react'
import { AnimatePresence, motion } from 'framer-motion'
import {
  AlertTriangle,
  Bell,
  Calendar,
  CalendarClock,
  CheckCircle2,
  ChevronDown,
  CornerDownLeft,
  CreditCard,
  FileText,
  LogOut,
  MessageCircle,
  MessageSquare,
  Mic,
  MicOff,
  PhoneCall,
  PhoneOff,
  RotateCcw,
  ShieldCheck,
  Sliders,
  Sparkles,
  Volume2,
  VolumeX,
  X,
  XCircle,
  Zap,
} from 'lucide-react'
import CoveLogo from '../components/CoveLogo'
import ShapeGrid from '../components/ShapeGrid'
import SignalOrb, { type SignalOrbState } from '../components/SignalOrb'
import { DsTag } from '../components/ds'
import type { CoveJourneyData, TurnDialogue } from '../data/coveJourneys'
import type { SttMode } from '../hooks/useVoice'
import type { LiveConnectionState } from '../hooks/useGeminiLive'
import {
  api,
  isStaticPagesHost,
  type AuthUser,
  type PatientSummaryResponse,
  type VoiceOption,
} from '../lib/api'
import type { WhatsAppMessage } from '../components/WhatsAppCompanion'

interface PatientPortalViewProps {
  user: AuthUser
  onLogout: () => void
  journey: CoveJourneyData
  isLiveMicActive: boolean
  onToggleLiveMic: () => void
  onCommitRecordedTurn: () => void
  onBargeIn: () => void
  micEnergy: number
  sttMode: SttMode
  isTranscribing: boolean
  interimTranscript: string
  micError: string | null
  onClearMicError: () => void
  onSendTextTurn: (text: string, channel?: 'voice' | 'whatsapp') => void
  onResetCall: () => void
  currentLanguage: 'en' | 'hi' | 'kn' | 'auto'
  onSelectLanguage: (lang: 'en' | 'hi' | 'kn' | 'auto') => void
  ttsEnabled: boolean
  onToggleTts: () => void
  voiceOptions: VoiceOption[]
  selectedVoiceId: string
  onSelectVoice: (voiceId: string) => void
  elevenLabsConfigured: boolean
  geminiLiveConfigured?: boolean
  geminiLiveState?: LiveConnectionState
  geminiLiveAiSpeaking?: boolean
  onOpenVoiceSettings: () => void
  whatsAppMessages: WhatsAppMessage[]
  verifiedStageIndex?: number
  onSelectStage?: (stageId: string) => void
  assistantName?: string
  incomingStaffCall?: { journeyId: string; staffName: string } | null
  callState?: 'idle' | 'calling' | 'connecting' | 'connected' | 'error'
  callError?: string | null
  isCallMuted?: boolean
  onAnswerIncomingCall?: (journeyId: string) => void
  onDeclineIncomingCall?: () => void
  onToggleCallMute?: () => void
  onEndLiveCall?: () => void
  twilioStatus?: {
    configured: boolean
    phone_number?: string | null
    hospital_phone_number?: string | null
    has_public_url: boolean
  } | null
  twilioActiveStatus?: string | null
  onPlaceTwilioCall?: (toPhone: string) => Promise<{ call_sid?: string; status?: string; journey_id?: string }>
}

const STATIC_PATIENT_SUMMARY: PatientSummaryResponse = {
  patient: {
    patient_id: 'PAT-1001',
    full_name: 'Rohan Verma',
    phone: '••••••3210',
    insurance_tpa: 'Star Health TPA',
  },
  appointments: [
    {
      appointment_id: 'APT-5001',
      doctor_name: 'Dr. Rajesh Sharma',
      department: 'Cardiology',
      slot_date: 'Tomorrow',
      slot_time: '10:30',
      status: 'BOOKED',
      token_number: 'CARD-14',
      prep_code: 'LIPID_FASTING',
      notes: 'Follow-up lipid profile & BP review',
    },
  ],
  reports_and_billing: [
    {
      record_id: 'REC-201',
      record_type: 'LAB_REPORT',
      title: 'Fasting Lipid Profile & HbA1c',
      status: 'READY',
      amount_inr: 0,
      details: 'Report verified by Pathology Dept. Available at Diagnostic Counter B1 or Patient Portal.',
    },
    {
      record_id: 'REC-202',
      record_type: 'BILLING',
      title: 'Cardiology OPD + ECG Bill #INV-8841',
      status: 'PAID',
      amount_inr: 1450,
      details: 'Paid via Star Health TPA cashless / copay settled.',
    },
  ],
  notifications: [],
}

export default function PatientPortalView({
  user,
  onLogout,
  journey,
  isLiveMicActive,
  onToggleLiveMic,
  onCommitRecordedTurn,
  onBargeIn,
  micEnergy,
  sttMode,
  isTranscribing,
  interimTranscript,
  micError,
  onClearMicError,
  onSendTextTurn,
  onResetCall,
  currentLanguage,
  onSelectLanguage,
  ttsEnabled,
  onToggleTts,
  voiceOptions,
  selectedVoiceId,
  onSelectVoice,
  elevenLabsConfigured,
  geminiLiveConfigured = false,
  geminiLiveState = 'disconnected',
  geminiLiveAiSpeaking = false,
  onOpenVoiceSettings,
  whatsAppMessages,
  verifiedStageIndex,
  onSelectStage,
  assistantName = 'Asha',
  incomingStaffCall = null,
  callState = 'idle',
  callError = null,
  isCallMuted = false,
  onAnswerIncomingCall,
  onDeclineIncomingCall,
  onToggleCallMute,
  onEndLiveCall,
  twilioStatus = null,
  twilioActiveStatus = null,
  onPlaceTwilioCall,
}: PatientPortalViewProps) {
  const [textInput, setTextInput] = useState('')
  const [waInput, setWaInput] = useState('')
  const [isSidebarOpen, setIsSidebarOpen] = useState(false)
  const [sideTab, setSideTab] = useState<'chat' | 'visits' | 'manage' | 'whatsapp'>('chat')
  const [manageMode, setManageMode] = useState<'reschedule' | 'cancel'>('reschedule')
  const [selectedApptId, setSelectedApptId] = useState<string>('')
  const [rescheduleDate, setRescheduleDate] = useState<string>(() => {
    const d = new Date()
    d.setDate(d.getDate() + 1)
    return d.toISOString().slice(0, 10)
  })
  const [rescheduleTime, setRescheduleTime] = useState<string>('10:30')
  const [cancelReason, setCancelReason] = useState<string>('Schedule conflict')
  const [manageStatus, setManageStatus] = useState<{ type: 'ok' | 'err'; text: string } | null>(null)
  const [manageBusy, setManageBusy] = useState(false)
  const [showPhoneCallPanel, setShowPhoneCallPanel] = useState(false)
  const [phoneDialInput, setPhoneDialInput] = useState(user.phone || '')
  const [phoneCallBusy, setPhoneCallBusy] = useState(false)
  const [phoneCallFeedback, setPhoneCallFeedback] = useState<string | null>(null)
  const [summary, setSummary] = useState<PatientSummaryResponse | null>(null)
  const [notifBarExpanded, setNotifBarExpanded] = useState(false)
  const [notifFilter, setNotifFilter] = useState<'all' | 'lab' | 'billing' | 'appointment'>('all')
  const [dismissedNotifIds, setDismissedNotifIds] = useState<string[]>([])
  const [liveLocalNotifs, setLiveLocalNotifs] = useState<
    {
      id: string
      category: 'lab' | 'billing' | 'appointment' | 'general'
      title: string
      detail: string
      badge: string
      time: string
    }[]
  >([])
  const chatScrollRef = useRef<HTMLDivElement>(null)

  const refreshSummary = () => {
    if (isStaticPagesHost()) {
      setSummary({
        ...STATIC_PATIENT_SUMMARY,
        patient: {
          patient_id: user.patient_id || 'PAT-1001',
          full_name: user.full_name,
          phone: user.phone ? `••••••${user.phone.slice(-4)}` : '••••••3210',
        },
      })
      return
    }
    api<PatientSummaryResponse>('/api/patients/me/summary')
      .then((res) => {
        setSummary(res)
        const active = (res.appointments || []).find((a) => a.status === 'BOOKED' || a.status === 'RESCHEDULED')
        if (active && !selectedApptId) {
          setSelectedApptId(active.appointment_id)
        }
      })
      .catch(() => setSummary(STATIC_PATIENT_SUMMARY))
  }

  const activeAppointments = (summary?.appointments || []).filter(
    (a) => a.status === 'BOOKED' || a.status === 'RESCHEDULED'
  )

  const handleManualReschedule = async () => {
    const targetId = selectedApptId || activeAppointments[0]?.appointment_id
    if (!targetId) return
    setManageBusy(true)
    setManageStatus(null)
    try {
      await api(`/api/appointments/${targetId}/reschedule`, {
        method: 'POST',
        body: JSON.stringify({ new_date: rescheduleDate, new_time: rescheduleTime }),
      })
      setManageStatus({ type: 'ok', text: `Rescheduled ${targetId} to ${rescheduleDate} at ${rescheduleTime}.` })
      setLiveLocalNotifs((prev) => [
        {
          id: `local-resched-${Date.now()}`,
          category: 'appointment',
          title: `Reschedule Confirmed (${targetId})`,
          detail: `Your appointment has been moved to ${rescheduleDate} at ${rescheduleTime}.`,
          badge: 'Rescheduled',
          time: 'Just now',
        },
        ...prev,
      ])
      refreshSummary()
    } catch (err) {
      setManageStatus({ type: 'err', text: err instanceof Error ? err.message : 'Could not reschedule appointment.' })
    } finally {
      setManageBusy(false)
    }
  }

  const handleManualCancel = async () => {
    const targetId = selectedApptId || activeAppointments[0]?.appointment_id
    if (!targetId) return
    setManageBusy(true)
    setManageStatus(null)
    try {
      await api(`/api/appointments/${targetId}/cancel`, {
        method: 'POST',
        body: JSON.stringify({ reason: cancelReason }),
      })
      setManageStatus({ type: 'ok', text: `Cancelled appointment ${targetId}.` })
      setLiveLocalNotifs((prev) => [
        {
          id: `local-cancel-${Date.now()}`,
          category: 'appointment',
          title: `Appointment Cancelled (${targetId})`,
          detail: `Reason: ${cancelReason}. You can rebook anytime with ${assistantName}.`,
          badge: 'Cancelled',
          time: 'Just now',
        },
        ...prev,
      ])
      setSelectedApptId('')
      refreshSummary()
    } catch (err) {
      setManageStatus({ type: 'err', text: err instanceof Error ? err.message : 'Could not cancel appointment.' })
    } finally {
      setManageBusy(false)
    }
  }

  useEffect(() => {
    refreshSummary()
  }, [user.user_id, journey.toolAudits.length])

  useEffect(() => {
    if (chatScrollRef.current && isSidebarOpen && sideTab === 'chat') {
      chatScrollRef.current.scrollTop = chatScrollRef.current.scrollHeight
    }
  }, [journey.dialogue, interimTranscript, isSidebarOpen, sideTab])

  const isLiveDuplex = geminiLiveConfigured && geminiLiveState === 'live'
  const isLiveReady = geminiLiveConfigured && geminiLiveState === 'ready'
  const isLiveConnecting = geminiLiveConfigured && geminiLiveState === 'connecting'
  const isSpeaking = geminiLiveAiSpeaking || journey.turnStatus === 'speaking'
  const isThinking = isLiveConnecting || journey.turnStatus === 'thinking'
  const isEscalated = journey.escalation.isActive || journey.turnStatus === 'escalated'
  const firstName = user.full_name.split(' ')[0] || user.full_name
  const maskedPhone = user.phone ? `••••••${user.phone.slice(-4)}` : 'Profile Linked'

  const allNotifications = useMemo(() => {
    const items: {
      id: string
      category: 'lab' | 'billing' | 'appointment' | 'general'
      title: string
      detail: string
      badge: string
      time: string
    }[] = [...liveLocalNotifs]

    ;(summary?.notifications || []).forEach((n, idx) => {
      const mType = String(n.message_type || n.channel || 'Update')
      const lower = `${mType} ${n.body || ''}`.toLowerCase()
      const category = lower.includes('bill') || lower.includes('invoice') || lower.includes('payment')
        ? 'billing'
        : lower.includes('lab') || lower.includes('report') || lower.includes('test')
        ? 'lab'
        : lower.includes('appoint') || lower.includes('resched') || lower.includes('cancel') || lower.includes('book')
        ? 'appointment'
        : 'general'
      items.push({
        id: n.notification_id || `notif-${idx}`,
        category,
        title: mType.replace(/_/g, ' '),
        detail: n.body || '',
        badge: n.status || 'Sent',
        time: n.created_at ? new Date(n.created_at).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }) : 'Recent',
      })
    })

    ;(summary?.reports_and_billing || []).forEach((r) => {
      const isBill = r.record_type === 'BILLING'
      items.push({
        id: `rec-${r.record_id}`,
        category: isBill ? 'billing' : 'lab',
        title: isBill ? `Billing: ${r.title}` : `Lab Report: ${r.title}`,
        detail: `${r.details}${r.amount_inr > 0 ? ` • ₹${r.amount_inr}` : ''}`,
        badge: r.status || (isBill ? 'Updated' : 'Ready'),
        time: 'Updated',
      })
    })

    ;(summary?.appointments || []).forEach((a) => {
      items.push({
        id: `apt-${a.appointment_id}-${a.status}`,
        category: 'appointment',
        title: `${a.status === 'RESCHEDULED' ? 'Rescheduled' : a.status === 'CANCELLED' ? 'Cancelled' : 'Confirmed'}: ${a.doctor_name}`,
        detail: `${a.department} • ${a.slot_date} at ${a.slot_time}${a.token_number ? ` • Token ${a.token_number}` : ''}`,
        badge: a.status,
        time: 'Schedule',
      })
    })

    return items.filter((item) => !dismissedNotifIds.includes(item.id))
  }, [liveLocalNotifs, summary, dismissedNotifIds])

  const filteredNotifications = useMemo(() => {
    if (notifFilter === 'all') return allNotifications
    return allNotifications.filter((n) => n.category === notifFilter)
  }, [allNotifications, notifFilter])

  const quickVoicePrompts = [
    { label: 'Book Orthopedics Visit', text: 'I need to book an Orthopedics appointment tomorrow at 10:30 AM.' },
    { label: 'Check My Lab Reports', text: 'Can you check my lab report status?' },
    { label: 'Reschedule Appointment', text: 'Namaste, mujhe apni Cardiology appointment Friday ko shift karni hai.' },
    { label: 'Fasting Prep Guide', text: 'Mera fasting lipid profile test hai, khali pet kya allowed hai?' },
    { label: 'Connect Triage Nurse', text: 'Please connect me to a nurse right now.' },
  ]

  const sendTypedTurn = () => {
    if (!textInput.trim()) return
    onSendTextTurn(textInput.trim(), 'voice')
    setTextInput('')
  }

  const sendWhatsApp = () => {
    if (!waInput.trim()) return
    onSendTextTurn(waInput.trim(), 'whatsapp')
    setWaInput('')
  }

  return (
    <div className="relative min-h-screen lg:h-screen lg:overflow-hidden bg-cove-ivory text-cove-noir flex flex-col font-sans overflow-x-hidden">
      {/* Interactive ShapeGrid Backdrop */}
      <div className="fixed inset-0 pointer-events-none z-0">
        <ShapeGrid
          shape="hexagon"
          direction="diagonal"
          lineColor="rgba(138, 108, 134, 0.1)"
          hoverColor="#4C324B"
          hoverFillColor="#E6C8B2"
          fillOpacity={0.1}
          opacity={0.55}
          cellSize={46}
          lineWidth={1}
          speed={0}
          dpr={1}
          glow={0}
          twinkle={0}
          fade={0.95}
          clickCascade={true}
        />
      </div>

      <div className="relative z-10 flex-1 flex flex-col min-h-0">
      {/* Patient Portal Header */}
      <header className="sticky top-0 z-40 w-full bg-cove-noir text-cove-ivory border-b border-cove-plum/45 shadow-cove-deep flex-shrink-0">
        <div className="w-full px-5 sm:px-8 py-2.5 flex flex-wrap lg:flex-nowrap items-center justify-between gap-3">
          <div className="flex items-center gap-3 shrink-0">
            <CoveLogo theme="dark" size="md" showTagline={false} />
            <DsTag variant="sand" border={false} className="hidden xl:inline-flex h-[24px] px-2.5 text-[11px]">
              Patient Voice Concierge
            </DsTag>
          </div>

          {/* Verified Profile Pill (Proof that Asha already knows them) */}
          <div className="flex items-center gap-2 px-3.5 py-1.5 rounded-full bg-cove-noir-subtle border border-cove-plum/50 text-xs shrink-0">
            <CheckCircle2 size={14} className="text-cove-success shrink-0" />
            <span className="font-medium text-cove-ivory">{user.full_name}</span>
            <span className="text-cove-mauve font-mono text-[11px] hidden md:inline">
              {user.patient_id || 'VERIFIED'} · {maskedPhone}
            </span>
          </div>

          <div className="flex items-center gap-2 shrink-0">
            {/* Notifications Bell Toggle */}
            <button
              type="button"
              onClick={() => setNotifBarExpanded((v) => !v)}
              className="relative p-2.5 rounded-full bg-cove-plum/35 hover:bg-cove-plum text-cove-ivory/90 transition-colors border border-cove-plum/50"
              title="Notifications & Updates"
              aria-label="Toggle Notifications"
            >
              <Bell size={15} />
              {allNotifications.length > 0 && (
                <span className="absolute -top-1 -right-1 min-w-[17px] h-[17px] px-1 rounded-full bg-cove-sand text-cove-noir font-mono text-[10px] font-bold flex items-center justify-center shadow-sm">
                  {allNotifications.length}
                </span>
              )}
            </button>

            {voiceOptions.length > 0 && (
              <select
                value={selectedVoiceId}
                onChange={(e) => onSelectVoice(e.target.value)}
                className="hidden lg:block bg-cove-noir-subtle border border-cove-plum/50 text-cove-ivory text-xs font-medium rounded-full px-3.5 py-2 max-w-[175px] focus:outline-none"
                title={`Choose ${assistantName}'s voice`}
              >
                {voiceOptions.map((v) => (
                  <option key={v.voice_id} value={v.voice_id} className="text-cove-noir">
                    {v.name}
                  </option>
                ))}
              </select>
            )}

            {!geminiLiveConfigured && (
              <button
                type="button"
                onClick={onOpenVoiceSettings}
                className="p-2.5 rounded-full bg-cove-plum/35 hover:bg-cove-plum text-cove-ivory/90 transition-colors border border-cove-plum/50"
                title="Voice Settings"
              >
                <Sliders size={15} />
              </button>
            )}

            <button
              type="button"
              onClick={onToggleTts}
              className="p-2.5 rounded-full bg-cove-plum/35 hover:bg-cove-plum text-cove-ivory/90 transition-colors border border-cove-plum/50"
              title={ttsEnabled ? 'Mute Voice Output' : 'Unmute Voice Output'}
            >
              {ttsEnabled ? <Volume2 size={15} /> : <VolumeX size={15} className="text-cove-mauve" />}
            </button>

            <button
              type="button"
              onClick={onLogout}
              className="px-4 py-2 rounded-full bg-cove-plum/40 hover:bg-cove-plum text-cove-ivory text-xs font-semibold flex items-center gap-1.5 border border-cove-plum/50"
            >
              <LogOut size={14} />
              <span className="hidden sm:inline">Sign Out</span>
            </button>
          </div>
        </div>
      </header>

      {/* Patient Updates & Notifications Bar */}
      <div className="w-full px-4 sm:px-8 pt-2.5 flex-shrink-0">
        <div className="rounded-2xl bg-white/95 border border-cove-mauve/25 shadow-sm overflow-hidden">
          <div className="px-4 py-2 flex flex-wrap items-center justify-between gap-2 bg-cove-ivory/60">
            <div className="flex items-center gap-2.5 min-w-0 flex-1">
              <span className="inline-flex items-center justify-center w-6 h-6 rounded-full bg-cove-plum text-cove-ivory flex-shrink-0">
                <Bell size={12} />
              </span>
              <span className="font-mono text-[10px] uppercase tracking-wider font-semibold text-cove-plum flex-shrink-0">
                Notifications ({allNotifications.length})
              </span>
              {allNotifications.length > 0 ? (
                <>
                  <span className="text-xs font-medium text-cove-noir truncate">
                    {allNotifications[0].title}
                  </span>
                  <span className="hidden md:inline text-xs text-cove-mauve truncate">
                    — {allNotifications[0].detail}
                  </span>
                  <span className="badge-cove-neutral text-[10px] flex-shrink-0">
                    {allNotifications[0].badge}
                  </span>
                </>
              ) : (
                <span className="text-xs text-cove-mauve truncate">
                  Lab reports, billing updates, and appointment confirmations will appear here automatically.
                </span>
              )}
            </div>

            <div className="flex items-center gap-2 flex-shrink-0">
              <button
                type="button"
                onClick={() => setNotifBarExpanded((v) => !v)}
                className="px-2.5 py-1 rounded-full bg-cove-plum/10 hover:bg-cove-plum/20 text-cove-plum text-[11px] font-medium inline-flex items-center gap-1 transition-colors"
              >
                <span>{notifBarExpanded ? 'Hide Updates' : `View All (${allNotifications.length})`}</span>
                <ChevronDown
                  size={13}
                  className={`transition-transform duration-200 ${notifBarExpanded ? 'rotate-180' : ''}`}
                />
              </button>
              {allNotifications.length > 0 && (
                <button
                  type="button"
                  onClick={() => setDismissedNotifIds((prev) => [...prev, allNotifications[0].id])}
                  className="p-1 rounded-full text-cove-mauve hover:text-cove-noir hover:bg-cove-mauve/10 transition-colors"
                  title="Dismiss latest notification"
                  aria-label="Dismiss latest notification"
                >
                  <X size={13} />
                </button>
              )}
            </div>
          </div>

          <AnimatePresence initial={false}>
            {notifBarExpanded && (
              <motion.div
                initial={{ height: 0, opacity: 0 }}
                animate={{ height: 'auto', opacity: 1 }}
                exit={{ height: 0, opacity: 0 }}
                transition={{ duration: 0.2, ease: 'easeInOut' }}
                className="overflow-hidden border-t border-cove-mauve/15"
              >
                <div className="p-3 space-y-2.5 bg-white max-h-[240px] overflow-y-auto">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div className="flex flex-wrap items-center gap-1.5 text-[11px]">
                      {(
                        [
                          ['all', 'All Updates'],
                          ['lab', 'Lab Reports'],
                          ['billing', 'Billing'],
                          ['appointment', 'Appointments'],
                        ] as const
                      ).map(([key, label]) => (
                        <button
                          key={key}
                          type="button"
                          onClick={() => setNotifFilter(key)}
                          className={`px-2.5 py-0.5 rounded-full border transition-all ${
                            notifFilter === key
                              ? 'bg-cove-noir text-cove-ivory border-cove-noir font-medium'
                              : 'bg-cove-ivory/80 text-cove-mauve border-cove-mauve/20 hover:text-cove-noir'
                          }`}
                        >
                          {label}
                        </button>
                      ))}
                    </div>
                    {allNotifications.length > 0 && (
                      <button
                        type="button"
                        onClick={() => {
                          setDismissedNotifIds((prev) => [...prev, ...allNotifications.map((n) => n.id)])
                          setNotifBarExpanded(false)
                        }}
                        className="text-[11px] font-mono text-cove-mauve hover:text-cove-noir"
                      >
                        Clear All
                      </button>
                    )}
                  </div>

                  {filteredNotifications.length === 0 ? (
                    <p className="text-xs text-cove-mauve py-2 px-1">
                      No {notifFilter === 'all' ? '' : `${notifFilter} `}updates yet. New lab reports, billing receipts, and appointment confirmations will appear here.
                    </p>
                  ) : (
                    <div className="grid grid-cols-1 md:grid-cols-2 gap-2">
                      {filteredNotifications.map((n) => (
                        <div
                          key={n.id}
                          onClick={() => {
                            setSideTab('visits')
                            setIsSidebarOpen(true)
                            setNotifBarExpanded(false)
                          }}
                          className="p-2.5 rounded-xl bg-cove-ivory/65 hover:bg-cove-ivory border border-cove-mauve/15 flex items-start justify-between gap-2 text-xs cursor-pointer transition-colors"
                        >
                          <div className="flex items-start gap-2 min-w-0">
                            <span className="mt-0.5 text-cove-plum flex-shrink-0">
                              {n.category === 'lab' ? (
                                <FileText size={13} />
                              ) : n.category === 'billing' ? (
                                <CreditCard size={13} />
                              ) : n.category === 'appointment' ? (
                                <CalendarClock size={13} />
                              ) : (
                                <Bell size={13} />
                              )}
                            </span>
                            <div className="min-w-0">
                              <p className="font-semibold text-cove-noir truncate">{n.title}</p>
                              <p className="text-[11px] text-cove-mauve line-clamp-2">{n.detail}</p>
                            </div>
                          </div>
                          <div className="flex flex-col items-end gap-1 flex-shrink-0">
                            <span className="badge-cove-neutral text-[9px]">{n.badge}</span>
                            <span className="font-mono text-[9px] text-cove-mauve">{n.time}</span>
                          </div>
                        </div>
                      ))}
                    </div>
                  )}
                </div>
              </motion.div>
            )}
          </AnimatePresence>
        </div>
      </div>

      <main className="flex-1 min-h-0 w-full px-4 sm:px-8 py-3 flex flex-col gap-3">
        {/* Incoming or Active 2-Way Live Voice Call from Hospital Staff */}
        {(incomingStaffCall || callState !== 'idle') && (
          <div className="rounded-2xl bg-cove-noir text-cove-ivory border-2 border-cove-sand/70 px-4 py-3 flex flex-wrap items-center justify-between gap-3 shadow-lg flex-shrink-0">
            <div className="flex items-center gap-3 text-sm">
              <span
                className={`w-3 h-3 rounded-full ${
                  callState === 'connected'
                    ? 'bg-emerald-400 animate-pulse'
                    : callState === 'error'
                    ? 'bg-rose-400'
                    : 'bg-amber-400 animate-ping'
                }`}
              />
              <div>
                <p className="font-semibold">
                  {callState === 'connected'
                    ? `Live 2-Way Voice Call with ${incomingStaffCall?.staffName || 'Hospital Staff'}`
                    : callState === 'connecting'
                    ? 'Connecting live audio…'
                    : callState === 'error'
                    ? callError || 'Call connection failed'
                    : `Incoming live call from ${incomingStaffCall?.staffName || 'Hospital Staff'}`}
                </p>
                {callState === 'idle' && incomingStaffCall && (
                  <p className="text-xs text-cove-sand/90 mt-0.5">
                    A hospital triage nurse / front-desk supervisor is calling you now — click Answer Call to speak live.
                  </p>
                )}
              </div>
            </div>
            <div className="flex items-center gap-2">
              {callState === 'idle' && incomingStaffCall && onAnswerIncomingCall && (
                <>
                  <button
                    type="button"
                    onClick={() => onAnswerIncomingCall(incomingStaffCall.journeyId)}
                    className="px-4 py-1.5 rounded-full bg-emerald-600 hover:bg-emerald-500 text-white text-xs font-semibold flex items-center gap-1.5 shadow-sm"
                  >
                    <PhoneCall size={13} /> Answer Call
                  </button>
                  {onDeclineIncomingCall && (
                    <button
                      type="button"
                      onClick={onDeclineIncomingCall}
                      className="px-3 py-1.5 rounded-full bg-white/10 hover:bg-white/20 text-xs flex items-center gap-1.5"
                    >
                      <PhoneOff size={13} /> Decline
                    </button>
                  )}
                </>
              )}
              {callState !== 'idle' && (
                <>
                  {onToggleCallMute && (
                    <button
                      type="button"
                      onClick={onToggleCallMute}
                      className="px-3 py-1.5 rounded-full bg-white/10 hover:bg-white/20 text-xs flex items-center gap-1.5"
                    >
                      {isCallMuted ? <MicOff size={13} /> : <Mic size={13} />}
                      {isCallMuted ? 'Unmute' : 'Mute'}
                    </button>
                  )}
                  {onEndLiveCall && (
                    <button
                      type="button"
                      onClick={onEndLiveCall}
                      className="px-3.5 py-1.5 rounded-full bg-rose-600 hover:bg-rose-500 text-white text-xs font-medium flex items-center gap-1.5"
                    >
                      <PhoneOff size={13} /> End Call
                    </button>
                  )}
                </>
              )}
            </div>
          </div>
        )}
        {/* Emergency Clinical Safety Alert (Patient-friendly version) */}
        {isEscalated && (
          <div className="rounded-2xl bg-cove-alert-bg border-2 border-cove-alert p-3.5 flex flex-col sm:flex-row items-start sm:items-center justify-between gap-4 shadow-alert-glow flex-shrink-0">
            <div className="flex items-start gap-3">
              <div className="w-10 h-10 rounded-xl bg-cove-alert text-white flex items-center justify-center shrink-0 animate-pulse">
                <AlertTriangle size={20} />
              </div>
              <div>
                <h2 className="text-sm font-bold text-cove-alert">
                  Emergency Triage Alerted — Triage Nurse Calling Shortly
                </h2>
                <p className="text-xs text-cove-noir/85 mt-0.5">
                  Please stay on this screen. A <strong>Triage Nurse</strong> has received your details and is going to call you right away — you do not need to repeat anything.
                </p>
              </div>
            </div>
            <span className="px-4 py-2 rounded-xl bg-cove-alert text-white text-xs font-bold flex items-center gap-1.5 shrink-0">
              <PhoneCall size={14} className="animate-pulse" />
              Triage Nurse Calling Soon
            </span>
          </div>
        )}

        <div className="flex-1 min-h-0 grid grid-cols-1 lg:grid-cols-12 gap-5 items-stretch">
          {/* PRIMARY VOICE-FIRST CONSOLE */}
          <section
            className={`${
              isSidebarOpen ? 'lg:col-span-7 p-4 sm:p-5' : 'lg:col-span-12 w-full p-4 sm:p-6'
            } cove-card flex flex-col gap-4 lg:h-full lg:min-h-0 bg-white transition-all duration-200`}
          >
            {/* Voice Hero Stage */}
            <div
              className={`rounded-2xl bg-gradient-to-br from-cove-noir via-[#28152B] to-cove-plum text-cove-ivory flex flex-col items-center text-center relative overflow-hidden transition-all duration-200 ${
                isSidebarOpen ? 'p-4 sm:p-6 justify-center flex-1' : 'p-6 sm:p-10 justify-between flex-1 min-h-[420px]'
              }`}
            >
              <div className="w-full flex flex-wrap items-center justify-between gap-2 text-[11px] font-mono text-cove-sand/85 mb-1">
                <span className="flex items-center gap-1.5">
                  <ShieldCheck size={13} className="text-cove-success" />
                  Profile Recognized: {firstName} ({maskedPhone})
                </span>
                <div className="flex items-center gap-2">
                  <div
                    className="inline-flex items-center rounded-full bg-white/10 p-0.5 border border-white/15 text-[10px]"
                    role="group"
                    aria-label="Voice language"
                  >
                    {(
                      [
                        { id: 'en', label: 'EN' },
                        { id: 'auto', label: 'EN / हिं / ಕ' },
                        { id: 'hi', label: 'हिंदी' },
                        { id: 'kn', label: 'ಕನ್ನಡ' },
                      ] as const
                    ).map((lang) => (
                      <button
                        key={lang.id}
                        type="button"
                        onClick={() => onSelectLanguage(lang.id)}
                        className={`px-2 py-0.5 rounded-full transition-colors ${
                          currentLanguage === lang.id
                            ? 'bg-cove-sand text-cove-noir font-semibold'
                            : 'text-cove-ivory/80 hover:text-white'
                        }`}
                      >
                        {lang.label}
                      </button>
                    ))}
                  </div>
                  <span className="px-2.5 py-0.5 rounded-full bg-white/10 text-[10px]">
                    {geminiLiveConfigured
                      ? isLiveDuplex
                        ? 'Asha Live · Main-Voice Duplex'
                        : isLiveReady
                        ? 'Asha Live · Pre-Warmed (Instant)'
                        : 'Asha Live · Speech-to-Speech'
                      : 'Asha Live'}
                  </span>
                </div>
              </div>

              {/* Reactive Voice Orb */}
              <div className="relative my-3 flex flex-col items-center justify-center gap-1.5">
                {(() => {
                  const orbState: SignalOrbState =
                    isTranscribing || isThinking
                      ? 'thinking'
                      : isSpeaking
                      ? 'speaking'
                      : isLiveMicActive
                      ? 'listening'
                      : 'idle'
                  return (
                    <div className="relative flex items-center justify-center">
                      <SignalOrb
                        state={orbState}
                        size={isSidebarOpen ? 112 : 180}
                        color="#4C324B"
                        highlight="#E6C8B2"
                        level={isLiveMicActive ? Math.min(1, micEnergy * 4) : undefined}
                        onClick={onToggleLiveMic}
                        ariaLabel={isLiveMicActive ? 'Turn Microphone Off' : `Tap to Speak with ${assistantName}`}
                        className="shadow-cove-deep ring-2 ring-cove-sand/25"
                      />
                      <span
                        className={`pointer-events-none absolute -bottom-1.5 px-2.5 py-0.5 rounded-full text-[9px] font-semibold uppercase tracking-wider shadow-sm flex items-center gap-1 ${
                          isLiveMicActive
                            ? 'bg-cove-alert text-white'
                            : isSpeaking
                            ? 'bg-cove-sand text-cove-noir'
                            : 'bg-white text-cove-plum'
                        }`}
                      >
                        <Mic size={10} className={isLiveMicActive ? 'animate-pulse' : ''} />
                        {(() => {
                          const lastText = journey.dialogue[journey.dialogue.length - 1]?.text || ''
                          const activeLang =
                            currentLanguage === 'hi' || (currentLanguage === 'auto' && /[\u0900-\u097F]/.test(lastText))
                              ? 'hi'
                              : currentLanguage === 'kn' || (currentLanguage === 'auto' && /[\u0C80-\u0CFF]/.test(lastText))
                              ? 'kn'
                              : 'en'
                          if (isLiveMicActive) {
                            return activeLang === 'hi' ? 'सुन रही हूँ' : activeLang === 'kn' ? 'ಕೇಳುತ್ತಿದೆ' : 'Listening'
                          }
                          if (isSpeaking) {
                            return activeLang === 'hi' ? 'बोल रही हूँ' : activeLang === 'kn' ? 'ಮಾತನಾಡುತ್ತಿದೆ' : 'Speaking'
                          }
                          if (isThinking || isTranscribing) {
                            return activeLang === 'hi' ? 'प्रोसेसिंग' : activeLang === 'kn' ? 'ಪ್ರಕ್ರಿಯೆ' : 'Processing'
                          }
                          return activeLang === 'hi'
                            ? 'बोलने के लिए टैप करें'
                            : activeLang === 'kn'
                            ? 'ಮಾತನಾಡಲು ಟ್ಯಾಪ್ ಮಾಡಿ'
                            : 'Tap to Speak'
                        })()}
                      </span>
                    </div>
                  )
                })()}
              </div>

              {/* Localized Process / Command Execution Indicator or AI Speech Subtitles directly on the purple window */}
              {(() => {
                const lastText = journey.dialogue[journey.dialogue.length - 1]?.text || ''
                const activeLang =
                  currentLanguage === 'hi' || (currentLanguage === 'auto' && /[\u0900-\u097F]/.test(lastText))
                    ? 'hi'
                    : currentLanguage === 'kn' || (currentLanguage === 'auto' && /[\u0C80-\u0CFF]/.test(lastText))
                    ? 'kn'
                    : 'en'

                if (isThinking || isTranscribing || isLiveConnecting) {
                  const statusMsg =
                    activeLang === 'hi'
                      ? isLiveConnecting
                        ? 'आशा लाइव से जुड़ रहे हैं…'
                        : 'आपका अनुरोध प्रोसेस किया जा रहा है…'
                      : activeLang === 'kn'
                      ? isLiveConnecting
                        ? 'ಆಶಾ ಲೈವ್‌ಗೆ ಸಂಪರ್ಕಿಸಲಾಗುತ್ತಿದೆ…'
                        : 'ನಿಮ್ಮ ವಿನಂತಿಯನ್ನು ಪ್ರಕ್ರಿಯೆಗೊಳಿಸಲಾಗುತ್ತಿದೆ…'
                      : isLiveConnecting
                      ? 'Connecting Asha Live…'
                      : 'Executing your request…'
                  return (
                    <p className="max-w-2xl px-4 mt-2 text-sm sm:text-[15px] leading-relaxed text-cove-sand font-medium flex items-center justify-center gap-2">
                      <span className="w-2 h-2 rounded-full bg-cove-sand animate-pulse" />
                      <span>{statusMsg}</span>
                    </p>
                  )
                }

                const latestAiTurn = [...journey.dialogue].reverse().find((t) => t.speaker === 'cove')
                if (!latestAiTurn?.text) return null
                return (
                  <p
                    className={`max-w-2xl px-4 mt-2 leading-relaxed text-cove-ivory/90 font-normal ${
                      isSidebarOpen ? 'text-xs sm:text-sm line-clamp-3' : 'text-sm sm:text-[15px] line-clamp-4'
                    }`}
                  >
                    {latestAiTurn.text}
                  </p>
                )
              })()}

              {/* Voice Control Action Row */}
              <div className="flex flex-wrap items-center justify-center gap-2 mt-4">
                {isLiveMicActive && (
                  <button
                    type="button"
                    onClick={onToggleLiveMic}
                    className="px-3.5 py-1.5 rounded-full bg-cove-alert text-white text-xs font-semibold flex items-center gap-1.5 hover:opacity-90"
                    title="Turn microphone off"
                  >
                    <MicOff size={13} />
                    Mic Off
                  </button>
                )}
                {isLiveMicActive && !geminiLiveConfigured && sttMode === 'elevenlabs_recorder' && (
                  <button
                    type="button"
                    onClick={onCommitRecordedTurn}
                    className="px-3.5 py-1.5 rounded-full bg-cove-success text-white text-xs font-semibold hover:opacity-90"
                  >
                    Send Speech Now
                  </button>
                )}
                {isSpeaking && (
                  <button
                    type="button"
                    onClick={onBargeIn}
                    className="px-3.5 py-1.5 rounded-full bg-cove-alert text-white text-xs font-semibold flex items-center gap-1.5"
                  >
                    <Zap size={12} />
                    Interrupt / Barge-In
                  </button>
                )}
                <button
                  type="button"
                  onClick={onResetCall}
                  className="px-3 py-1.5 rounded-full bg-white/10 hover:bg-white/20 text-cove-ivory text-xs flex items-center gap-1.5"
                >
                  <RotateCcw size={12} />
                  New Voice Call
                </button>
                <button
                  type="button"
                  onClick={() => setShowPhoneCallPanel((v) => !v)}
                  className={`px-3.5 py-1.5 rounded-full text-xs font-semibold flex items-center gap-1.5 border transition-colors ${
                    showPhoneCallPanel || (twilioActiveStatus && twilioActiveStatus !== 'completed')
                      ? 'bg-emerald-500 text-white border-emerald-400'
                      : 'bg-white/15 hover:bg-white/25 text-cove-ivory border-white/20'
                  }`}
                >
                  <PhoneCall size={12} />
                  {twilioActiveStatus === 'in-progress'
                    ? 'On Phone Call (Synced)'
                    : twilioActiveStatus === 'ringing' || twilioActiveStatus === 'queued'
                    ? 'Calling Phone…'
                    : 'Call via Phone'}
                </button>
              </div>

              {(showPhoneCallPanel || (twilioActiveStatus && twilioActiveStatus !== 'completed')) && (
                <div className="mt-3 w-full max-w-md rounded-2xl bg-black/25 border border-white/15 px-3.5 py-3 text-left space-y-2">
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-[11px] font-semibold text-cove-ivory flex items-center gap-1.5">
                      <PhoneCall size={12} className="text-emerald-300" />
                      Phone Call with {assistantName} AI (Live Synced)
                    </span>
                    <span className="text-[10px] px-2 py-0.5 rounded-full bg-white/10 text-cove-ivory/80">
                      {twilioActiveStatus
                        ? `Status: ${twilioActiveStatus}`
                        : twilioStatus?.configured
                        ? `Line ${twilioStatus.phone_number || 'Ready'}`
                        : 'Setup .env'}
                    </span>
                  </div>
                  {twilioStatus?.hospital_phone_number && (
                    <p className="text-[11px] text-cove-ivory/80">
                      Dial directly:{' '}
                      <a
                        href={`tel:${twilioStatus.hospital_phone_number}`}
                        className="underline font-semibold text-cove-sand"
                      >
                        {twilioStatus.hospital_phone_number}
                      </a>{' '}
                      or have {assistantName} call your phone:
                    </p>
                  )}
                  <div className="flex items-center gap-2">
                    <input
                      type="tel"
                      value={phoneDialInput}
                      onChange={(e) => setPhoneDialInput(e.target.value)}
                      placeholder="+919876543210"
                      className="flex-1 rounded-xl bg-white/10 border border-white/20 px-3 py-1.5 text-xs text-white placeholder:text-white/40 focus:outline-none focus:border-cove-sand"
                    />
                    <button
                      type="button"
                      disabled={phoneCallBusy || !phoneDialInput.trim() || !onPlaceTwilioCall}
                      onClick={async () => {
                        if (!onPlaceTwilioCall) return
                        setPhoneCallBusy(true)
                        setPhoneCallFeedback(`Calling ${phoneDialInput.trim()} via Twilio…`)
                        try {
                          const res = await onPlaceTwilioCall(phoneDialInput.trim())
                          setPhoneCallFeedback(
                            `Call placed (${res.status || 'queued'}). Answer your phone — conversation syncs live here.`
                          )
                        } catch (err) {
                          setPhoneCallFeedback(err instanceof Error ? err.message : 'Unable to place phone call.')
                        } finally {
                          setPhoneCallBusy(false)
                        }
                      }}
                      className="px-3 py-1.5 rounded-xl bg-cove-sand text-cove-noir text-xs font-semibold hover:opacity-90 disabled:opacity-50"
                    >
                      {phoneCallBusy ? 'Calling…' : 'Call Me'}
                    </button>
                  </div>
                  {phoneCallFeedback && (
                    <p className="text-[11px] text-cove-ivory/85">{phoneCallFeedback}</p>
                  )}
                </div>
              )}

              {/* Separate Section Trigger Buttons (hidden panel stays updated in background) */}
              <div className="flex flex-wrap items-center justify-center gap-2 mt-3 pt-3 border-t border-white/10 w-full">
                {(
                  [
                    { id: 'chat', label: 'Text Chat', icon: <MessageSquare size={12} /> },
                    { id: 'visits', label: 'Visits & Reports', icon: <Calendar size={12} /> },
                    { id: 'manage', label: 'Reschedule / Cancel', icon: <CalendarClock size={12} /> },
                    { id: 'whatsapp', label: `Telegram (${whatsAppMessages.length})`, icon: <MessageCircle size={12} /> },
                  ] as const
                ).map((item) => {
                  const isActive = isSidebarOpen && sideTab === item.id
                  return (
                    <button
                      key={item.id}
                      type="button"
                      onClick={() => {
                        if (item.id === 'manage') setManageStatus(null)
                        if (isSidebarOpen && sideTab === item.id) {
                          setIsSidebarOpen(false)
                        } else {
                          setSideTab(item.id)
                          setIsSidebarOpen(true)
                        }
                      }}
                      className={`px-3 py-1.5 rounded-full text-xs font-medium flex items-center gap-1.5 border transition-colors ${
                        isActive
                          ? 'bg-cove-sand text-cove-noir border-cove-sand font-semibold'
                          : 'bg-white/10 hover:bg-white/20 text-cove-ivory border-white/15'
                      }`}
                    >
                      {item.icon}
                      <span>{item.label}</span>
                    </button>
                  )
                })}
              </div>
            </div>

            {/* Mic Error Banner */}
            {micError && (
              <div className="px-3.5 py-2 rounded-xl bg-cove-alert-bg border border-cove-alert/35 text-cove-alert text-xs flex items-start justify-between gap-2 flex-shrink-0">
                <span>{micError}</span>
                <button type="button" onClick={onClearMicError}>
                  <X size={14} />
                </button>
              </div>
            )}
          </section>

          {/* COLLAPSIBLE SIDEBAR (Text Chat, Visits & Reports, Reschedule/Cancel, WhatsApp) */}
          <AnimatePresence initial={false}>
            {isSidebarOpen && (
              <motion.aside
                initial={{ opacity: 0, x: 24 }}
                animate={{ opacity: 1, x: 0 }}
                exit={{ opacity: 0, x: 24 }}
                transition={{ duration: 0.2, ease: 'easeOut' }}
                className="lg:col-span-5 lg:h-full lg:min-h-0 flex flex-col"
              >
                <div className="cove-card p-4 sm:p-5 flex-1 min-h-0 flex flex-col gap-3 bg-white">
                  <div className="flex items-center justify-between gap-2 flex-shrink-0">
                    <span className="font-mono text-[10px] uppercase tracking-wider text-cove-mauve font-semibold">
                      {sideTab === 'chat'
                        ? 'Text Chat'
                        : sideTab === 'visits'
                        ? 'Visits & Reports'
                        : sideTab === 'manage'
                        ? 'Reschedule / Cancel'
                        : 'Telegram (@Asha_Cove_bot)'}
                    </span>
                    <button
                      type="button"
                      onClick={() => setIsSidebarOpen(false)}
                      className="p-1 rounded-full text-cove-mauve hover:text-cove-noir hover:bg-cove-ivory transition-colors"
                      aria-label="Close panel"
                      title="Close"
                    >
                      <X size={15} />
                    </button>
                  </div>

                  {/* Clean Patient Category Switcher */}
                  <div className="grid grid-cols-4 gap-1 p-1 rounded-[10px] bg-cove-ivory border border-cove-mauve/25 flex-shrink-0">
                    <button
                      type="button"
                      onClick={() => setSideTab('chat')}
                      className={`py-2 px-1.5 rounded-[7px] text-[11px] font-semibold flex items-center justify-center gap-1 transition-all ${
                        sideTab === 'chat' ? 'bg-cove-plum text-white shadow-sm' : 'text-cove-noir/70'
                      }`}
                    >
                      <MessageSquare size={12} />
                      Text Chat
                    </button>
                    <button
                      type="button"
                      onClick={() => setSideTab('visits')}
                      className={`py-2 px-1.5 rounded-[7px] text-[11px] font-semibold flex items-center justify-center gap-1 transition-all ${
                        sideTab === 'visits' ? 'bg-cove-plum text-white shadow-sm' : 'text-cove-noir/70'
                      }`}
                    >
                      <Calendar size={12} />
                      Visits
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        setManageStatus(null)
                        setSideTab('manage')
                      }}
                      className={`py-2 px-1.5 rounded-[7px] text-[11px] font-semibold flex items-center justify-center gap-1 transition-all ${
                        sideTab === 'manage' ? 'bg-cove-plum text-white shadow-sm' : 'text-cove-noir/70'
                      }`}
                    >
                      <CalendarClock size={12} />
                      Manage
                    </button>
                    <button
                      type="button"
                      onClick={() => setSideTab('whatsapp')}
                      className={`py-2 px-1.5 rounded-[7px] text-[11px] font-semibold flex items-center justify-center gap-1 transition-all ${
                        sideTab === 'whatsapp' ? 'bg-[#229ED9] text-white shadow-sm' : 'text-cove-noir/70'
                      }`}
                    >
                      <MessageCircle size={12} />
                      TG ({whatsAppMessages.length})
                    </button>
                  </div>

                  {sideTab === 'chat' ? (
                    <div className="flex-1 min-h-0 flex flex-col gap-3">
                      {/* Quick Voice-Intent Shortcuts */}
                      <div className="flex items-center gap-1.5 overflow-x-auto pb-1 flex-shrink-0">
                        <span className="text-[10px] font-mono text-cove-mauve uppercase shrink-0">Quick Ask:</span>
                        {quickVoicePrompts.map((p) => (
                          <button
                            key={p.label}
                            type="button"
                            onClick={() => onSendTextTurn(p.text, 'voice')}
                            className="text-[11px] px-3 py-1 rounded-full bg-cove-ivory border border-cove-mauve/30 text-cove-plum hover:bg-cove-sand/40 hover:text-cove-noir transition-colors whitespace-nowrap shrink-0"
                          >
                            {p.label}
                          </button>
                        ))}
                      </div>

                      {/* Supplementary Live Conversation Feed */}
                      <div ref={chatScrollRef} className="flex-1 min-h-[160px] space-y-3 overflow-y-auto pr-1">
                        {journey.dialogue.map((turn: TurnDialogue) => {
                          const isCaller = turn.speaker === 'caller'
                          const isSystem = turn.speaker === 'system'
                          return (
                            <div key={turn.id} className={`flex ${isCaller ? 'justify-end' : 'justify-start'}`}>
                              <div
                                className={`max-w-[85%] rounded-2xl px-4 py-2.5 text-xs leading-relaxed border ${
                                  isCaller
                                    ? 'bg-cove-plum text-white border-cove-plum rounded-tr-sm'
                                    : isSystem
                                    ? 'bg-cove-alert-bg text-cove-noir border-cove-alert/40 rounded-tl-sm'
                                    : 'bg-cove-ivory/90 text-cove-noir border-cove-mauve/25 rounded-tl-sm'
                                }`}
                              >
                                <div className="flex items-center justify-between gap-4 mb-0.5 text-[10px] opacity-75">
                                  <span className="font-semibold">{isCaller ? firstName : turn.speakerName}</span>
                                  <span className="font-mono">{turn.timestamp}</span>
                                </div>
                                <p>{turn.text}</p>
                              </div>
                            </div>
                          )
                        })}

                        {interimTranscript && (
                          <div className="flex justify-end">
                            <div className="max-w-[80%] rounded-2xl px-3.5 py-2 text-xs italic font-mono bg-cove-plum/10 border border-cove-plum/25 text-cove-noir">
                              &ldquo;{interimTranscript}&hellip;&rdquo;
                            </div>
                          </div>
                        )}
                      </div>

                      {/* Supplementary Text Input */}
                      <div className="flex items-center gap-2 bg-white border border-cove-mauve/40 rounded-[8px] px-3 py-2 focus-within:border-cove-plum focus-within:ring-2 focus-within:ring-cove-plum/15 flex-shrink-0">
                        <input
                          type="text"
                          value={textInput}
                          onChange={(e) => setTextInput(e.target.value)}
                          onKeyDown={(e) => e.key === 'Enter' && sendTypedTurn()}
                          enterKeyHint="send"
                          placeholder="Type a message if you cannot use your mic…"
                          className="flex-1 bg-transparent text-[16px] sm:text-[13px] text-cove-noir placeholder-cove-mauve/65 focus:outline-none"
                        />
                        <button
                          type="button"
                          onClick={sendTypedTurn}
                          className="h-7 px-3 rounded-[6px] bg-cove-noir hover:bg-cove-plum text-cove-ivory flex items-center gap-1 text-[11px] font-medium"
                        >
                          <span>Send</span>
                          <CornerDownLeft size={12} />
                        </button>
                      </div>
                    </div>
                  ) : sideTab === 'visits' ? (
                <div className="flex-1 min-h-0 overflow-y-auto pr-1 space-y-4">
                  {/* Active Call Appointment Card: only shown once a booking is actually in progress */}
                  {journey.appointment.doctorName !== 'Not Assigned Yet' &&
                    ([
                      'APPOINTMENT_ORCHESTRATION',
                      'CONFIRMATION_AND_PREP',
                      'IN_HOSPITAL_COORDINATION',
                      'POST_VISIT_FOLLOWUP',
                      'COMPLETED',
                    ].includes(journey.activeStageId) ||
                      ['BOOKED', 'CONFIRMED', 'RESCHEDULED'].includes(
                        (journey.appointment.slotStatus || '').toUpperCase()
                      )) && (
                    <div className="p-3.5 rounded-xl bg-cove-success-bg border border-cove-success/35 space-y-1">
                      <div className="flex items-center justify-between text-[11px] font-semibold text-cove-success">
                        <span className="flex items-center gap-1">
                          <Sparkles size={12} />
                          Current Call Booking
                        </span>
                        <span className="font-mono">{journey.appointment.slotStatus}</span>
                      </div>
                      <p className="text-sm font-bold text-cove-noir">{journey.appointment.doctorName}</p>
                      <p className="text-xs text-cove-plum">
                        {journey.appointment.department} · {journey.appointment.dateTime} ({journey.appointment.room})
                      </p>
                      {journey.appointment.prepRequired && (
                        <p className="text-[11px] text-cove-noir/80 pt-1">
                          Prep: {journey.appointment.prepRequired}
                        </p>
                      )}
                    </div>
                  )}

                  {/* Upcoming & Past Appointments */}
                  <div className="space-y-2">
                    <h3 className="cove-kicker flex items-center gap-1.5">
                      <Calendar size={12} className="text-cove-plum" />
                      My Scheduled Appointments
                    </h3>
                    {summary?.appointments?.length ? (
                      summary.appointments.map((a) => (
                        <div
                          key={a.appointment_id}
                          className="p-3 rounded-xl bg-cove-ivory/80 border border-cove-mauve/25 space-y-1"
                        >
                          <div className="flex items-center justify-between">
                            <span className="text-xs font-bold text-cove-noir">{a.doctor_name || a.department}</span>
                            <DsTag variant={a.status === 'BOOKED' || a.status === 'RESCHEDULED' ? 'success' : 'primary'} border={false}>
                              {a.status}
                            </DsTag>
                          </div>
                          <p className="text-[11px] text-cove-plum">
                            {a.department} · {a.slot_date} at {a.slot_time}
                            {a.token_number ? ` · Token ${a.token_number}` : ''}
                          </p>
                          {a.notes && <p className="text-[11px] text-cove-mauve">{a.notes}</p>}
                          {(a.status === 'BOOKED' || a.status === 'RESCHEDULED') && (
                            <div className="flex items-center gap-2 pt-1.5">
                              <button
                                type="button"
                                onClick={() => {
                                  setSelectedApptId(a.appointment_id)
                                  setManageMode('reschedule')
                                  setManageStatus(null)
                                  setSideTab('manage')
                                }}
                                className="px-2.5 py-1 rounded-md bg-white border border-cove-plum/30 text-[10px] font-semibold text-cove-plum hover:bg-cove-plum hover:text-white transition-colors"
                              >
                                Reschedule
                              </button>
                              <button
                                type="button"
                                onClick={() => {
                                  setSelectedApptId(a.appointment_id)
                                  setManageMode('cancel')
                                  setManageStatus(null)
                                  setSideTab('manage')
                                }}
                                className="px-2.5 py-1 rounded-md bg-white border border-cove-alert/35 text-[10px] font-semibold text-cove-alert hover:bg-cove-alert hover:text-white transition-colors"
                              >
                                Cancel
                              </button>
                            </div>
                          )}
                        </div>
                      ))
                    ) : (
                      <p className="text-xs text-cove-mauve">
                        No upcoming visits yet — ask {assistantName} by voice to book one!
                      </p>
                    )}
                  </div>

                  {/* Lab Reports & Billing */}
                  <div className="space-y-2 pt-2 border-t border-cove-mauve/20">
                    <h3 className="cove-kicker flex items-center gap-1.5">
                      <FileText size={12} className="text-cove-plum" />
                      Lab Reports &amp; Billing
                    </h3>
                    {summary?.reports_and_billing?.length ? (
                      summary.reports_and_billing.map((r) => (
                        <div
                          key={r.record_id}
                          className="p-3 rounded-xl bg-white border border-cove-mauve/25 space-y-1"
                        >
                          <div className="flex items-center justify-between">
                            <span className="text-xs font-semibold text-cove-noir">{r.title}</span>
                            <DsTag variant={r.status === 'READY' || r.status === 'PAID' ? 'success' : 'warning'} border={false}>
                              {r.status}
                            </DsTag>
                          </div>
                          <p className="text-[11px] text-cove-mauve">{r.details}</p>
                        </div>
                      ))
                    ) : (
                      <p className="text-xs text-cove-mauve">
                        No lab reports or pending bills on file.
                      </p>
                    )}
                  </div>
                </div>
              ) : sideTab === 'manage' ? (
                <div className="flex-1 min-h-0 overflow-y-auto pr-1 space-y-4">
                  {/* Reschedule vs Cancel Sub-Tabs */}
                  <div className="grid grid-cols-2 gap-1.5 p-1 rounded-xl bg-cove-ivory border border-cove-mauve/25">
                    <button
                      type="button"
                      onClick={() => {
                        setManageMode('reschedule')
                        setManageStatus(null)
                      }}
                      className={`py-2 px-3 rounded-lg text-xs font-semibold flex items-center justify-center gap-1.5 transition-all ${
                        manageMode === 'reschedule'
                          ? 'bg-cove-noir text-cove-ivory shadow-sm'
                          : 'text-cove-noir/75 hover:bg-white/70'
                      }`}
                    >
                      <CalendarClock size={13} />
                      Reschedule
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        setManageMode('cancel')
                        setManageStatus(null)
                      }}
                      className={`py-2 px-3 rounded-lg text-xs font-semibold flex items-center justify-center gap-1.5 transition-all ${
                        manageMode === 'cancel'
                          ? 'bg-cove-alert text-white shadow-sm'
                          : 'text-cove-noir/75 hover:bg-white/70'
                      }`}
                    >
                      <XCircle size={13} />
                      Cancel
                    </button>
                  </div>

                  {activeAppointments.length === 0 ? (
                    <div className="p-4 rounded-xl bg-cove-ivory/80 border border-cove-mauve/25 text-xs text-cove-mauve">
                      No active upcoming appointments to modify. Ask {assistantName} to book one first!
                    </div>
                  ) : (
                    <div className="space-y-3 p-4 rounded-xl bg-cove-ivory/60 border border-cove-mauve/25">
                      <div>
                        <label className="block text-[11px] font-semibold text-cove-noir mb-1">
                          Select Appointment
                        </label>
                        <select
                          value={selectedApptId || activeAppointments[0]?.appointment_id || ''}
                          onChange={(e) => setSelectedApptId(e.target.value)}
                          className="w-full bg-white border border-cove-mauve/30 rounded-lg px-3 py-2 text-xs text-cove-noir"
                        >
                          {activeAppointments.map((a) => (
                            <option key={a.appointment_id} value={a.appointment_id}>
                              {a.doctor_name || a.department} — {a.slot_date} {a.slot_time} ({a.status})
                            </option>
                          ))}
                        </select>
                      </div>

                      {manageMode === 'reschedule' ? (
                        <>
                          <div className="grid grid-cols-2 gap-2.5">
                            <div>
                              <label className="block text-[11px] font-semibold text-cove-noir mb-1">
                                New Date
                              </label>
                              <input
                                type="date"
                                value={rescheduleDate}
                                onChange={(e) => setRescheduleDate(e.target.value)}
                                className="w-full bg-white border border-cove-mauve/30 rounded-lg px-2.5 py-2 text-xs text-cove-noir"
                              />
                            </div>
                            <div>
                              <label className="block text-[11px] font-semibold text-cove-noir mb-1">
                                New Time
                              </label>
                              <select
                                value={rescheduleTime}
                                onChange={(e) => setRescheduleTime(e.target.value)}
                                className="w-full bg-white border border-cove-mauve/30 rounded-lg px-2.5 py-2 text-xs text-cove-noir"
                              >
                                {['09:30', '10:30', '11:30', '14:30', '16:00', '17:30'].map((t) => (
                                  <option key={t} value={t}>
                                    {t}
                                  </option>
                                ))}
                              </select>
                            </div>
                          </div>
                          <button
                            type="button"
                            disabled={manageBusy}
                            onClick={handleManualReschedule}
                            className="w-full py-2.5 rounded-lg bg-cove-plum hover:bg-cove-noir text-cove-ivory text-xs font-semibold transition-colors disabled:opacity-50"
                          >
                            {manageBusy ? 'Rescheduling…' : 'Confirm Reschedule'}
                          </button>
                        </>
                      ) : (
                        <>
                          <div>
                            <label className="block text-[11px] font-semibold text-cove-noir mb-1">
                              Reason (optional)
                            </label>
                            <input
                              type="text"
                              value={cancelReason}
                              onChange={(e) => setCancelReason(e.target.value)}
                              placeholder="e.g. Schedule conflict"
                              className="w-full bg-white border border-cove-mauve/30 rounded-lg px-3 py-2 text-xs text-cove-noir"
                            />
                          </div>
                          <button
                            type="button"
                            disabled={manageBusy}
                            onClick={handleManualCancel}
                            className="w-full py-2.5 rounded-lg bg-cove-alert hover:bg-red-700 text-white text-xs font-semibold transition-colors disabled:opacity-50"
                          >
                            {manageBusy ? 'Cancelling…' : 'Cancel Appointment'}
                          </button>
                        </>
                      )}

                      {manageStatus && (
                        <div
                          className={`p-2.5 rounded-lg text-xs border ${
                            manageStatus.type === 'ok'
                              ? 'bg-cove-success-bg border-cove-success/35 text-cove-success'
                              : 'bg-cove-alert-bg border-cove-alert/35 text-cove-alert'
                          }`}
                        >
                          {manageStatus.text}
                        </div>
                      )}
                    </div>
                  )}
                </div>
              ) : (
                /* Supplementary Inline Telegram Companion */
                <div className="flex-1 min-h-0 flex flex-col gap-3">
                  <div className="flex items-center justify-between px-3 py-2 rounded-xl bg-[#229ED9]/10 border border-[#229ED9]/25 text-xs">
                    <span className="font-medium text-cove-noir">Synced with Telegram Bot</span>
                    <a
                      href="https://t.me/Asha_Cove_bot"
                      target="_blank"
                      rel="noopener noreferrer"
                      className="font-mono font-semibold text-[#177fb3] hover:underline"
                    >
                      Open @Asha_Cove_bot &rarr;
                    </a>
                  </div>
                  <div className="flex-1 min-h-[200px] rounded-xl bg-[#eef4f8] p-3 space-y-2 overflow-y-auto border border-cove-mauve/20">
                    {whatsAppMessages.map((m) => (
                      <div
                        key={m.id}
                        className={`max-w-[88%] px-3 py-2 rounded-xl text-xs shadow-sm ${
                          m.sender === 'patient'
                            ? 'ml-auto bg-[#229ED9] text-white'
                            : 'bg-white text-cove-noir'
                        }`}
                      >
                        <p>{m.text}</p>
                        <span
                          className={`block text-[9px] text-right mt-0.5 ${
                            m.sender === 'patient' ? 'text-white/80' : 'text-cove-mauve'
                          }`}
                        >
                          {m.timestamp}
                        </span>
                      </div>
                    ))}
                  </div>
                  <div className="flex items-center gap-2 flex-shrink-0">
                    <input
                      type="text"
                      value={waInput}
                      onChange={(e) => setWaInput(e.target.value)}
                      onKeyDown={(e) => e.key === 'Enter' && sendWhatsApp()}
                      enterKeyHint="send"
                      placeholder="Reply on Telegram (synced with your voice call)…"
                      className="flex-1 bg-white border border-cove-mauve/35 rounded-lg px-3 py-2 text-[16px] sm:text-xs text-cove-noir focus:outline-none focus:border-[#229ED9]"
                    />
                    <button
                      type="button"
                      onClick={sendWhatsApp}
                      className="px-3 py-2 rounded-lg bg-[#229ED9] text-white text-xs font-semibold hover:opacity-90"
                    >
                      Send
                    </button>
                  </div>
                </div>
              )}
            </div>
          </motion.aside>
            )}
          </AnimatePresence>
        </div>
      </main>
      </div>
    </div>
  )
}
