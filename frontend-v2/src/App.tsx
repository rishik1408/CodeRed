import React, { useState, useCallback, useEffect, useRef } from 'react'
import { AnimatePresence, motion } from 'motion/react'
import CoveHeader, { type ConsoleTab } from './components/CoveHeader'
import { TabContentSkeleton } from './components/SmoothTabNavigation'
import ActiveCallBar from './components/ActiveCallBar'
import JourneyStepper from './components/JourneyStepper'
import ConversationPanel from './components/ConversationPanel'
import ExtractedContextPanel from './components/ExtractedContextPanel'
import ClinicalSafetyDrawer from './components/ClinicalSafetyDrawer'
import SupervisorAnalyticsView from './components/SupervisorAnalyticsView'
import PatientPortalView from './views/PatientPortalView'
import WhatsAppCompanion, { type WhatsAppMessage } from './components/WhatsAppCompanion'
import CoveLogo from './components/CoveLogo'
import { CoveLoadingScreen } from './components/CoveLoadingScreen'
import ShapeGrid from './components/ShapeGrid'
import { LandingPage } from './pages/LandingPage'
import { useAuth } from './context/AuthContext'
import {
  SAMPLE_JOURNEYS,
  COVE_STAGES,
  mapBackendStateToCoveStage,
  syncBackendResponseToCoveData,
  type CoveJourneyData,
  type TurnDialogue,
} from './data/coveJourneys'
import {
  api,
  wsUrl,
  fetchElevenLabsTts,
  transcribeWithBackendStt,
  isStaticPagesHost,
  type AuthUser,
  type TurnResponse,
  type DemoScenario,
  type VoiceConfig,
  type VoiceOption,
} from './lib/api'
import {
  FALLBACK_DEMO_SCENARIOS,
  FALLBACK_VOICE_PRESETS,
  processLocalDemoTurn,
} from './lib/localDemoEngine'
import { useVoice } from './hooks/useVoice'
import { useGeminiLive } from './hooks/useGeminiLive'
import { useWebSocket } from './hooks/useWebSocket'
import { useWebRtcCall } from './hooks/useWebRtcCall'
import { PhoneCall, PhoneOff, Mic, MicOff } from 'lucide-react'

export default function App() {
  const { user, loading, logout } = useAuth()
  const [postLoginTransition, setPostLoginTransition] = useState(false)
  const hadUserRef = useRef<boolean | null>(null)

  useEffect(() => {
    if (loading) return
    if (hadUserRef.current === false && user !== null) {
      setPostLoginTransition(true)
      const timer = window.setTimeout(() => {
        setPostLoginTransition(false)
      }, 1670)
      hadUserRef.current = true
      return () => window.clearTimeout(timer)
    }
    hadUserRef.current = user !== null
    if (!user) setPostLoginTransition(false)
    return undefined
  }, [user, loading])

  if (loading) {
    return (
      <div className="min-h-screen bg-cove-ivory flex flex-col items-center justify-center gap-4">
        <CoveLogo theme="light" size="lg" showTagline={true} />
        <div className="flex items-center gap-2 text-xs font-mono text-cove-mauve">
          <span className="w-3.5 h-3.5 rounded-full border-2 border-cove-plum border-t-transparent animate-spin" />
          Verifying hospital session…
        </div>
      </div>
    )
  }

  if (!user) {
    return <LandingPage />
  }

  if (postLoginTransition) {
    const isPatient = user.role === 'patient'
    return (
      <CoveLoadingScreen
        kicker={isPatient ? 'Patient Portal' : 'Staff Console'}
        title={isPatient ? `Welcome, ${user.full_name}` : 'Entering Cove Workspace'}
        subtitle={isPatient ? 'Loading your voice receptionist…' : 'Syncing live hospital operations…'}
      />
    )
  }

  return <CoveConsole user={user} onLogout={logout} />
}

function defaultTabForRole(role: AuthUser['role'], email?: string): ConsoleTab {
  const lower = (email || '').trim().toLowerCase()
  if (lower.endsWith('@covesupervisor.in')) return 'supervisor'
  if (lower.endsWith('@covestaff.in')) return 'operations'
  if (role === 'nurse') return 'triage'
  if (role === 'admin') return 'admin_ops'
  return 'operations'
}

interface DeskQueueItem {
  queue_id: string
  escalation_id: string
  journey_id: string
  patient_id?: string | null
  patient_name: string
  urgency: string
  reason: string
  assigned_by: string
  assigned_to: string
  status: string
  notes: string
  created_at: string
}

