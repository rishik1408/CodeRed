import React, { useState, useCallback, useEffect, useRef } from 'react'
import CoveHeader from './components/CoveHeader'
import ActiveCallBar from './components/ActiveCallBar'
import JourneyStepper from './components/JourneyStepper'
import ConversationPanel from './components/ConversationPanel'
import ExtractedContextPanel from './components/ExtractedContextPanel'
import ClinicalSafetyDrawer from './components/ClinicalSafetyDrawer'
import SupervisorAnalyticsView from './components/SupervisorAnalyticsView'
import {
  SAMPLE_JOURNEYS,
  COVE_STAGES,
  type CoveJourneyData,
  type TurnDialogue,
} from './data/coveJourneys'
import { api, wsUrl, type TurnResponse } from './lib/api'
import { useVoice } from './hooks/useVoice'

export default function App() {
  const [currentTab, setCurrentTab] = useState<'operations' | 'supervisor'>('operations')
  const [selectedJourneyKey, setSelectedJourneyKey] = useState<string>('journey_a')
  const [journeyData, setJourneyData] = useState<CoveJourneyData>(SAMPLE_JOURNEYS.journey_a)
  const [isSafetyDrawerOpen, setIsSafetyDrawerOpen] = useState(false)
  const [isMicMuted, setIsMicMuted] = useState(false)
  const [interimTranscript, setInterimTranscript] = useState('')
  const [isLiveMicActive, setIsLiveMicActive] = useState(false)
  const [currentLanguage, setCurrentLanguage] = useState<'en' | 'hi' | 'auto'>('en')

  const liveWsRef = useRef<WebSocket | null>(null)

  // Switch sample journey
  const handleSelectJourney = (key: string) => {
    setSelectedJourneyKey(key)
    const target = SAMPLE_JOURNEYS[key]
    if (target) {
      setJourneyData(target)
      setCurrentLanguage(key === 'journey_b' ? 'hi' : 'en')
      // Auto open safety drawer if switching to Journey C (Cardiac Emergency)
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

    if (liveWsRef.current && liveWsRef.current.readyState === WebSocket.OPEN) {
      liveWsRef.current.send(JSON.stringify({ type: 'barge_in' }))
    }
  }, [])

  // Web Speech API Voice hook for optional live mic
  const { startListening, stopListening } = useVoice({
    language: currentLanguage === 'hi' ? 'hi-IN' : 'en-IN',
    onTranscript: (text, final) => {
      if (final) {
        setInterimTranscript('')
        handleSendTextTurn(text)
      } else {
        setInterimTranscript(text)
        if (liveWsRef.current && liveWsRef.current.readyState === WebSocket.OPEN) {
          liveWsRef.current.send(JSON.stringify({ type: 'interim', text }))
        }
      }
    },
    onVADSilence: () => {
      if (interimTranscript.trim()) {
        const text = interimTranscript.trim()
        setInterimTranscript('')
        handleSendTextTurn(text)
      }
    },
  })

  const toggleLiveMic = () => {
    if (isLiveMicActive) {
      stopListening()
      setIsLiveMicActive(false)
    } else {
      startListening()
      setIsLiveMicActive(true)
    }
  }

  // Send turn (either from voice or fallback text input)
  const handleSendTextTurn = async (text: string) => {
    if (!text.trim()) return

    const now = new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit', second: '2-digit' })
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

    // Check for urgent symptoms locally to trigger Sub-1s safety gate immediately
    const lower = text.toLowerCase()
    if (
      lower.includes('chest') ||
      lower.includes('pain') ||
      lower.includes('sweat') ||
      lower.includes('breathing') ||
      lower.includes('bleeding')
    ) {
      setTimeout(() => {
        setJourneyData((prev) => ({
          ...prev,
          activeStageId: 'HUMAN_TRIAGE_ESCALATION',
          turnStatus: 'escalated',
          dialogue: [
            ...prev.dialogue,
            {
              id: `sys-${Date.now()}`,
              speaker: 'system',
              speakerName: 'Sub-1s Safety Gate',
              text: '⚠️ EMERGENCY RED-FLAG TRIGGERED: Clinical risk detected. Automation frozen.',
              timestamp: new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit', second: '2-digit' }),
            },
            {
              id: `ai-${Date.now()}`,
              speaker: 'cove',
              speakerName: 'Cove Voice',
              text: `${prev.callerName}, please remain calm and seated. I am executing an immediate priority transfer to our Emergency Triage Nurse, Kavya. Stay on the line.`,
              timestamp: new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit', second: '2-digit' }),
            },
          ],
          escalation: {
            isActive: true,
            urgency: 'CRITICAL',
            triggerPhrase: text,
            triggerCategory: 'Red-Flag Cardiac Distress',
            detectionLatencyMs: 38,
            suggestedAction: 'Immediate ER warm transfer; reserve priority voice bridge.',
            assignedTo: 'Triage Nurse Kavya',
            triageNotes: 'Sub-1s safety gate triggered by patient turn.',
          },
        }))
        setIsSafetyDrawerOpen(true)
      }, 350)
      return
    }

    // Try backend turn API if backend is running
    try {
      const res = await api<TurnResponse>(`/api/journeys/${journeyData.id}/turn`, {
        method: 'POST',
        body: JSON.stringify({
          text,
          channel: 'voice',
          language: currentLanguage === 'hi' ? 'hi' : 'en',
        }),
      })

      setJourneyData((prev) => ({
        ...prev,
        turnStatus: 'speaking',
        measuredLatencyMs: res.latency?.orchestration_ms ?? 280,
        dialogue: [
          ...prev.dialogue,
          {
            id: `ai-${Date.now()}`,
            speaker: 'cove',
            speakerName: 'Cove Voice',
            text: res.reply,
            timestamp: new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit', second: '2-digit' }),
            toolCall: res.tool_calls?.[0]?.tool_name || res.tool_calls?.[0]?.tool,
          },
        ],
      }))

      // Speak TTS
      const utt = new SpeechSynthesisUtterance(res.reply)
      utt.lang = currentLanguage === 'hi' ? 'hi-IN' : 'en-IN'
      utt.onend = () => setJourneyData((p) => ({ ...p, turnStatus: 'idle' }))
      window.speechSynthesis.speak(utt)
    } catch {
      // Offline fallback simulation
      setTimeout(() => {
        setJourneyData((prev) => ({
          ...prev,
          turnStatus: 'speaking',
          measuredLatencyMs: 310,
          dialogue: [
            ...prev.dialogue,
            {
              id: `ai-${Date.now()}`,
              speaker: 'cove',
              speakerName: 'Cove Voice',
              text: `I have noted that for you, ${prev.callerName}. Your schedule and hospital intake record have been updated successfully.`,
              timestamp: new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit', second: '2-digit' }),
              toolCall: 'book_appointment_slot',
            },
          ],
        }))
      }, 500)
    }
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
        onEndCall={() => {
          handleSelectJourney('journey_a')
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
                onSendTextTurn={handleSendTextTurn}
                interimTranscript={interimTranscript}
                isListening={journeyData.turnStatus === 'listening'}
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
            onSelectJourney={(key) => {
              handleSelectJourney(key)
              setCurrentTab('operations')
            }}
          />
        )}
      </main>

      {/* 5. Clinical Safety & Human Handoff Alert Drawer */}
      <ClinicalSafetyDrawer
        isOpen={isSafetyDrawerOpen}
        onClose={() => setIsSafetyDrawerOpen(false)}
        escalation={journeyData.escalation}
        patient={journeyData.patient}
        callerPhoneMasked={journeyData.callerNumberMasked}
        onCompleteTransfer={handleCompleteTransfer}
      />

      {/* 6. Brand Footer Ethos Bar */}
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
