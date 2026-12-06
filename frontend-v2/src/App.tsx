import React, { useState, useCallback, useEffect, useRef } from 'react'
import CoveHeader from './components/CoveHeader'
import ActiveCallBar from './components/ActiveCallBar'
import JourneyStepper from './components/JourneyStepper'
import ConversationPanel from './components/ConversationPanel'
import ExtractedContextPanel from './components/ExtractedContextPanel'
import ClinicalSafetyDrawer from './components/ClinicalSafetyDrawer'
import SupervisorAnalyticsView from './components/SupervisorAnalyticsView'
import WhatsAppCompanion, { type WhatsAppMessage } from './components/WhatsAppCompanion'
import CoveLogo from './components/CoveLogo'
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
import { api, wsUrl, type TurnResponse, type DemoScenario } from './lib/api'
import { useVoice } from './hooks/useVoice'
import { useWebSocket } from './hooks/useWebSocket'

export default function App() {
  const { user, loading } = useAuth()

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

  return <CoveConsole />
}

function CoveConsole() {
  const [currentTab, setCurrentTab] = useState<'operations' | 'supervisor'>('operations')
  const [selectedJourneyKey, setSelectedJourneyKey] = useState<string>('journey_a')
  const [journeyData, setJourneyData] = useState<CoveJourneyData>(SAMPLE_JOURNEYS.journey_a)
  const [isSafetyDrawerOpen, setIsSafetyDrawerOpen] = useState(false)
  const [isMicMuted, setIsMicMuted] = useState(false)
  const [interimTranscript, setInterimTranscript] = useState('')
  const [isLiveMicActive, setIsLiveMicActive] = useState(false)
  const [currentLanguage, setCurrentLanguage] = useState<'en' | 'hi' | 'auto'>('en')
  const [ttsEnabled, setTtsEnabled] = useState(true)
  const [isSendingTurn, setIsSendingTurn] = useState(false)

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
  const [demoScenarios, setDemoScenarios] = useState<DemoScenario[]>([])
  const [runningScenarioId, setRunningScenarioId] = useState<string | null>(null)

  // Active WebSocket reference for current voice journey
  const voiceWsRef = useRef<WebSocket | null>(null)
  const isSpeakingRef = useRef(false)
  const ttsQueueRef = useRef<{ text: string; lang: string }[]>([])

  // Load demo scenarios from backend
  useEffect(() => {
    api<{ scenarios: DemoScenario[] }>('/api/demo/scenarios')
      .then((data) => {
        if (data?.scenarios?.length) setDemoScenarios(data.scenarios)
      })
      .catch(() => {})
  }, [])

  // Global Supervisor WebSocket for notifications
  const onSupervisorWs = useCallback((data: unknown) => {
    const msg = data as { type?: string; payload?: Record<string, unknown> }
    if (msg.type === 'escalation_alert') {
      setIsSafetyDrawerOpen(true)
    }
  }, [])
  useWebSocket('/ws/supervisor', onSupervisorWs)

  // TTS Speech Player
  const playNextTts = useCallback(() => {
    if (!ttsEnabled || ttsQueueRef.current.length === 0 || isSpeakingRef.current) return
    const next = ttsQueueRef.current.shift()
    if (!next) return

    isSpeakingRef.current = true
    const utt = new SpeechSynthesisUtterance(next.text)
    utt.lang = next.lang === 'hi' ? 'hi-IN' : 'en-IN'
    utt.rate = 1.05
    utt.onend = () => {
      isSpeakingRef.current = false
      if (ttsQueueRef.current.length > 0) {
        playNextTts()
      } else {
        setJourneyData((prev) => ({ ...prev, turnStatus: 'idle' }))
      }
    }
    utt.onerror = () => {
      isSpeakingRef.current = false
      setJourneyData((prev) => ({ ...prev, turnStatus: 'idle' }))
    }
    setJourneyData((prev) => ({ ...prev, turnStatus: 'speaking' }))
    window.speechSynthesis.speak(utt)
  }, [ttsEnabled])

  const enqueueTts = useCallback(
    (chunk: string, lang = 'en') => {
      if (!ttsEnabled || !chunk?.trim()) return
      ttsQueueRef.current.push({ text: chunk, lang })
      playNextTts()
    },
    [ttsEnabled, playNextTts]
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
            if (ttsEnabled && msg.payload?.chunk) {
              enqueueTts(msg.payload.chunk, msg.payload.language)
            }
          } else if (msg.type === 'turn_complete') {
            const res = msg.payload as TurnResponse
            handleProcessBackendTurnResponse(res)
          } else if (msg.type === 'tool_event') {
            const tc = msg.payload
            if (tc?.tool_name === 'send_whatsapp_notification' || tc?.tool === 'send_whatsapp_notification') {
              const msgText = tc.result || tc.payload?.message || 'Hospital notification delivered.'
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
    [ttsEnabled, enqueueTts]
  )

  // Handle incoming backend turn response
  const handleProcessBackendTurnResponse = (res: TurnResponse) => {
    const isEscalation = Boolean(res.escalation)
    const now = new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit', second: '2-digit' })

    setJourneyData((prev) => {
      const updated = syncBackendResponseToCoveData(prev, res)
      const newTurn: TurnDialogue = {
        id: `ai-${Date.now()}`,
        speaker: isEscalation ? 'system' : 'cove',
        speakerName: isEscalation ? 'Sub-1s Safety Gate' : 'Cove Voice',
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
    } else if (ttsEnabled && res.reply) {
      enqueueTts(res.reply, res.language)
    }

    if (isEscalation) {
      setIsSafetyDrawerOpen(true)
    }
  }

  // Create real backend journey
  const startNewBackendJourney = async (forcedLang?: 'en' | 'hi' | 'auto', preserveExistingDialogue = false) => {
    const lang = forcedLang || currentLanguage
    try {
      const res = await api<{ journey_id: string; current_state: string; active_channel: string }>('/api/journeys', {
        method: 'POST',
        body: JSON.stringify({
          channel: 'voice',
          language: lang === 'auto' ? 'en' : lang,
        }),
      })

      const now = new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit', second: '2-digit' })
      const initialDialogue: TurnDialogue[] = [
        {
          id: `sys-${Date.now()}`,
          speaker: 'system',
          speakerName: 'Cove Orchestrator',
          text: `Live session started (${res.journey_id}). Connected to hospital orchestrator.`,
          timestamp: now,
        },
      ]

      setJourneyData((prev) => ({
        ...prev,
        id: res.journey_id,
        journeyTag: 'Live Active Inbound Call',
        title: 'Live Voice Session (Inbound Reception)',
        subtitle: `Real-time patient intake session on session ${res.journey_id}.`,
        activeStageId: 'INTENT_CLASSIFICATION',
        turnStatus: preserveExistingDialogue ? 'thinking' : 'listening',
        dialogue: preserveExistingDialogue ? prev.dialogue : initialDialogue,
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
      return null
    }
  }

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

  // Handle stage selection in stepper
  const handleSelectStage = (stageId: string) => {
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
    window.speechSynthesis.cancel()
    ttsQueueRef.current = []
    isSpeakingRef.current = false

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
  }, [journeyData.id])

  // Web Speech API Voice hook for streaming mic input
  const { startListening, stopListening } = useVoice({
    language: currentLanguage === 'hi' ? 'hi-IN' : 'en-IN',
    onTranscript: (text, final) => {
      if (final) {
        setInterimTranscript('')
        handleSendTextTurn(text, 'voice')
      } else {
        setInterimTranscript(text)
        if (voiceWsRef.current && voiceWsRef.current.readyState === WebSocket.OPEN) {
          voiceWsRef.current.send(JSON.stringify({ type: 'interim', text }))
        }
      }
    },
    onVADSilence: () => {
      if (interimTranscript.trim()) {
        const text = interimTranscript.trim()
        setInterimTranscript('')
        handleSendTextTurn(text, 'voice')
      }
    },
  })

  const toggleLiveMic = () => {
    if (isLiveMicActive) {
      stopListening()
      setIsLiveMicActive(false)
    } else {
      if (!journeyData.id || journeyData.id.startsWith('JRN-2026')) {
        startNewBackendJourney().then(() => {
          startListening()
          setIsLiveMicActive(true)
        })
      } else {
        startListening()
        setIsLiveMicActive(true)
      }
    }
  }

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

    // Always use REST API for text chat turns to guarantee immediate synchronous response
    setIsSendingTurn(true)
    try {
      let activeId = journeyData.id
      if (!activeId || activeId.startsWith('JRN-2026')) {
        const createdId = await startNewBackendJourney(undefined, true)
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
          language: currentLanguage === 'auto' ? 'en' : currentLanguage,
        }),
      })
      handleProcessBackendTurnResponse(res)
    } catch (err) {
      const errMsg = err instanceof Error ? err.message : 'Connection error'
      setJourneyData((prev) => ({
        ...prev,
        turnStatus: 'idle',
        dialogue: [
          ...prev.dialogue,
          {
            id: `err-${Date.now()}`,
            speaker: 'system',
            speakerName: 'Connection Error',
            text: `Unable to reach Cove backend (${errMsg}). Please verify the server is running and try again.`,
            timestamp: now,
            sentiment: 'urgent',
          },
        ],
      }))
    } finally {
      setIsSendingTurn(false)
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

  return (
    <div className="min-h-screen bg-cove-ivory text-cove-noir flex flex-col font-sans selection:bg-cove-sand selection:text-cove-noir">
      {/* 1. Cove Brand Top Header */}
      <CoveHeader
        currentTab={currentTab}
        onTabChange={setCurrentTab}
        selectedJourneyKey={selectedJourneyKey}
        onJourneyChange={handleSelectJourney}
        isLiveMicActive={isLiveMicActive}
        onToggleLiveMic={toggleLiveMic}
        hasCriticalAlert={journeyData.escalation.isActive}
      />

      {/* 2. Active Voice Call Monitor Bar */}
      <ActiveCallBar
        journey={journeyData}
        onBargeIn={handleBargeIn}
        isMicMuted={isMicMuted}
        onToggleMute={() => setIsMicMuted(!isMicMuted)}
        isAiMuted={!ttsEnabled}
        onToggleAiMute={handleToggleAiMute}
        onEndCall={() => {
          startNewBackendJourney()
        }}
        onSelectLanguage={(l) => {
          setCurrentLanguage(l)
          if (l === 'hi') handleSelectJourney('journey_b')
          else handleSelectJourney('journey_a')
        }}
        currentLanguage={currentLanguage}
      />

      {/* 3. Persistent 8-Stage Patient-Journey State Machine Stepper */}
      <JourneyStepper
        activeStageId={journeyData.activeStageId}
        onSelectStage={handleSelectStage}
      />

      {/* 4. Main Views Canvas */}
      <main className="flex-1 max-w-7xl w-full mx-auto px-4 sm:px-6 py-6">
        {currentTab === 'operations' ? (
          <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
            {/* Left Column: Live Conversation & Voice Stream (6 cols) */}
            <div className="lg:col-span-6">
              <ConversationPanel
                dialogue={journeyData.dialogue}
                onSendTextTurn={(text) => handleSendTextTurn(text, 'voice')}
                interimTranscript={interimTranscript}
                isListening={journeyData.turnStatus === 'listening'}
                onToggleWhatsApp={() => setIsWhatsAppOpen(!isWhatsAppOpen)}
                isWhatsAppOpen={isWhatsAppOpen}
                demoScenarios={demoScenarios}
                onRunScenario={handleRunDemoScenario}
                runningScenarioId={runningScenarioId}
                onResetJourney={() => startNewBackendJourney()}
                ttsEnabled={ttsEnabled}
                onToggleTts={handleToggleAiMute}
                isSending={isSendingTurn}
              />
            </div>

            {/* Right Column: Extracted Context & Hospital Tool Actions (6 cols) */}
            <div className="lg:col-span-6">
              <ExtractedContextPanel journey={journeyData} />
            </div>
          </div>
        ) : (
          /* View 2: Supervisor & Analytics Overview */
          <SupervisorAnalyticsView
            onSelectJourney={(key, liveId) => {
              handleSelectJourney(key, liveId)
              setCurrentTab('operations')
            }}
          />
        )}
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

      {/* 7. Brand Footer Ethos Bar */}
      <footer className="w-full bg-cove-noir text-cove-ivory border-t border-cove-plum/40 py-3 px-6 mt-auto">
        <div className="max-w-7xl mx-auto flex flex-col sm:flex-row items-center justify-between text-xs gap-2">
          <div className="flex items-center gap-2">
            <span className="font-serif font-semibold text-sm">Cove</span>
            <span className="text-cove-mauve font-mono text-[10px]">
              The Autonomous Hospital Receptionist
            </span>
          </div>

          <div className="flex items-center gap-4 text-[9px] font-mono tracking-ethos text-cove-sand uppercase">
            <span>Trust</span>
            <span>&bull;</span>
            <span>Care</span>
            <span>&bull;</span>
            <span>Guidance</span>
            <span>&bull;</span>
            <span>Together</span>
          </div>

          <div className="text-[11px] font-mono text-cove-mauve">
            Deterministic Safety Gate Active &bull; Zero Diagnosis Policy
          </div>
        </div>
      </footer>
    </div>
  )
}