function CoveConsole({ user, onLogout }: { user: AuthUser; onLogout: () => void }) {
  const isPatient = user.role === 'patient'
  const isAdmin = user.role === 'admin'
  const isSupervisor =
    (user.email || '').trim().toLowerCase().endsWith('@covesupervisor.in') ||
    user.department === 'Supervisor Operations'
  const [currentTab, setCurrentTab] = useState<ConsoleTab>(defaultTabForRole(user.role, user.email))
  const [isTabLoading, setIsTabLoading] = useState(false)
  const [tabReloadNonce, setTabReloadNonce] = useState(0)

  const handleTabChange = useCallback(
    (nextTab: ConsoleTab) => {
      if (user.role === 'staff' && !isSupervisor && nextTab === 'supervisor') {
        setCurrentTab('operations')
        return
      }
      setCurrentTab(nextTab)
      setIsTabLoading(true)
    },
    [isSupervisor, user.role]
  )

  const handleSimulateReload = useCallback(() => {
    setTabReloadNonce((n) => n + 1)
    setIsTabLoading(true)
  }, [])

  useEffect(() => {
    if (!isTabLoading) return
    const timer = window.setTimeout(() => setIsTabLoading(false), 480)
    return () => window.clearTimeout(timer)
  }, [isTabLoading, currentTab, tabReloadNonce])

  useEffect(() => {
    setCurrentTab(defaultTabForRole(user.role, user.email))
  }, [user.user_id, user.role, user.email])
  const timelineStorageKey = `cove_timeline_${user.user_id}`
  const readSavedTimeline = () => {
    try {
      const raw = window.localStorage.getItem(timelineStorageKey)
      return raw ? (JSON.parse(raw) as { selectedJourneyKey?: string; activeStageId?: string; verifiedStageIndex?: number; journeyId?: string }) : null
    } catch {
      return null
    }
  }
  const initialSaved = readSavedTimeline()
  const initialJourney = SAMPLE_JOURNEYS[initialSaved?.selectedJourneyKey || 'journey_a'] ?? SAMPLE_JOURNEYS.journey_a
  const initialStageId = initialSaved?.activeStageId || initialJourney.activeStageId
  const initialStageIdx = Math.max(0, COVE_STAGES.findIndex((s) => s.id === initialStageId))

  const [selectedJourneyKey, setSelectedJourneyKey] = useState<string>(initialSaved?.selectedJourneyKey || 'journey_a')
  const [journeyData, setJourneyData] = useState<CoveJourneyData>({
    ...initialJourney,
    id: initialSaved?.journeyId || initialJourney.id,
    activeStageId: initialStageId,
  })
  const [verifiedStageIndex, setVerifiedStageIndex] = useState<number>(
    Math.max(initialStageIdx, initialSaved?.verifiedStageIndex ?? 0)
  )
  const [isSafetyDrawerOpen, setIsSafetyDrawerOpen] = useState(false)
  const [interimTranscript, setInterimTranscript] = useState('')
  const [isLiveMicActive, setIsLiveMicActive] = useState(false)
  const [isTranscribing, setIsTranscribing] = useState(false)
  const [sttCustomError, setSttCustomError] = useState<string | null>(null)
  const [currentLanguage, setCurrentLanguage] = useState<'en' | 'hi' | 'kn' | 'auto'>('en')
  const [ttsEnabled, setTtsEnabled] = useState(true)
  const [isSendingTurn, setIsSendingTurn] = useState(false)

  // Voice Provider State (Gemini Live native speech-to-speech + Sarvam AI + ElevenLabs)
  const [geminiLiveConfigured, setGeminiLiveConfigured] = useState(false)
  const [geminiLiveVoice, setGeminiLiveVoice] = useState<string>('Aoede')
  const [geminiLiveVoices, setGeminiLiveVoices] = useState<VoiceOption[]>([])
  const [voiceOptions, setVoiceOptions] = useState<VoiceOption[]>(FALLBACK_VOICE_PRESETS)
  const [selectedVoiceId, setSelectedVoiceId] = useState<string>('EXAVITQu4vr4xnSDxMaL')
  const [elevenLabsConfigured, setElevenLabsConfigured] = useState(false)
  const [sarvamConfigured, setSarvamConfigured] = useState(false)
  const [voiceProviderMode, setVoiceProviderMode] = useState<'auto' | 'sarvam' | 'elevenlabs'>('auto')
  const [sarvamSpeakers, setSarvamSpeakers] = useState<Array<{ speaker: string; name: string; gender?: string }>>([
    { speaker: 'priya', name: 'Priya — Warm Indian Receptionist', gender: 'Female' },
    { speaker: 'kavya', name: 'Kavya — Calm & Clinical', gender: 'Female' },
    { speaker: 'ritu', name: 'Ritu — Clear Multilingual', gender: 'Female' },
    { speaker: 'aditya', name: 'Aditya — Reassuring', gender: 'Male' },
  ])
  const [selectedSarvamSpeaker, setSelectedSarvamSpeaker] = useState<string>('priya')
  const assistantName =
    voiceProviderMode !== 'elevenlabs' && ['rohan', 'aditya', 'aaditya'].includes(selectedSarvamSpeaker.toLowerCase())
      ? 'Rohan'
      : 'Asha'

  // Keep existing chatbot turn speaker labels synced when switching between Asha and Rohan
  useEffect(() => {
    setJourneyData((prev) => {
      const targetName = `${assistantName} (Cove Voice)`
      let changed = false
      const updatedDialogue = prev.dialogue.map((d) => {
        if (d.speaker === 'cove' && (d.speakerName === 'Asha (Cove Voice)' || d.speakerName === 'Rohan (Cove Voice)') && d.speakerName !== targetName) {
          changed = true
          return { ...d, speakerName: targetName }
        }
        return d
      })
      return changed ? { ...prev, dialogue: updatedDialogue } : prev
    })
  }, [assistantName])
  const [isVoiceModalOpen, setIsVoiceModalOpen] = useState(false)
  const [apiKeyInput, setApiKeyInput] = useState('')
  const [voiceSaveStatus, setVoiceSaveStatus] = useState<string | null>(null)
  const liveOutputBubbleIdRef = useRef<string | null>(null)
  const liveInputCommittedRef = useRef<string>('')

  // WhatsApp Companion state
  const [isWhatsAppOpen, setIsWhatsAppOpen] = useState(false)
  const [whatsAppMessages, setWhatsAppMessages] = useState<WhatsAppMessage[]>([
    {
      id: 'wp-init-1',
      sender: 'hospital',
      text: 'Welcome to ArogyaCare Digital Reception. Your verified appointment cards and prep checklists will be delivered here.',
      timestamp: '11:42 AM',
      type: 'notification',
    },
  ])

  // Flagship Demo Scenarios
  const [demoScenarios, setDemoScenarios] = useState<DemoScenario[]>(FALLBACK_DEMO_SCENARIOS)
  const [runningScenarioId, setRunningScenarioId] = useState<string | null>(null)

  // Persist last verified timeline stage across reloads
  useEffect(() => {
    const idx = COVE_STAGES.findIndex((s) => s.id === journeyData.activeStageId)
    const nextVerified = Math.max(verifiedStageIndex, idx >= 0 ? idx : 0)
    if (nextVerified !== verifiedStageIndex) {
      setVerifiedStageIndex(nextVerified)
    }
    try {
      window.localStorage.setItem(
        timelineStorageKey,
        JSON.stringify({
          selectedJourneyKey,
          activeStageId: journeyData.activeStageId,
          verifiedStageIndex: nextVerified,
          journeyId: journeyData.id,
        })
      )
    } catch {}
  }, [journeyData.activeStageId, journeyData.id, selectedJourneyKey, timelineStorageKey, verifiedStageIndex])

  // Active WebSocket & Audio playback refs
  const voiceWsRef = useRef<WebSocket | null>(null)
  const isSpeakingRef = useRef(false)
  const ttsQueueRef = useRef<{ text: string; lang: string }[]>([])
  const audioElRef = useRef<HTMLAudioElement | null>(null)
  const audioUrlRef = useRef<string | null>(null)
  const ttsAbortRef = useRef<AbortController | null>(null)
  const elevenLabsConfiguredRef = useRef(false)
  const selectedVoiceIdRef = useRef(selectedVoiceId)
  const ttsEnabledRef = useRef(ttsEnabled)
  const interimRef = useRef(interimTranscript)
  const patientCall = useWebRtcCall('patient')
  const staffDeskCall = useWebRtcCall('staff')
  const [incomingStaffCall, setIncomingStaffCall] = useState<{ journeyId: string; staffName: string } | null>(null)
  const [deskQueue, setDeskQueue] = useState<DeskQueueItem[]>([])
  const [deskAlert, setDeskAlert] = useState<DeskQueueItem | null>(null)

  useEffect(() => {
    elevenLabsConfiguredRef.current = elevenLabsConfigured
  }, [elevenLabsConfigured])
  useEffect(() => {
    selectedVoiceIdRef.current = selectedVoiceId
  }, [selectedVoiceId])
  useEffect(() => {
    ttsEnabledRef.current = ttsEnabled
  }, [ttsEnabled])
  useEffect(() => {
    interimRef.current = interimTranscript
  }, [interimTranscript])

  const loadVoiceSetup = useCallback(() => {
    api<VoiceConfig>('/api/voice/config')
      .then((cfg) => {
        setGeminiLiveConfigured(Boolean(cfg.gemini_live_configured))
        if (cfg.gemini_live_voice) setGeminiLiveVoice(cfg.gemini_live_voice)
        if (cfg.gemini_live_voices?.length) setGeminiLiveVoices(cfg.gemini_live_voices)
        setElevenLabsConfigured(cfg.elevenlabs_configured)
        setSarvamConfigured(Boolean(cfg.sarvam_configured))
        if (cfg.voice_provider_mode) setVoiceProviderMode(cfg.voice_provider_mode)
        if (cfg.voice_id) setSelectedVoiceId(cfg.voice_id)
        if (cfg.presets?.length) setVoiceOptions(cfg.presets)
        if (cfg.sarvam_speaker) setSelectedSarvamSpeaker(cfg.sarvam_speaker)
        if (cfg.sarvam_speakers?.length) setSarvamSpeakers(cfg.sarvam_speakers)
      })
      .catch(() => {})
  }, [])

  // Load full custom ElevenLabs voices list only when modal is opened
  useEffect(() => {
    if (!isVoiceModalOpen) return
    api<{ elevenlabs_configured: boolean; active_voice_id: string; voices: VoiceOption[] }>('/api/voice/voices')
      .then((data) => {
        if (data.voices?.length) setVoiceOptions(data.voices)
        if (data.active_voice_id) setSelectedVoiceId(data.active_voice_id)
        setElevenLabsConfigured(data.elevenlabs_configured)
      })
      .catch(() => {})
  }, [isVoiceModalOpen])

  // Load demo scenarios & voice config from backend (or keep static GitHub Pages fallbacks)
  useEffect(() => {
    api<{ scenarios: DemoScenario[] }>('/api/demo/scenarios')
      .then((data) => {
        if (data?.scenarios?.length) setDemoScenarios(data.scenarios)
      })
      .catch(() => {})
    loadVoiceSetup()
  }, [loadVoiceSetup])

  const loadDeskQueue = useCallback(() => {
    if (isPatient || isStaticPagesHost()) return
    api<{ queue: DeskQueueItem[] }>('/api/desk-queue')
      .then((res) => {
        if (Array.isArray(res?.queue)) setDeskQueue(res.queue)
      })
      .catch(() => {})
  }, [isPatient])

  useEffect(() => {
    loadDeskQueue()
  }, [loadDeskQueue])

  // Global Supervisor WebSocket for Front Desk Reception Console notifications
  const onSupervisorWs = useCallback(
    (data: unknown) => {
      const msg = data as { type?: string; payload?: Record<string, unknown> }
      if (msg.type === 'escalation_alert') {
        setIsSafetyDrawerOpen(true)
      } else if (msg.type === 'desk_takeover_queued' && msg.payload) {
        const item = msg.payload as unknown as DeskQueueItem
        setDeskAlert(item)
        setDeskQueue((prev) => [item, ...prev.filter((q) => q.queue_id !== item.queue_id)])
      } else if (msg.type === 'desk_queue_updated' && msg.payload) {
        const item = msg.payload as unknown as DeskQueueItem
        setDeskQueue((prev) => prev.map((q) => (q.queue_id === item.queue_id ? item : q)))
      }
    },
    []
  )
  useWebSocket('/ws/supervisor', onSupervisorWs, !isPatient && currentTab === 'operations')

  const stopAllSpeech = useCallback(() => {
    ttsAbortRef.current?.abort()
    ttsAbortRef.current = null
    if (audioElRef.current) {
      try {
        audioElRef.current.pause()
        audioElRef.current.currentTime = 0
      } catch {}
      audioElRef.current = null
    }
    if (audioUrlRef.current) {
      URL.revokeObjectURL(audioUrlRef.current)
      audioUrlRef.current = null
    }
    if ('speechSynthesis' in window) {
      window.speechSynthesis.cancel()
    }
    ttsQueueRef.current = []
    isSpeakingRef.current = false
  }, [])

  // Browser SpeechSynthesis fallback player
  const playBrowserSpeech = useCallback((text: string, lang: string, onDone: () => void) => {
    if (!('speechSynthesis' in window)) {
      onDone()
      return
    }
    const utt = new SpeechSynthesisUtterance(text)
    utt.lang = lang === 'hi' ? 'hi-IN' : 'en-IN'
    utt.rate = 1.03
    utt.onend = onDone
    utt.onerror = onDone
    window.speechSynthesis.speak(utt)
  }, [])

  // Unified TTS Player (ElevenLabs first, seamless browser fallback)
  const playNextTts = useCallback(() => {
    if (!ttsEnabledRef.current || ttsQueueRef.current.length === 0 || isSpeakingRef.current) return
    const next = ttsQueueRef.current.shift()
    if (!next) return

    isSpeakingRef.current = true
    setJourneyData((prev) => ({ ...prev, turnStatus: 'speaking' }))

    const finishItem = () => {
      isSpeakingRef.current = false
      if (ttsQueueRef.current.length > 0) {
        playNextTts()
      } else {
        setJourneyData((prev) => ({
          ...prev,
          turnStatus: 'listening',
        }))
      }
    }

    if (elevenLabsConfiguredRef.current) {
      const controller = new AbortController()
      ttsAbortRef.current = controller
      fetchElevenLabsTts(next.text, selectedVoiceIdRef.current, next.lang, controller.signal)
        .then((blob) => {
          if (controller.signal.aborted) return
          const url = URL.createObjectURL(blob)
          audioUrlRef.current = url
          const audio = new Audio(url)
          audioElRef.current = audio
          audio.onended = () => {
            if (audioUrlRef.current === url) {
              URL.revokeObjectURL(url)
              audioUrlRef.current = null
            }
            audioElRef.current = null
            finishItem()
          }
          audio.onerror = () => {
            if (audioUrlRef.current === url) {
              URL.revokeObjectURL(url)
              audioUrlRef.current = null
            }
            audioElRef.current = null
            playBrowserSpeech(next.text, next.lang, finishItem)
          }
          audio.play().catch(() => {
            playBrowserSpeech(next.text, next.lang, finishItem)
          })
        })
        .catch((err) => {
          if (err?.name === 'AbortError') {
            isSpeakingRef.current = false
            return
          }
          const msg = err instanceof Error ? err.message : ''
          if (
            msg.includes('quota_exceeded') ||
            msg.includes('401') ||
            msg.includes('402') ||
            msg.includes('502') ||
            msg.includes('503') ||
            msg.includes('Unable to reach ElevenLabs')
          ) {
            setElevenLabsConfigured(false)
            elevenLabsConfiguredRef.current = false
          }
          playBrowserSpeech(next.text, next.lang, finishItem)
        })
    } else {
      playBrowserSpeech(next.text, next.lang, finishItem)
    }
  }, [isLiveMicActive, playBrowserSpeech])

  const enqueueTts = useCallback(
    (chunk: string, lang = 'en') => {
      if (!ttsEnabledRef.current || !chunk?.trim()) return
      ttsQueueRef.current.push({ text: chunk, lang })
      playNextTts()
    },
    [playNextTts]
  )

  // Mute / Unmute AI Voice (immediately stops any active TTS speech)
  const handleToggleAiMute = useCallback(() => {
    setTtsEnabled((prev) => {
      const next = !prev
      if (!next) {
        ttsQueueRef.current = []
        isSpeakingRef.current = false
        try {
          window.speechSynthesis.cancel()
        } catch {}
        setJourneyData((j) => (j.turnStatus === 'speaking' ? { ...j, turnStatus: 'idle' } : j))
      }
      return next
    })
  }, [])

  // Connect WebSocket to active voice journey
  const connectVoiceWs = useCallback(
    (journeyId: string) => {
      if (isStaticPagesHost()) return
      if (voiceWsRef.current) {
        try {
          voiceWsRef.current.close()
        } catch {}
      }
      const ws = new WebSocket(wsUrl(`/ws/voice/${journeyId}`))
      ws.onmessage = (ev) => {
        try {
          const msg = JSON.parse(ev.data)
          if (msg.type === 'turn_status') {
            if (msg.payload?.status === 'thinking') {
              setJourneyData((prev) => ({ ...prev, turnStatus: 'thinking' }))
            }
          } else if (msg.type === 'tts_chunk') {
            // For browser fallback, stream sentence-by-sentence; for ElevenLabs we synthesize the complete reply once on turn_complete
            if (!elevenLabsConfiguredRef.current && ttsEnabledRef.current && msg.payload?.chunk) {
              enqueueTts(msg.payload.chunk, msg.payload.language)
            }
          } else if (msg.type === 'turn_complete') {
            const res = msg.payload as TurnResponse
            handleProcessBackendTurnResponse(res, !elevenLabsConfiguredRef.current)
          } else if (msg.type === 'rtc_incoming_call') {
            setIncomingStaffCall({
              journeyId: msg.payload?.journey_id || journeyId,
              staffName: msg.payload?.staff_name || 'Front-Desk Staff',
            })
          } else if (msg.type === 'rtc_call_ended') {
            setIncomingStaffCall(null)
            patientCall.endCall()
          } else if (msg.type === 'tool_event') {
            const tc = msg.payload
            if (tc?.tool_name === 'send_patient_notification' || tc?.tool === 'send_patient_notification' || tc?.tool_name === 'send_whatsapp_notification' || tc?.tool === 'send_whatsapp_notification') {
              const msgText = tc.result?.body || tc.result || tc.payload?.message || 'Hospital notification delivered.'
              setWhatsAppMessages((prev) => [
                ...prev,
                {
                  id: `wp-${Date.now()}`,
                  sender: 'hospital',
                  text: typeof msgText === 'string' ? msgText : JSON.stringify(msgText),
                  timestamp: new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }),
                  type: 'notification',
                },
              ])
            }
          }
        } catch {}
      }
      voiceWsRef.current = ws
    },
    [enqueueTts]
  )

  // Handle incoming backend turn response
  const handleProcessBackendTurnResponse = (res: TurnResponse, alreadyStreamedChunks = false) => {
    const isEscalation = Boolean(res.escalation)
    const now = new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit', second: '2-digit' })

    setJourneyData((prev) => {
      const updated = syncBackendResponseToCoveData(prev, res)
      const newTurn: TurnDialogue = {
        id: `ai-${Date.now()}`,
        speaker: isEscalation ? 'system' : 'cove',
        speakerName: isEscalation ? 'Sub-1s Safety Gate' : `${assistantName} (Cove Voice)`,
        text: res.reply,
        timestamp: now,
        sentiment: isEscalation ? 'urgent' : 'positive',
        toolCall: res.tool_calls?.[0]?.tool_name || res.tool_calls?.[0]?.tool,
      }
      return {
        ...updated,
        dialogue: [...prev.dialogue, newTurn],
      }
    })

    if (res.channel === 'whatsapp') {
      setWhatsAppMessages((prev) => [
        ...prev,
        {
          id: `wp-${Date.now()}`,
          sender: 'hospital',
          text: res.reply,
          timestamp: new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }),
        },
      ])
    } else if (!alreadyStreamedChunks && ttsEnabledRef.current && res.reply) {
      enqueueTts(res.reply, res.language)
    }

    if (isEscalation) {
      setIsSafetyDrawerOpen(true)
    }
  }

  // Create real backend journey (auto-links logged-in patient profile so Asha never asks name/phone again)
  const startNewBackendJourney = useCallback(async (forcedLang?: 'en' | 'hi' | 'kn' | 'auto', preserveTimeline = false) => {
    const lang = forcedLang || currentLanguage
    const firstName = user.full_name.split(' ')[0] || user.full_name
    const maskedPhone = user.phone ? `+91 ••••••${user.phone.slice(-4)}` : 'Verified'
    const defaultStage = isPatient ? 'PRE_VISIT_INTAKE' : 'INTENT_CLASSIFICATION'
    const saved = preserveTimeline ? readSavedTimeline() : null
    const restoredStage = saved?.activeStageId || defaultStage
    const restoredIdx = Math.max(0, COVE_STAGES.findIndex((s) => s.id === restoredStage))
    if (!preserveTimeline) {
      setVerifiedStageIndex(Math.max(0, COVE_STAGES.findIndex((s) => s.id === defaultStage)))
    } else if (saved?.verifiedStageIndex !== undefined) {
      setVerifiedStageIndex(Math.max(restoredIdx, saved.verifiedStageIndex))
    }
    try {
      const res = await api<{ journey_id: string; current_state: string; active_channel: string }>('/api/journeys', {
        method: 'POST',
        body: JSON.stringify({
          channel: 'voice',
          language: lang === 'auto' ? 'en' : lang,
          patient_id: isPatient ? user.patient_id : undefined,
        }),
      })

      const now = new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit', second: '2-digit' })
      const initialDialogue: TurnDialogue[] = [
        {
          id: `sys-${Date.now()}`,
          speaker: 'cove',
          speakerName: `${assistantName} (Cove Voice)`,
          text: isPatient
            ? `Namaste ${firstName}! Your profile is already verified (${maskedPhone}), so you don't need to repeat your name or phone number. Tap Speak and tell me how I can help today.`
            : `Inbound voice call initiated. Session ID: ${res.journey_id}. Listening for caller intent...`,
          timestamp: now,
        },
      ]

      setJourneyData((prev) => ({
        ...prev,
        id: res.journey_id,
        journeyTag: isPatient ? 'Personal Voice Session' : 'Live Active Inbound Call',
        title: isPatient ? `Voice Care for ${user.full_name}` : 'Live Voice Session (Inbound Reception)',
        subtitle: `Session ${res.journey_id}`,
        callerName: isPatient ? user.full_name : prev.callerName,
        callerNumberMasked: isPatient ? maskedPhone : prev.callerNumberMasked,
        patient: isPatient
          ? {
              ...prev.patient,
              uhid: user.patient_id || prev.patient.uhid,
              fullName: user.full_name,
              phoneMasked: maskedPhone,
            }
          : prev.patient,
        activeStageId: restoredStage,
        turnStatus: 'idle',
        dialogue: initialDialogue,
        escalation: {
          isActive: false,
          urgency: 'STANDARD',
          triggerPhrase: 'None',
          triggerCategory: 'Operational Intake',
          detectionLatencyMs: 0,
          suggestedAction: 'Active live session.',
          assignedTo: 'Automated Operations Desk',
          triageNotes: 'Live inbound session.',
        },
      }))

      connectVoiceWs(res.journey_id)
      return res.journey_id
    } catch {
      const localId = `JRN-LOCAL-${Date.now().toString(36).toUpperCase()}`
      const now = new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit', second: '2-digit' })
      setJourneyData((prev) => ({
        ...prev,
        id: localId,
        journeyTag: 'Interactive Voice Session',
        title: isPatient ? `Voice Care for ${user.full_name}` : 'Interactive Voice Session (Standalone Mode)',
        subtitle: `Session ${localId}.`,
        callerName: isPatient ? user.full_name : prev.callerName,
        callerNumberMasked: isPatient ? maskedPhone : prev.callerNumberMasked,
        patient: isPatient
          ? {
              ...prev.patient,
              uhid: user.patient_id || prev.patient.uhid,
              fullName: user.full_name,
              phoneMasked: maskedPhone,
            }
          : prev.patient,
        activeStageId: restoredStage,
        turnStatus: 'idle',
        dialogue: [
          {
            id: `sys-${Date.now()}`,
            speaker: 'cove',
            speakerName: `${assistantName} (Cove Voice)`,
            text: isPatient
              ? `Namaste ${firstName}! Your profile is recognized (${maskedPhone}). Just tap Speak and tell me what you need.`
              : `Voice session ${localId} started. Speak using your mic or type below.`,
            timestamp: now,
          },
        ],
        escalation: {
          isActive: false,
          urgency: 'STANDARD',
          triggerPhrase: 'None',
          triggerCategory: 'Operational Intake',
          detectionLatencyMs: 0,
          suggestedAction: 'Active demo session.',
          assignedTo: 'Automated Operations Desk',
          triageNotes: 'Standalone interactive session.',
        },
      }))
      return localId
    }
  }, [connectVoiceWs, currentLanguage, isPatient, user.full_name, user.patient_id, user.phone])

  // Auto-start a pre-authenticated voice session whenever a patient signs in (preserving last verified stage across reloads)
  useEffect(() => {
    if (isPatient) {
      startNewBackendJourney(undefined, true)
    }
  }, [isPatient, user.user_id])

  // Pre-warm Gemini Live WebSocket once both journeyId & Gemini Live config are ready
  useEffect(() => {
    if (
      isPatient &&
      geminiLiveConfigured &&
      !isStaticPagesHost() &&
      journeyData.id &&
      !journeyData.id.startsWith('JRN-2026') &&
      !journeyData.id.startsWith('JRN-LOCAL')
    ) {
      void geminiLive.prewarmSession({
        journeyId: journeyData.id,
        language: currentLanguage,
        voiceName: geminiLiveVoice,
      })
    }
  }, [isPatient, geminiLiveConfigured, journeyData.id])

  // Poll for active incoming staff WebRTC calls (fallback if patient refreshed or joined after supervisor clicked Call)
  useEffect(() => {
    if (!isPatient || isStaticPagesHost() || patientCall.callState !== 'idle') return
    let active = true
    const checkIncoming = async () => {
      try {
        const params = new URLSearchParams()
        if (user.patient_id) params.set('patient_id', user.patient_id)
        if (journeyData.id && !journeyData.id.startsWith('JRN-2026')) {
          params.set('journey_id', journeyData.id)
        }
        const res = await api<{ incoming?: { journey_id: string; staff_name?: string } | null }>(
          `/api/rtc/incoming?${params.toString()}`
        )
        if (!active) return
        if (res?.incoming?.journey_id) {
          setIncomingStaffCall({
            journeyId: res.incoming.journey_id,
            staffName: res.incoming.staff_name || 'Hospital Staff',
          })
        } else {
          setIncomingStaffCall((prev) => (prev ? null : prev))
        }
      } catch {
        // ignore transient poll errors
      }
    }
    checkIncoming()
    const id = setInterval(checkIncoming, 3000)
    return () => {
      active = false
      clearInterval(id)
    }
  }, [isPatient, user.patient_id, journeyData.id, patientCall.callState])

  // Switch between sample journeys or live call
  const handleSelectJourney = (key: string, liveJourneyId?: string) => {
    setSelectedJourneyKey(key)

    if (liveJourneyId) {
      // Inspect an active backend journey
      api<{ journey: any; turns: any[]; tool_calls: any[]; escalations: any[] }>(`/api/journeys/${liveJourneyId}`)
        .then((detail) => {
          if (detail?.journey) {
            const mapped = syncBackendResponseToCoveData(SAMPLE_JOURNEYS.journey_a, detail.journey)
            const mappedTurns: TurnDialogue[] = (detail.turns || []).map((t, i) => ({
              id: `t-${t.turn_id || i}`,
              speaker: t.speaker === 'assistant' ? 'cove' : 'caller',
              speakerName: t.speaker === 'assistant' ? 'Cove Voice' : mapped.callerName,
              text: t.masked_text || t.text || '',
              timestamp: new Date(t.created_at).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }),
            }))
            setJourneyData({
              ...mapped,
              id: liveJourneyId,
              dialogue: mappedTurns.length > 0 ? mappedTurns : mapped.dialogue,
            })
            connectVoiceWs(liveJourneyId)
          }
        })
        .catch(() => {})
      return
    }

    const target = SAMPLE_JOURNEYS[key]
    if (target) {
      setJourneyData(target)
      setCurrentLanguage(key === 'journey_b' ? 'hi' : 'en')
      if (key === 'journey_c') {
        setIsSafetyDrawerOpen(true)
      } else {
        setIsSafetyDrawerOpen(false)
      }
    }
  }

  // Handle stage selection in stepper (only allow previous/verified steps or immediate next step)
  const handleSelectStage = (stageId: string) => {
    const targetIdx = COVE_STAGES.findIndex((s) => s.id === stageId)
    if (targetIdx < 0) return
    if (stageId !== 'HUMAN_TRIAGE_ESCALATION' && targetIdx > verifiedStageIndex + 1) {
      return
    }
    setVerifiedStageIndex((prev) => Math.max(prev, targetIdx))
    setJourneyData((prev) => ({
      ...prev,
      activeStageId: stageId,
      turnStatus: stageId === 'HUMAN_TRIAGE_ESCALATION' ? 'escalated' : prev.turnStatus,
    }))
    if (stageId === 'HUMAN_TRIAGE_ESCALATION') {
      setIsSafetyDrawerOpen(true)
    }
  }

  // Barge-In Interrupt Action
  const handleBargeIn = useCallback(() => {
    stopAllSpeech()

    setJourneyData((prev) => ({
      ...prev,
      turnStatus: 'barge_in',
      dialogue: [
        ...prev.dialogue,
        {
          id: `barge-${Date.now()}`,
          speaker: 'system',
          speakerName: 'Energy VAD',
          text: '⚡ Caller voice energy detected: AI speech interrupted immediately via Barge-In.',
          timestamp: new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit', second: '2-digit' }),
        },
      ],
    }))

    if (voiceWsRef.current && voiceWsRef.current.readyState === WebSocket.OPEN) {
      voiceWsRef.current.send(JSON.stringify({ type: 'barge_in' }))
    }
    if (journeyData.id) {
      api(`/api/journeys/${journeyData.id}/barge-in`, { method: 'POST' }).catch(() => {})
    }
  }, [journeyData.id, stopAllSpeech])

  // Dual-mode Voice hook (prefers ElevenLabs Scribe STT when configured for high EN/HI/Hinglish accuracy, with Web Speech fallback)
  const {
    sttMode,
    micError,
    clearMicError,
    energy,
    startListening,
    stopListening,
    commitRecordedTurn,
  } = useVoice({
    language: currentLanguage === 'hi' ? 'hi-IN' : currentLanguage === 'kn' ? 'kn-IN' : 'en-IN',
    preferRecorder: elevenLabsConfigured,
    isAssistantSpeaking: journeyData.turnStatus === 'speaking',
    onTranscript: (text, final) => {
      if (final) {
        setInterimTranscript('')
        if (text.trim().length > 1) {
          handleSendTextTurn(text.trim(), 'voice')
        }
      } else {
        setInterimTranscript(text)
        if (voiceWsRef.current && voiceWsRef.current.readyState === WebSocket.OPEN) {
          voiceWsRef.current.send(JSON.stringify({ type: 'interim', text }))
        }
      }
    },
    onVADSilence: () => {
      // In browser_asr mode, restart recognition cleanly only if an interim phrase lingered without finalizing
      const pending = interimRef.current.trim()
      if (pending) {
        commitRecordedTurn()
      }
    },
    onAudioCaptured: async (blob) => {
      if (!elevenLabsConfiguredRef.current) {
        setSttCustomError('Voice recognition is unavailable in this browser window. Please type below or use Chrome/Edge.')
        return
      }
      setIsTranscribing(true)
      setSttCustomError(null)
      try {
        const res = await transcribeWithBackendStt(blob, currentLanguage)
        if (res.text) {
          handleSendTextTurn(res.text, 'voice')
        }
      } catch (err) {
        const msg = err instanceof Error ? err.message : 'Voice transcription failed.'
        if (msg.includes('quota_exceeded') || msg.includes('credits remaining') || msg.includes('(401)')) {
          setElevenLabsConfigured(false)
          elevenLabsConfiguredRef.current = false
          setSttCustomError(
            'ElevenLabs credits are exhausted on this account — switched automatically to free Browser Voice mode. Tap Speak again or type below.'
          )
          stopListening()
          setIsLiveMicActive(false)
        } else if (
          msg.includes('(502)') ||
          msg.includes('(503)') ||
          msg.includes('Unable to reach ElevenLabs')
        ) {
          setElevenLabsConfigured(false)
          elevenLabsConfiguredRef.current = false
          setSttCustomError(
            'ElevenLabs voice service is unreachable right now — switched automatically to free Browser Voice mode. Tap Speak again or type below.'
          )
          stopListening()
          setIsLiveMicActive(false)
        } else {
          setSttCustomError(msg)
        }
      } finally {
        setIsTranscribing(false)
      }
    },
    onBargeInDetected: () => {
      if (isSpeakingRef.current) {
        handleBargeIn()
      }
    },
  })

  const geminiLive = useGeminiLive({
    ttsEnabled,
    onInputTranscript: (text) => {
      setInterimTranscript(text)
    },
    onOutputTranscript: (text) => {
      if (!text.trim()) return
      const now = new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit', second: '2-digit' })
      setJourneyData((prev) => {
        const curId = liveOutputBubbleIdRef.current
        if (curId && prev.dialogue.some((d) => d.id === curId)) {
          return {
            ...prev,
            turnStatus: 'speaking',
            dialogue: prev.dialogue.map((d) => (d.id === curId ? { ...d, text, timestamp: now } : d)),
          }
        }
        const newId = `gl-ai-${Date.now()}`
        liveOutputBubbleIdRef.current = newId
        return {
          ...prev,
          turnStatus: 'speaking',
          dialogue: [
            ...prev.dialogue,
            {
              id: newId,
              speaker: 'cove',
              speakerName: 'Asha · Gemini Live',
              text,
              timestamp: now,
              sentiment: 'positive',
            },
          ],
        }
      })
    },
    onTurnComplete: (payload) => {
      const now = new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit', second: '2-digit' })
      const inTxt = (payload.input_text || '').trim()
      const outTxt = (payload.output_text || '').trim()
      const latency = typeof payload.latency_ms === 'number' ? Math.round(payload.latency_ms) : undefined

      setInterimTranscript('')
      setJourneyData((prev) => {
        let nextDialogue = [...prev.dialogue]
        if (inTxt && inTxt !== liveInputCommittedRef.current) {
          liveInputCommittedRef.current = inTxt
          const outIdx = liveOutputBubbleIdRef.current
            ? nextDialogue.findIndex((d) => d.id === liveOutputBubbleIdRef.current)
            : -1
          const callerTurn: TurnDialogue = {
            id: `gl-user-${Date.now()}`,
            speaker: 'caller',
            speakerName: prev.callerName,
            text: inTxt,
            timestamp: now,
          }
          if (outIdx >= 0) {
            nextDialogue.splice(outIdx, 0, callerTurn)
          } else {
            nextDialogue.push(callerTurn)
          }
        }
        if (outTxt && liveOutputBubbleIdRef.current) {
          nextDialogue = nextDialogue.map((d) =>
            d.id === liveOutputBubbleIdRef.current ? { ...d, text: outTxt } : d
          )
        }
        const jState = (payload.journey as { current_state?: string } | undefined)?.current_state
        return {
          ...prev,
          activeStageId: jState ? mapBackendStateToCoveStage(jState) : prev.activeStageId,
          turnStatus: 'listening',
          measuredLatencyMs: latency ?? prev.measuredLatencyMs,
          dialogue: nextDialogue,
        }
      })
      liveOutputBubbleIdRef.current = null
      liveInputCommittedRef.current = ''
    },
    onInterrupted: () => {
      liveOutputBubbleIdRef.current = null
      setJourneyData((prev) => ({
        ...prev,
        turnStatus: 'listening',
        dialogue: [
          ...prev.dialogue,
          {
            id: `barge-${Date.now()}`,
            speaker: 'system',
            speakerName: 'Gemini Live Duplex',
            text: '⚡ Caller spoke over Asha — native audio interrupted cleanly.',
            timestamp: new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit', second: '2-digit' }),
          },
        ],
      }))
    },
    onToolEvent: (tc) => {
      const toolName = String(tc?.tool || tc?.tool_name || '')
      const result = (tc?.result || {}) as Record<string, unknown>
      if (toolName === 'send_patient_notification' && result?.body) {
        setWhatsAppMessages((prev) => [
          ...prev,
          {
            id: `wp-${Date.now()}`,
            sender: 'hospital',
            text: String(result.body),
            timestamp: new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }),
            type: 'notification',
          },
        ])
      }
      setJourneyData((prev) => ({
        ...prev,
        toolAudits: [
          {
            id: `ta-${Date.now()}`,
            toolName: toolName || 'hospital_tool',
            type: 'deterministic',
            latencyMs: 35,
            status: 'SUCCESS',
            payloadSummary: JSON.stringify(result).slice(0, 140),
            timestamp: new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit', second: '2-digit' }),
          },
          ...prev.toolAudits.slice(0, 15),
        ],
      }))
    },
    onEscalation: (esc) => {
      setIsSafetyDrawerOpen(true)
      setJourneyData((prev) => ({
        ...prev,
        activeStageId: 'HUMAN_TRIAGE_ESCALATION',
        turnStatus: 'escalated',
        escalation: {
          ...prev.escalation,
          isActive: true,
          urgency: ((esc?.urgency as string) || 'URGENT') as 'CRITICAL' | 'URGENT' | 'STANDARD',
          triggerPhrase: String(esc?.reason || 'Safety trigger detected'),
          triggerCategory: 'Deterministic Safety Gate',
        },
      }))
    },
    onJourneyUpdate: (j) => {
      const jState = (j as { current_state?: string } | undefined)?.current_state
      if (jState) {
        setJourneyData((prev) => ({
          ...prev,
          activeStageId: mapBackendStateToCoveStage(jState),
        }))
      }
    },
    onError: (err) => setSttCustomError(err),
  })

  const toggleLiveMic = async () => {
    setSttCustomError(null)
    geminiLive.clearLiveError()

    if (geminiLiveConfigured && !isStaticPagesHost()) {
      if (geminiLive.isMicStreaming) {
        geminiLive.pauseMic()
        setIsLiveMicActive(false)
        setJourneyData((prev) => ({
          ...prev,
          turnStatus: prev.turnStatus === 'listening' || prev.turnStatus === 'speaking' ? 'idle' : prev.turnStatus,
        }))
      } else {
        stopAllSpeech()
        let activeJid = journeyData.id
        if (!activeJid || activeJid.startsWith('JRN-2026')) {
          activeJid = await startNewBackendJourney()
        }
        // Optimistically switch UI straight into listening while pre-warmed WS attaches mic in <50ms
        if (geminiLive.isLiveWarmed) {
          setIsLiveMicActive(true)
          setJourneyData((prev) => ({ ...prev, turnStatus: 'listening' }))
        }
        const ok = await geminiLive.startLiveSession({
          journeyId: activeJid,
          language: currentLanguage,
          voiceName: geminiLiveVoice,
        })
        setIsLiveMicActive(ok)
        if (ok) {
          setJourneyData((prev) => ({ ...prev, turnStatus: 'listening' }))
        }
      }
      return
    }

    if (isLiveMicActive) {
      stopListening()
      setIsLiveMicActive(false)
      setJourneyData((prev) => ({
        ...prev,
        turnStatus: prev.turnStatus === 'listening' ? 'idle' : prev.turnStatus,
      }))
    } else {
      // Immediately halt any ongoing AI speech when user taps Voice Listening
      const wasSpeaking = isSpeakingRef.current || journeyData.turnStatus === 'speaking'
      stopAllSpeech()
      if (wasSpeaking && voiceWsRef.current && voiceWsRef.current.readyState === WebSocket.OPEN) {
        voiceWsRef.current.send(JSON.stringify({ type: 'barge_in' }))
      }
      if (!journeyData.id || journeyData.id.startsWith('JRN-2026')) {
        await startNewBackendJourney()
      }
      const started = await startListening()
      setIsLiveMicActive(started)
      if (started) {
        setJourneyData((prev) => ({ ...prev, turnStatus: 'listening' }))
      }
    }
  }

  // Close live mic / hands-free cleanly if user closes or navigates away from the tab
  useEffect(() => {
    const closeMicOnExit = () => {
      geminiLive.stopLiveSession()
      stopAllSpeech()
      stopListening()
      setIsLiveMicActive(false)
    }
    window.addEventListener('beforeunload', closeMicOnExit)
    window.addEventListener('pagehide', closeMicOnExit)
    return () => {
      window.removeEventListener('beforeunload', closeMicOnExit)
      window.removeEventListener('pagehide', closeMicOnExit)
    }
  }, [geminiLive, stopAllSpeech, stopListening])

  // Send turn (from voice, fallback text input, or WhatsApp)
  const handleSendTextTurn = async (text: string, channel: 'voice' | 'whatsapp' = 'voice') => {
    if (!text.trim()) return

    const now = new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit', second: '2-digit' })

    if (channel === 'whatsapp') {
      setWhatsAppMessages((prev) => [
        ...prev,
        {
          id: `wp-${Date.now()}`,
          sender: 'patient',
          text,
          timestamp: now,
          status: 'sent',
        },
      ])
    } else {
      const userTurn: TurnDialogue = {
        id: `turn-${Date.now()}`,
        speaker: 'caller',
        speakerName: journeyData.callerName,
        text,
        timestamp: now,
        sentiment: text.toLowerCase().includes('chest') ? 'urgent' : 'neutral',
      }
      setJourneyData((prev) => ({
        ...prev,
        turnStatus: 'thinking',
        dialogue: [...prev.dialogue, userTurn],
      }))
    }

    // If Gemini Live WS is pre-warmed or active, route typed text directly into the live session
    if (channel === 'voice' && geminiLive.isLiveWarmed && geminiLive.sendLiveText(text)) {
      liveInputCommittedRef.current = text.trim()
      return
    }

    // Try WebSocket turn if open
    if (channel === 'voice' && voiceWsRef.current && voiceWsRef.current.readyState === WebSocket.OPEN) {
      voiceWsRef.current.send(
        JSON.stringify({
          type: 'turn',
          text,
          channel: 'voice',
          language: currentLanguage,
        })
      )
      return
    }

    // Otherwise use REST API
    let activeId = journeyData.id
    try {
      if (!activeId || activeId.startsWith('JRN-2026')) {
        const createdId = await startNewBackendJourney(undefined)
        if (!createdId) {
          throw new Error('Could not initialize live backend session')
        }
        activeId = createdId
      }

      const res = await api<TurnResponse>(`/api/journeys/${activeId}/turn`, {
        method: 'POST',
        body: JSON.stringify({
          text,
          channel,
          language: currentLanguage,
        }),
      })
      handleProcessBackendTurnResponse(res)
    } catch {
      const localRes = processLocalDemoTurn(
        activeId,
        text,
        channel,
        currentLanguage,
        isPatient
          ? { fullName: user.full_name, phone: user.phone, patientId: user.patient_id }
          : undefined
      )
      handleProcessBackendTurnResponse(localRes)
    }
  }

  // 1-Click Flagship Demo Scenarios Runner
  const handleRunDemoScenario = async (sc: DemoScenario) => {
    setRunningScenarioId(sc.id)
    const forcedLang = (sc.language === 'hi' ? 'hi' : 'en') as 'en' | 'hi'
    setCurrentLanguage(forcedLang)

    const newId = await startNewBackendJourney(forcedLang)
    if (!newId) {
      setRunningScenarioId(null)
      return
    }

    for (let i = 0; i < sc.turns.length; i++) {
      const turn = sc.turns[i]
      await handleSendTextTurn(turn, (sc.channel as 'voice' | 'whatsapp') || 'voice')
      await new Promise((r) => setTimeout(r, 1200))
    }
    setRunningScenarioId(null)
  }

  // Handle transfer complete from drawer
  const handleCompleteTransfer = (notes: string) => {
    setJourneyData((prev) => ({
      ...prev,
      turnStatus: 'escalated',
      dialogue: [
        ...prev.dialogue,
        {
          id: `transfer-${Date.now()}`,
          speaker: 'staff',
          speakerName: 'Triage Nurse Kavya',
          text: `Warm call takeover complete. Disposition notes logged: "${notes}". Live bridge active.`,
          timestamp: new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit', second: '2-digit' }),
        },
      ],
      escalation: {
        ...prev.escalation,
        triageNotes: notes,
      },
    }))
    setIsSafetyDrawerOpen(false)
  }

  const voiceSettingsModal = isVoiceModalOpen ? (
    <div className="fixed inset-0 z-50 bg-cove-noir/50 backdrop-blur-sm flex items-center justify-center p-4">
      <div className="bg-white border border-cove-mauve/30 rounded-2xl shadow-cove-deep max-w-md w-full p-5 space-y-4">
        <div className="flex items-center justify-between border-b border-cove-mauve/20 pb-3">
          <div>
            <h3 className="font-display font-semibold text-base text-cove-noir">Voice Provider &amp; Speech Settings</h3>
            <p className="text-[11px] text-cove-mauve">Choose {assistantName}&apos;s voice between Sarvam AI and ElevenLabs</p>
          </div>
          <button
            onClick={() => setIsVoiceModalOpen(false)}
            className="text-xs px-2 py-1 rounded-lg bg-cove-ivory text-cove-noir hover:bg-cove-sand/40"
          >
            Close
          </button>
        </div>

        <div className="space-y-3">
          <div>
            <label className="block text-xs font-medium text-cove-noir mb-1.5">Active Voice Provider</label>
            <div className="grid grid-cols-3 gap-1.5 bg-cove-ivory p-1 rounded-xl border border-cove-mauve/25">
              {([
                { id: 'auto', label: 'Auto (HI→Sarvam)' },
                { id: 'sarvam', label: 'Sarvam AI' },
                { id: 'elevenlabs', label: '11Labs' },
              ] as const).map((opt) => (
                <button
                  key={opt.id}
                  type="button"
                  onClick={() => setVoiceProviderMode(opt.id)}
                  className={`py-1.5 px-2 rounded-lg text-[11px] font-semibold transition-all ${
                    voiceProviderMode === opt.id
                      ? 'bg-cove-plum text-cove-ivory shadow-sm'
                      : 'text-cove-noir/75 hover:bg-white/70'
                  }`}
                >
                  {opt.label}
                </button>
              ))}
            </div>
            <p className="text-[10px] text-cove-mauve mt-1">
              Sarvam: {sarvamConfigured ? 'Configured' : 'Not set'} · ElevenLabs: {elevenLabsConfigured ? 'Configured' : 'Not set'}
            </p>
          </div>

          {voiceProviderMode !== 'elevenlabs' && (
            <div>
              <label className="block text-xs font-medium text-cove-noir mb-1">Sarvam Speaker (Hindi &amp; Multilingual)</label>
              <select
                value={selectedSarvamSpeaker}
                onChange={(e) => setSelectedSarvamSpeaker(e.target.value)}
                className="w-full bg-cove-ivory border border-cove-mauve/30 rounded-xl px-3 py-2 text-xs text-cove-noir"
              >
                {sarvamSpeakers.map((s) => (
                  <option key={s.speaker} value={s.speaker}>
                    {s.name}
                  </option>
                ))}
              </select>
            </div>
          )}

          {voiceProviderMode !== 'sarvam' && (
            <div>
              <label className="block text-xs font-medium text-cove-noir mb-1">ElevenLabs Voice</label>
              <select
                value={selectedVoiceId}
                onChange={(e) => setSelectedVoiceId(e.target.value)}
                className="w-full bg-cove-ivory border border-cove-mauve/30 rounded-xl px-3 py-2 text-xs text-cove-noir"
              >
                {voiceOptions.map((v) => (
                  <option key={v.voice_id} value={v.voice_id}>
                    {v.name} {v.accent ? `(${v.accent})` : ''}
                  </option>
                ))}
              </select>
            </div>
          )}

          {isAdmin && (
            <div>
              <label className="block text-xs font-medium text-cove-noir mb-1">
                ElevenLabs API Key {elevenLabsConfigured && <span className="text-cove-success">(Configured)</span>}
              </label>
              <input
                type="password"
                value={apiKeyInput}
                onChange={(e) => setApiKeyInput(e.target.value)}
                placeholder={elevenLabsConfigured ? '•••••••• (leave blank to keep current key)' : 'sk_...'}
                className="w-full bg-cove-ivory border border-cove-mauve/30 rounded-xl px-3 py-2 text-xs text-cove-noir"
              />
            </div>
          )}

          {voiceSaveStatus && (
            <div className="text-xs px-3 py-2 rounded-xl bg-cove-ivory border border-cove-mauve/25 text-cove-noir">
              {voiceSaveStatus}
            </div>
          )}
        </div>

        <div className="flex items-center justify-end gap-2 pt-2 border-t border-cove-mauve/20">
          <button
            type="button"
            onClick={async () => {
              const testLang = voiceProviderMode === 'elevenlabs' ? 'en' : 'hi'
              const testText =
                testLang === 'hi'
                  ? assistantName === 'Rohan'
                    ? 'नमस्ते, मैं रोहन हूँ। आपकी क्या मदद कर सकता हूँ?'
                    : 'नमस्ते, मैं आशा हूँ। आपकी क्या मदद कर सकती हूँ?'
                  : `Namaste! I am ${assistantName} from ArogyaCare Front Desk. How may I assist you today?`
              setVoiceSaveStatus(`Testing ${voiceProviderMode === 'elevenlabs' ? '11Labs' : 'Sarvam'} voice...`)
              try {
                const blob = await fetchElevenLabsTts(
                  testText,
                  voiceProviderMode === 'sarvam' ? selectedSarvamSpeaker : selectedVoiceId,
                  testLang
                )
                const url = URL.createObjectURL(blob)
                const audio = new Audio(url)
                audio.onended = () => URL.revokeObjectURL(url)
                await audio.play()
                setVoiceSaveStatus('Voice test succeeded!')
              } catch (err) {
                setVoiceSaveStatus(err instanceof Error ? err.message : 'Test failed — check API key.')
              }
            }}
            className="btn-cove-ghost text-xs"
          >
            Test Voice
          </button>
          <button
            type="button"
            onClick={async () => {
              setVoiceSaveStatus('Saving...')
              try {
                const payload: {
                  provider: string
                  voice_id: string
                  sarvam_speaker: string
                  api_key?: string
                } = {
                  provider: voiceProviderMode,
                  voice_id: selectedVoiceId,
                  sarvam_speaker: selectedSarvamSpeaker,
                }
                if (isAdmin && apiKeyInput.trim()) payload.api_key = apiKeyInput.trim()
                const cfg = await api<VoiceConfig>('/api/voice/config', {
                  method: 'POST',
                  body: JSON.stringify(payload),
                })
                setElevenLabsConfigured(cfg.elevenlabs_configured)
                setSarvamConfigured(Boolean(cfg.sarvam_configured))
                setApiKeyInput('')
                loadVoiceSetup()
                setVoiceSaveStatus(`Saved! Active mode: ${voiceProviderMode.toUpperCase()}.`)
              } catch (err) {
                setVoiceSaveStatus(err instanceof Error ? err.message : 'Failed to save voice settings.')
              }
            }}
            className="px-4 py-2 rounded-xl bg-cove-plum text-cove-ivory text-xs font-medium hover:bg-cove-noir"
          >
            Save Settings
          </button>
        </div>
      </div>
    </div>
  ) : null

  if (isPatient) {
    return (
      <>
        <PatientPortalView
          user={user}
          onLogout={() => {
            geminiLive.stopLiveSession()
            stopAllSpeech()
            if (isLiveMicActive) {
              stopListening()
              setIsLiveMicActive(false)
            }
            onLogout()
          }}
          journey={journeyData}
          isLiveMicActive={geminiLive.isMicStreaming || isLiveMicActive}
          onToggleLiveMic={toggleLiveMic}
          onCommitRecordedTurn={commitRecordedTurn}
          onBargeIn={() => {
            if (geminiLive.isLiveWarmed) {
              geminiLive.interruptLive()
            } else {
              handleBargeIn()
            }
          }}
          micEnergy={geminiLive.isMicStreaming ? geminiLive.micEnergy : energy}
          sttMode={sttMode}
          isTranscribing={isTranscribing}
          interimTranscript={interimTranscript}
          micError={sttCustomError || geminiLive.liveError || micError}
          onClearMicError={() => {
            setSttCustomError(null)
            geminiLive.clearLiveError()
            clearMicError()
          }}
          geminiLiveConfigured={geminiLiveConfigured}
          geminiLiveState={geminiLive.connectionState}
          geminiLiveAiSpeaking={geminiLive.isAiSpeaking}
          onSendTextTurn={handleSendTextTurn}
          onResetCall={() => {
            geminiLive.stopLiveSession()
            setIsLiveMicActive(false)
            stopAllSpeech()
            startNewBackendJourney()
          }}
          currentLanguage={currentLanguage}
          onSelectLanguage={(nextLang) => {
            setCurrentLanguage(nextLang)
            if (geminiLiveConfigured && !isStaticPagesHost() && journeyData.id && !journeyData.id.startsWith('JRN-2026')) {
              if (geminiLive.isMicStreaming) {
                void geminiLive.startLiveSession({
                  journeyId: journeyData.id,
                  language: nextLang,
                  voiceName: geminiLiveVoice,
                })
              } else {
                void geminiLive.prewarmSession({
                  journeyId: journeyData.id,
                  language: nextLang,
                  voiceName: geminiLiveVoice,
                })
              }
            }
          }}
          ttsEnabled={ttsEnabled}
          onToggleTts={() => {
            if (ttsEnabled) stopAllSpeech()
            setTtsEnabled(!ttsEnabled)
          }}
          voiceOptions={geminiLiveConfigured && geminiLiveVoices.length > 0 ? geminiLiveVoices : voiceOptions}
          selectedVoiceId={geminiLiveConfigured ? geminiLiveVoice : selectedVoiceId}
          onSelectVoice={async (vid) => {
            if (geminiLiveConfigured) {
              setGeminiLiveVoice(vid)
              await api('/api/voice/config', {
                method: 'POST',
                body: JSON.stringify({ live_voice: vid }),
              }).catch(() => {})
              if (geminiLive.isLiveConnected && journeyData.id) {
                await geminiLive.startLiveSession({
                  journeyId: journeyData.id,
                  language: currentLanguage,
                  voiceName: vid,
                })
              }
              return
            }
            setSelectedVoiceId(vid)
            await api('/api/voice/config', {
              method: 'POST',
              body: JSON.stringify({ voice_id: vid }),
            }).catch(() => {})
          }}
          elevenLabsConfigured={elevenLabsConfigured}
          onOpenVoiceSettings={() => setIsVoiceModalOpen(true)}
          whatsAppMessages={whatsAppMessages}
          verifiedStageIndex={verifiedStageIndex}
          onSelectStage={handleSelectStage}
          assistantName={assistantName}
          incomingStaffCall={incomingStaffCall}
          callState={patientCall.callState}
          callError={patientCall.errorMsg}
          isCallMuted={patientCall.isMuted}
          onAnswerIncomingCall={(jid) => {
            geminiLive.stopLiveSession()
            stopAllSpeech()
            if (isLiveMicActive) {
              stopListening()
              setIsLiveMicActive(false)
            }
            patientCall.answerCall(jid)
          }}
          onDeclineIncomingCall={() => setIncomingStaffCall(null)}
          onToggleCallMute={patientCall.toggleMute}
          onEndLiveCall={() => {
            setIncomingStaffCall(null)
            patientCall.endCall()
          }}
        />
        {voiceSettingsModal}
      </>
    )
  }

  return (
    <div
      className={`relative bg-cove-ivory text-cove-noir flex flex-col font-sans selection:bg-cove-sand selection:text-cove-noir overflow-x-hidden ${
        currentTab === 'operations' ? 'min-h-screen lg:h-screen lg:overflow-hidden' : 'min-h-screen'
      }`}
    >
      {/* Same Interactive ShapeGrid Backdrop as Landing Page */}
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
          speed={0.2}
          glow={0}
          twinkle={0}
          fade={0.95}
          clickCascade={true}
        />
      </div>

      <div className="relative z-10 flex-1 flex flex-col min-h-0">
        {/* 1. Clean Floating Brand Top Header */}
        <CoveHeader
          currentTab={currentTab}
          onTabChange={handleTabChange}
          selectedJourneyKey={selectedJourneyKey}
          onJourneyChange={handleSelectJourney}
          isLiveMicActive={isLiveMicActive}
          onToggleLiveMic={toggleLiveMic}
          hasCriticalAlert={journeyData.escalation.isActive}
          onOpenVoiceSettings={isAdmin ? () => setIsVoiceModalOpen(true) : undefined}
          onSimulateReload={handleSimulateReload}
          isTabLoading={isTabLoading}
        />

        {/* Incoming or Active 2-Way Live Voice Call from Hospital Staff */}
        {(incomingStaffCall || patientCall.callState !== 'idle') && (
          <div className="max-w-5xl mx-auto w-full px-4 pt-3">
            <div className="rounded-2xl bg-cove-noir text-cove-ivory border border-cove-plum/50 px-4 py-3 flex flex-wrap items-center justify-between gap-3 shadow-lg">
              <div className="flex items-center gap-3 text-sm">
                <span className={`w-3 h-3 rounded-full ${patientCall.callState === 'connected' ? 'bg-emerald-400 animate-pulse' : 'bg-amber-400 animate-ping'}`} />
                <div>
                  <p className="font-semibold">
                    {patientCall.callState === 'connected'
                      ? `Live 2-Way Voice Call with ${incomingStaffCall?.staffName || 'Hospital Staff'}`
                      : patientCall.callState === 'connecting'
                      ? 'Connecting live audio…'
                      : `Incoming live call from ${incomingStaffCall?.staffName || 'Hospital Staff'}`}
                  </p>
                  {patientCall.errorMsg && <p className="text-xs text-rose-300">{patientCall.errorMsg}</p>}
                </div>
              </div>
              <div className="flex items-center gap-2">
                {patientCall.callState === 'idle' && incomingStaffCall && (
                  <>
                    <button
                      onClick={() => {
                        stopAllSpeech()
                        patientCall.answerCall(incomingStaffCall.journeyId)
                      }}
                      className="px-3.5 py-1.5 rounded-full bg-emerald-600 hover:bg-emerald-500 text-white text-xs font-medium flex items-center gap-1.5"
                    >
                      <PhoneCall size={13} /> Answer Call
                    </button>
                    <button
                      onClick={() => setIncomingStaffCall(null)}
                      className="px-3 py-1.5 rounded-full bg-white/10 hover:bg-white/20 text-xs flex items-center gap-1.5"
                    >
                      <PhoneOff size={13} /> Decline
                    </button>
                  </>
                )}
                {patientCall.callState !== 'idle' && (
                  <>
                    <button
                      onClick={patientCall.toggleMute}
                      className="px-3 py-1.5 rounded-full bg-white/10 hover:bg-white/20 text-xs flex items-center gap-1.5"
                    >
                      {patientCall.isMuted ? <MicOff size={13} /> : <Mic size={13} />}
                      {patientCall.isMuted ? 'Unmute' : 'Mute'}
                    </button>
                    <button
                      onClick={() => {
                        setIncomingStaffCall(null)
                        patientCall.endCall()
                      }}
                      className="px-3.5 py-1.5 rounded-full bg-rose-600 hover:bg-rose-500 text-white text-xs font-medium flex items-center gap-1.5"
                    >
                      <PhoneOff size={13} /> End Call
                    </button>
                  </>
                )}
              </div>
            </div>
          </div>
        )}

        {/* 2. Sleek Active Voice Call Monitor Bar (Front Desk Reception Console only) */}
        {user.role === 'staff' && currentTab === 'operations' && (
          <>
            <ActiveCallBar
              journey={journeyData}
              onBargeIn={handleBargeIn}
              isLiveMicActive={isLiveMicActive}
              onToggleMic={toggleLiveMic}
              micEnergy={energy}
              onEndCall={() => {
                stopAllSpeech()
                if (isLiveMicActive) {
                  stopListening()
                  setIsLiveMicActive(false)
                }
                startNewBackendJourney()
              }}
              onSelectLanguage={(l) => setCurrentLanguage(l)}
              currentLanguage={currentLanguage}
              voiceOptions={voiceOptions}
              selectedVoiceId={selectedVoiceId}
              onSelectVoice={async (vid) => {
                setSelectedVoiceId(vid)
                await api('/api/voice/config', {
                  method: 'POST',
                  body: JSON.stringify({ voice_id: vid }),
                }).catch(() => {})
              }}
              elevenLabsConfigured={elevenLabsConfigured}
              onOpenVoiceSettings={() => setIsVoiceModalOpen(true)}
            />

            {/* 3. Clean Patient-Journey Stepper */}
            <JourneyStepper
              activeStageId={journeyData.activeStageId}
              verifiedStageIndex={verifiedStageIndex}
              onSelectStage={handleSelectStage}
            />

            {/* Supervisor Desk Takeover Notification + Reception Desk Queue */}
            {(deskAlert || deskQueue.some((q) => q.status !== 'COMPLETED') || staffDeskCall.callState !== 'idle') && (() => {
              const inProgressItem = deskQueue.find((q) => q.status === 'IN_PROGRESS')
              const waitingItems = deskQueue.filter((q) => q.status === 'WAITING')
              const isFrontDeskOnCall =
                staffDeskCall.callState !== 'idle' || Boolean(inProgressItem) || isLiveMicActive

              return (
                <div className="w-full px-5 sm:px-8 pt-3 space-y-2">
                  {staffDeskCall.callState !== 'idle' && (
                    <div className="rounded-xl bg-cove-noir text-cove-ivory border border-cove-plum/50 px-4 py-2.5 flex flex-wrap items-center justify-between gap-3 text-xs">
                      <div className="flex items-center gap-2.5">
                        <span className={`w-2.5 h-2.5 rounded-full ${staffDeskCall.callState === 'connected' ? 'bg-emerald-400 animate-pulse' : 'bg-amber-400 animate-ping'}`} />
                        <span className="font-semibold">
                          {staffDeskCall.callState === 'connected'
                            ? `Live 2-Way Desk Call (${staffDeskCall.activeJourneyId})`
                            : `Connecting Desk Call (${staffDeskCall.activeJourneyId})…`}
                          {waitingItems.length > 0 && ` • ${waitingItems.length} next in queue`}
                        </span>
                      </div>
                      <div className="flex items-center gap-2">
                        <button
                          onClick={staffDeskCall.toggleMute}
                          className="px-3 py-1 rounded-full bg-white/10 hover:bg-white/20 text-xs flex items-center gap-1"
                        >
                          {staffDeskCall.isMuted ? <MicOff size={12} /> : <Mic size={12} />}
                          {staffDeskCall.isMuted ? 'Unmute' : 'Mute'}
                        </button>
                        <button
                          onClick={staffDeskCall.endCall}
                          className="px-3 py-1 rounded-full bg-rose-600 hover:bg-rose-500 text-white text-xs flex items-center gap-1"
                        >
                          <PhoneOff size={12} /> End Call
                        </button>
                      </div>
                    </div>
                  )}

                  {deskAlert && (
                    <div className="rounded-xl bg-amber-500/15 border border-amber-500/40 px-4 py-2.5 flex flex-wrap items-center justify-between gap-3 text-xs">
                      <div className="flex items-center gap-2.5">
                        <span className="w-2.5 h-2.5 rounded-full bg-amber-500 animate-ping" />
                        <span className="font-semibold text-cove-noir">
                          {isFrontDeskOnCall
                            ? `Front Desk On Call — ${deskAlert.patient_name} (${deskAlert.queue_id}) added to queue`
                            : `Supervisor Takeover Alert (${deskAlert.queue_id}): ${deskAlert.patient_name} — ${deskAlert.reason}`}
                        </span>
                      </div>
                      <div className="flex items-center gap-2">
                        <button
                          disabled={isFrontDeskOnCall}
                          title={isFrontDeskOnCall ? 'Finish current call before taking the next call in queue' : 'Open in Reception Console'}
                          onClick={async () => {
                            await api(`/api/desk-queue/${deskAlert.queue_id}/action`, {
                              method: 'POST',
                              body: JSON.stringify({ action: 'start', staff_name: user.full_name }),
                            }).catch(() => {})
                            handleSelectJourney('journey_a', deskAlert.journey_id)
                            setDeskAlert(null)
                            loadDeskQueue()
                          }}
                          className="btn-cove-plum !rounded-full !py-1 !px-3 text-xs disabled:opacity-45"
                        >
                          {isFrontDeskOnCall ? 'Queued (On Call)' : 'Open in Desk'}
                        </button>
                        <button
                          onClick={() => setDeskAlert(null)}
                          className="btn-cove-ghost !rounded-full !py-1 !px-2.5 text-xs"
                        >
                          Dismiss
                        </button>
                      </div>
                    </div>
                  )}

                  {(inProgressItem || waitingItems.length > 0) && (
                    <div className="rounded-xl bg-cove-ivory/90 border border-cove-mauve/25 px-4 py-2.5 flex flex-wrap items-center justify-between gap-3">
                      <div className="flex items-center gap-2 text-xs">
                        <span className="font-mono uppercase tracking-wider text-cove-plum font-semibold">
                          Reception Desk Queue ({waitingItems.length} waiting{inProgressItem ? ' • 1 active' : ''})
                        </span>
                        {isFrontDeskOnCall && (
                          <span className="px-2 py-0.5 rounded-full bg-amber-500/15 text-amber-800 font-mono text-[10px]">
                            On Call — Next calls queued
                          </span>
                        )}
                      </div>
                      <div className="flex flex-wrap items-center gap-2">
                        {[...(inProgressItem ? [inProgressItem] : []), ...waitingItems]
                          .slice(0, 6)
                          .map((item) => {
                            const waitPos = waitingItems.findIndex((w) => w.queue_id === item.queue_id) + 1
                            const isWaiting = item.status === 'WAITING'
                            const blockedByActiveCall = isWaiting && isFrontDeskOnCall
                            return (
                              <div
                                key={item.queue_id}
                                className={`flex items-center gap-2 px-3 py-1 rounded-full border text-xs ${
                                  item.status === 'IN_PROGRESS'
                                    ? 'bg-emerald-50 border-emerald-400/50'
                                    : 'bg-white border-cove-mauve/25'
                                }`}
                              >
                                {isWaiting && (
                                  <span className="font-mono text-[10px] px-1.5 py-0.5 rounded bg-cove-plum/10 text-cove-plum font-bold">
                                    #{waitPos}
                                  </span>
                                )}
                                <span className={item.urgency === 'CRITICAL' ? 'text-rose-600 font-bold' : 'text-amber-700 font-semibold'}>
                                  {item.urgency}
                                </span>
                                <span className="font-medium text-cove-noir">{item.patient_name}</span>
                                <span className="font-mono text-[10px] text-cove-mauve">{item.status}</span>
                                {isWaiting && (
                                  <>
                                    <button
                                      disabled={blockedByActiveCall}
                                      title={blockedByActiveCall ? 'Finish current call first' : 'Take this queued call'}
                                      onClick={async () => {
                                        await api(`/api/desk-queue/${item.queue_id}/action`, {
                                          method: 'POST',
                                          body: JSON.stringify({ action: 'start', staff_name: user.full_name }),
                                        }).catch(() => {})
                                        handleSelectJourney('journey_a', item.journey_id)
                                        loadDeskQueue()
                                      }}
                                      className="text-cove-plum hover:underline font-semibold disabled:opacity-40 disabled:no-underline"
                                    >
                                      Take
                                    </button>
                                    <button
                                      disabled={blockedByActiveCall}
                                      title={blockedByActiveCall ? 'Finish current call first' : 'Start 2-way voice call'}
                                      onClick={async () => {
                                        await api(`/api/desk-queue/${item.queue_id}/action`, {
                                          method: 'POST',
                                          body: JSON.stringify({ action: 'start', staff_name: user.full_name }),
                                        }).catch(() => {})
                                        staffDeskCall.startCall(item.journey_id, user.full_name)
                                        loadDeskQueue()
                                      }}
                                      className="text-emerald-700 hover:underline font-semibold disabled:opacity-40 disabled:no-underline"
                                    >
                                      Call
                                    </button>
                                  </>
                                )}
                                <button
                                  onClick={async () => {
                                    if (item.status === 'IN_PROGRESS' && staffDeskCall.callState !== 'idle') {
                                      staffDeskCall.endCall()
                                    }
                                    await api(`/api/desk-queue/${item.queue_id}/action`, {
                                      method: 'POST',
                                      body: JSON.stringify({ action: 'complete', staff_name: user.full_name }),
                                    }).catch(() => {})
                                    loadDeskQueue()
                                  }}
                                  className="text-cove-mauve hover:text-cove-noir font-medium"
                                >
                                  Done
                                </button>
                              </div>
                            )
                          })}
                      </div>
                    </div>
                  )}
                </div>
              )
            })()}
          </>
        )}

        {/* 4. Main Views Canvas */}
        <main
          className={`flex-1 flex flex-col w-full px-5 sm:px-8 ${
            user.role === 'staff' && currentTab === 'operations' ? 'py-3 min-h-0 lg:overflow-hidden' : 'py-5 min-h-0'
          }`}
        >
        <AnimatePresence mode="wait">
          {isTabLoading ? (
            <motion.div
              key={`skeleton-${currentTab}-${tabReloadNonce}`}
              initial={{ opacity: 0 }}
              animate={{ opacity: 1 }}
              exit={{ opacity: 0 }}
              transition={{ duration: 0.16 }}
              className="flex-1 min-h-0 h-full"
            >
              <TabContentSkeleton
                variant={user.role === 'staff' && currentTab === 'operations' ? 'console' : 'analytics'}
                theme="light"
              />
            </motion.div>
          ) : (
            <motion.div
              key={`panel-${currentTab}-${tabReloadNonce}`}
              initial={{ opacity: 0, y: 8 }}
              animate={{ opacity: 1, y: 0 }}
              exit={{ opacity: 0, y: -4 }}
              transition={{ duration: 0.24, ease: [0.22, 1, 0.36, 1] }}
              className="flex-1 min-h-0 h-full"
            >
              {user.role === 'staff' && currentTab === 'operations' ? (
                <div className="grid grid-cols-1 lg:grid-cols-12 gap-5 lg:h-full lg:min-h-0">
                  {/* Left Column: Live Conversation & Voice Stream (6 cols) */}
                  <div className="lg:col-span-6 lg:h-full lg:min-h-0">
                    <ConversationPanel
                      dialogue={journeyData.dialogue}
                      onSendTextTurn={(text) => handleSendTextTurn(text, 'voice')}
                      interimTranscript={interimTranscript}
                      isListening={isLiveMicActive || journeyData.turnStatus === 'listening'}
                      isLiveMicActive={isLiveMicActive}
                      onToggleLiveMic={toggleLiveMic}
                      onCommitRecordedTurn={commitRecordedTurn}
                      sttMode={sttMode}
                      isTranscribing={isTranscribing}
                      micError={sttCustomError || micError}
                      onClearMicError={() => {
                        setSttCustomError(null)
                        clearMicError()
                      }}
                      elevenLabsConfigured={elevenLabsConfigured}
                      onToggleWhatsApp={() => setIsWhatsAppOpen(!isWhatsAppOpen)}
                      isWhatsAppOpen={isWhatsAppOpen}
                      demoScenarios={demoScenarios}
                      onRunScenario={handleRunDemoScenario}
                      runningScenarioId={runningScenarioId}
                      onResetJourney={() => {
                        stopAllSpeech()
                        startNewBackendJourney()
                      }}
                      ttsEnabled={ttsEnabled}
                      onToggleTts={() => {
                        if (ttsEnabled) stopAllSpeech()
                        setTtsEnabled(!ttsEnabled)
                      }}
                      turnStatus={journeyData.turnStatus}
                      micEnergy={energy}
                      assistantName={assistantName}
                    />
                  </div>

                  {/* Right Column: Extracted Context & Hospital Tool Actions (6 cols) */}
                  <div className="lg:col-span-6 lg:h-full lg:min-h-0">
                    <ExtractedContextPanel journey={journeyData} />
                  </div>
                </div>
              ) : (
                /* Role-Differentiated Staff / Nurse / Admin Operations Workspace */
                <SupervisorAnalyticsView
                  userRole={user.role as 'staff' | 'nurse' | 'admin'}
                  activeTab={currentTab}
                  onSelectJourney={(key, liveId) => {
                    if (user.role === 'staff') {
                      handleSelectJourney(key, liveId)
                      handleTabChange('operations')
                    }
                  }}
                />
              )}
            </motion.div>
          )}
        </AnimatePresence>
      </main>

      {/* 5. Synced WhatsApp Companion Drawer */}
      <WhatsAppCompanion
        isOpen={isWhatsAppOpen}
        onClose={() => setIsWhatsAppOpen(false)}
        journeyId={journeyData.id}
        patientName={journeyData.patient.fullName}
        messages={whatsAppMessages}
        onSendMessage={(text) => handleSendTextTurn(text, 'whatsapp')}
      />

      {/* 6. Clinical Safety & Human Handoff Alert Drawer */}
      <ClinicalSafetyDrawer
        isOpen={isSafetyDrawerOpen}
        onClose={() => setIsSafetyDrawerOpen(false)}
        escalation={journeyData.escalation}
        patient={journeyData.patient}
        callerPhoneMasked={journeyData.callerNumberMasked}
        onCompleteTransfer={handleCompleteTransfer}
      />

      {/* ElevenLabs Voice Settings Modal */}
      {voiceSettingsModal}

      </div>
    </div>
  )
}
