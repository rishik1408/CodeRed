import React, { useState, useRef, useEffect } from 'react'
import {
  Sparkles,
  Bot,
  User,
  ShieldAlert,
  UserCheck,
  MessageSquare,
  CornerDownLeft,
  MessageCircle,
  Play,
  RotateCcw,
  Volume2,
  VolumeX,
  ChevronDown,
  ChevronUp,
  Mic,
  MicOff,
  AlertCircle,
  X,
} from 'lucide-react'
import type { TurnDialogue } from '../data/coveJourneys'
import type { DemoScenario } from '../lib/api'
import type { SttMode } from '../hooks/useVoice'
import SignalOrb, { type SignalOrbState } from './SignalOrb'

interface ConversationPanelProps {
  dialogue: TurnDialogue[]
  onSendTextTurn: (text: string) => void
  interimTranscript?: string
  isListening?: boolean
  isLiveMicActive?: boolean
  onToggleLiveMic?: () => void
  onCommitRecordedTurn?: () => void
  sttMode?: SttMode
  isTranscribing?: boolean
  micError?: string | null
  onClearMicError?: () => void
  elevenLabsConfigured?: boolean
  onToggleWhatsApp?: () => void
  isWhatsAppOpen?: boolean
  demoScenarios?: DemoScenario[]
  onRunScenario?: (scenario: DemoScenario) => void
  runningScenarioId?: string | null
  onResetJourney?: () => void
  ttsEnabled?: boolean
  onToggleTts?: () => void
  isSending?: boolean
  turnStatus?: string
  micEnergy?: number
  assistantName?: string
}

export default function ConversationPanel({
  dialogue,
  onSendTextTurn,
  interimTranscript,
  isListening,
  isLiveMicActive = false,
  onToggleLiveMic,
  onCommitRecordedTurn,
  sttMode = 'browser_asr',
  isTranscribing = false,
  micError,
  onClearMicError,
  onToggleWhatsApp,
  isWhatsAppOpen,
  demoScenarios = [],
  onRunScenario,
  runningScenarioId,
  onResetJourney,
  ttsEnabled = true,
  onToggleTts,
  isSending = false,
  turnStatus = 'idle',
  micEnergy = 0,
  assistantName = 'Asha',
}: ConversationPanelProps) {
  const [inputText, setInputText] = useState('')
  const [showDemos, setShowDemos] = useState(false)
  const chatScrollRef = useRef<HTMLDivElement>(null)

  useEffect(() => {
    if (chatScrollRef.current) {
      chatScrollRef.current.scrollTop = chatScrollRef.current.scrollHeight
    }
  }, [dialogue, interimTranscript])

  const handleSend = () => {
    if (!inputText.trim()) return
    onSendTextTurn(inputText.trim())
    setInputText('')
  }

  const quickPrompts = [
    { label: 'Ortho Slot', text: 'I need to book an Orthopedic appointment for knee pain.' },
    { label: 'Reschedule (Hinglish)', text: 'Namaste, mujhe apni Cardiology appointment Friday ko shift karni hai.' },
    { label: 'Cardiac Red-Flag', text: 'I have severe chest pressure spreading to my left arm and cold sweats.' },
    { label: 'Fasting Prep', text: 'Mera lipid profile test hai, fasting ke liye khali pet kya allowed hai?' },
  ]

  return (
    <div className="cove-card p-5 flex flex-col justify-between h-[560px] lg:h-full lg:min-h-0">
      <div className="flex flex-col min-h-0 flex-1">
        {/* Clean Panel Header */}
        <div className="flex items-center justify-between pb-3.5 border-b border-cove-mauve/15">
          <div className="flex items-center gap-2.5">
            <SignalOrb
              size={34}
              state={
                (isTranscribing || isSending || turnStatus === 'thinking'
                  ? 'thinking'
                  : turnStatus === 'speaking'
                  ? 'speaking'
                  : isLiveMicActive || isListening || turnStatus === 'listening'
                  ? 'listening'
                  : 'idle') as SignalOrbState
              }
              color="#4C324B"
              highlight="#E6C8B2"
              level={isLiveMicActive ? Math.min(1, micEnergy * 4) : undefined}
              onClick={onToggleLiveMic}
              ariaLabel={isLiveMicActive ? 'Turn Microphone Off' : `Tap to Speak with ${assistantName}`}
              className="ring-1 ring-cove-mauve/25 shadow-sm shrink-0"
            />
            <div className="flex items-center gap-2">
              <MessageSquare size={16} className="text-cove-plum" />
              <h2 className="font-display font-semibold text-base text-cove-noir">Live Conversation</h2>
            </div>
          </div>

          <div className="flex items-center gap-2">
            {demoScenarios.length > 0 && (
              <button
                onClick={() => setShowDemos(!showDemos)}
                className={`text-xs px-2.5 py-1 rounded-full border inline-flex items-center gap-1 transition-all ${
                  showDemos
                    ? 'bg-cove-plum text-cove-ivory border-cove-plum'
                    : 'bg-cove-ivory/80 text-cove-plum border-cove-mauve/25 hover:bg-cove-sand/30'
                }`}
                title="Run Flagship Demo Scenarios"
              >
                <Sparkles size={12} />
                <span>Demos</span>
                {showDemos ? <ChevronUp size={12} /> : <ChevronDown size={12} />}
              </button>
            )}

            {onToggleTts && (
              <button
                onClick={onToggleTts}
                className="p-1.5 rounded-full bg-cove-ivory/80 border border-cove-mauve/20 text-cove-plum hover:bg-cove-sand/30 transition-colors"
                title={ttsEnabled ? 'Mute Voice Audio' : 'Unmute Voice Audio'}
              >
                {ttsEnabled ? <Volume2 size={13} /> : <VolumeX size={13} className="text-cove-mauve" />}
              </button>
            )}

            {onToggleWhatsApp && (
              <button
                onClick={onToggleWhatsApp}
                className={`text-xs px-2.5 py-1 rounded-full border flex items-center gap-1.5 transition-all ${
                  isWhatsAppOpen
                    ? 'bg-[#00a884] text-white border-[#00a884] shadow-sm'
                    : 'bg-[#00a884]/10 text-[#00a884] border-[#00a884]/25 hover:bg-[#00a884]/20'
                }`}
                title="Open Synced WhatsApp Companion"
              >
                <MessageCircle size={12} />
                <span className="font-medium">WhatsApp</span>
              </button>
            )}

            {onResetJourney && (
              <button
                onClick={onResetJourney}
                className="p-1.5 rounded-full bg-cove-ivory/80 border border-cove-mauve/20 text-cove-noir/70 hover:text-cove-noir hover:bg-cove-sand/30 transition-colors"
                title="Reset Conversation"
              >
                <RotateCcw size={13} />
              </button>
            )}
          </div>
        </div>

        {/* Mic Error / Transcribing Status */}
        {micError && (
          <div className="mt-2.5 px-3 py-2 rounded-xl bg-cove-alert/10 border border-cove-alert/25 text-cove-alert text-xs flex items-start justify-between gap-2">
            <div className="flex items-start gap-2">
              <AlertCircle size={14} className="flex-shrink-0 mt-0.5" />
              <span>{micError}</span>
            </div>
            {onClearMicError && (
              <button onClick={onClearMicError} className="text-cove-alert/70 hover:text-cove-alert" title="Dismiss">
                <X size={13} />
              </button>
            )}
          </div>
        )}

        {isTranscribing && (
          <div className="mt-2 px-3 py-1.5 rounded-xl bg-cove-plum/10 border border-cove-plum/20 text-cove-plum text-xs">
            Transcribing speech…
          </div>
        )}

        {/* Collapsible Demo Scenarios Grid */}
        {showDemos && demoScenarios.length > 0 && (
          <div className="mt-2.5 p-2.5 rounded-xl bg-cove-ivory/80 border border-cove-mauve/20 grid grid-cols-1 sm:grid-cols-2 gap-2">
            {demoScenarios.map((sc) => (
              <button
                key={sc.id}
                disabled={Boolean(runningScenarioId)}
                onClick={() => {
                  setShowDemos(false)
                  onRunScenario && onRunScenario(sc)
                }}
                className={`p-2.5 rounded-xl border text-left text-xs transition-all flex items-start justify-between gap-2 bg-white/90 ${
                  runningScenarioId === sc.id
                    ? 'border-cove-plum bg-cove-sand/25 shadow-sm'
                    : 'border-cove-mauve/20 hover:border-cove-plum'
                }`}
              >
                <div>
                  <p className="font-display font-semibold text-cove-noir text-[11px] line-clamp-1">
                    {sc.title}
                  </p>
                  <p className="text-[10px] text-cove-mauve line-clamp-1 mt-0.5">
                    {sc.subtitle}
                  </p>
                </div>
                <Play
                  size={12}
                  className={`flex-shrink-0 mt-0.5 ${
                    runningScenarioId === sc.id ? 'text-cove-plum animate-spin' : 'text-cove-mauve'
                  }`}
                />
              </button>
            ))}
          </div>
        )}

        {/* Dialogue Stream Container */}
        <div
          ref={chatScrollRef}
          className="mt-3 space-y-3 overflow-y-auto pr-1.5 flex-1 min-h-0"
        >
          {dialogue.map((turn) => {
            const isCaller = turn.speaker === 'caller'
            const isSafetySystem = turn.speaker === 'system'
            const isStaff = turn.speaker === 'staff'

            return (
              <div
                key={turn.id}
                className={`flex gap-2.5 text-xs leading-relaxed ${
                  isCaller ? 'flex-row-reverse' : 'flex-row'
                }`}
              >
                <div
                  className={`w-8 h-8 rounded-full flex items-center justify-center flex-shrink-0 mt-0.5 ${
                    isCaller
                      ? 'bg-cove-plum text-cove-ivory'
                      : isSafetySystem
                      ? 'bg-cove-alert text-white shadow-alert-glow'
                      : isStaff
                      ? 'bg-cove-success text-white'
                      : 'bg-cove-sand/70 text-cove-noir'
                  }`}
                >
                  {isCaller ? (
                    <User size={15} />
                  ) : isSafetySystem ? (
                    <ShieldAlert size={15} />
                  ) : isStaff ? (
                    <UserCheck size={15} />
                  ) : (
                    <Bot size={15} />
                  )}
                </div>

                <div
                  className={`max-w-[82%] rounded-2xl px-4 py-3 transition-all ${
                    isCaller
                      ? 'bg-cove-plum text-cove-ivory rounded-tr-sm shadow-sm'
                      : isSafetySystem
                      ? 'bg-cove-alert/10 text-cove-noir border border-cove-alert/40 rounded-tl-sm'
                      : isStaff
                      ? 'bg-cove-success/10 text-cove-noir border border-cove-success/35 rounded-tl-sm'
                      : 'bg-cove-ivory/90 text-cove-noir border border-cove-mauve/20 rounded-tl-sm'
                  }`}
                >
                  <div className="flex items-center justify-between gap-3 mb-1">
                    <span
                      className={`font-medium text-xs ${
                        isCaller
                          ? 'text-cove-sand'
                          : isSafetySystem
                          ? 'text-cove-alert font-semibold'
                          : isStaff
                          ? 'text-cove-success font-semibold'
                          : 'text-cove-plum'
                      }`}
                    >
                      {turn.speakerName}
                    </span>
                    <span className={`font-mono text-[11px] ${isCaller ? 'text-cove-sand/70' : 'text-cove-mauve'}`}>
                      {turn.timestamp}
                    </span>
                  </div>

                  <p className="text-sm leading-relaxed">{turn.text}</p>

                  {turn.toolCall && (
                    <div className="mt-2 inline-flex items-center gap-1.5 px-2 py-0.5 rounded-full bg-white/80 border border-cove-mauve/20 text-[10px] font-mono text-cove-plum">
                      <Sparkles size={10} className="text-cove-plum" />
                      <span>{turn.toolCall}</span>
                    </div>
                  )}
                </div>
              </div>
            )
          })}

          {interimTranscript && (
            <div className="flex gap-2.5 text-xs flex-row-reverse animate-pulse">
              <div className="w-7 h-7 rounded-full bg-cove-plum/40 text-cove-ivory flex items-center justify-center flex-shrink-0">
                <User size={13} />
              </div>
              <div className="max-w-[82%] bg-cove-plum/10 text-cove-noir border border-cove-plum/25 rounded-2xl px-3.5 py-2.5 rounded-tr-sm italic text-xs">
                &ldquo;{interimTranscript}&hellip;&rdquo;
              </div>
            </div>
          )}

          {/* Cove Thinking Indicator */}
          {isSending && (
            <div className="flex gap-3 text-xs">
              <div className="w-7 h-7 rounded-xl bg-cove-noir text-cove-sand flex items-center justify-center flex-shrink-0">
                <Bot size={13} />
              </div>
              <div className="bg-cove-ivory/90 text-cove-plum border border-cove-mauve/25 rounded-2xl px-3.5 py-2.5 rounded-tl-sm flex items-center gap-2 font-mono text-[11px]">
                <span className="w-2 h-2 rounded-full bg-cove-plum animate-ping" />
                <span>Cove is processing your request…</span>
              </div>
            </div>
          )}
        </div>
      </div>

      {/* Bottom Input & Clean Prompt Suggestions */}
      <div className="pt-3.5 mt-2 border-t border-cove-mauve/15 space-y-2.5">
        <div className="flex items-center gap-2 overflow-x-auto pb-0.5">
          {quickPrompts.map((p, i) => (
            <button
              key={i}
              onClick={() => onSendTextTurn(p.text)}
              className="text-xs px-3 py-1.5 rounded-full bg-cove-ivory/90 border border-cove-mauve/25 text-cove-plum hover:bg-cove-sand/40 hover:text-cove-noir transition-all flex-shrink-0 whitespace-nowrap"
            >
              {p.label}
            </button>
          ))}
        </div>

        <div className="flex items-center gap-2.5 bg-white border border-cove-mauve/30 rounded-full px-3 py-2 focus-within:border-cove-plum focus-within:ring-2 focus-within:ring-cove-plum/15 transition-all shadow-sm">
          {onToggleLiveMic && (
            <button
              type="button"
              onClick={onToggleLiveMic}
              className={`px-3.5 py-1.5 rounded-full text-[13px] font-medium flex items-center gap-1.5 transition-all flex-shrink-0 ${
                isLiveMicActive
                  ? 'bg-cove-alert text-white shadow-sm hover:opacity-90'
                  : 'bg-cove-plum text-cove-ivory hover:bg-cove-noir'
              }`}
              title={isLiveMicActive ? 'Turn microphone off' : 'Start Speaking'}
            >
              {isLiveMicActive ? <MicOff size={14} /> : <Mic size={14} />}
              <span>{isLiveMicActive ? 'Mic Off' : 'Speak'}</span>
            </button>
          )}

          {isLiveMicActive && sttMode === 'elevenlabs_recorder' && onCommitRecordedTurn && (
            <button
              type="button"
              onClick={onCommitRecordedTurn}
              className="px-3 py-1.5 rounded-full bg-cove-success text-white text-xs font-medium flex-shrink-0 hover:opacity-90"
            >
              Send Audio
            </button>
          )}

          <input
            type="text"
            value={inputText}
            onChange={(e) => setInputText(e.target.value)}
            onKeyDown={(e) => e.key === 'Enter' && handleSend()}
            placeholder={isListening ? 'Listening… or type your message here' : `Type or speak to ${assistantName}…`}
            className="flex-1 bg-transparent text-sm text-cove-noir placeholder-cove-mauve/65 focus:outline-none min-w-0 px-1"
          />

          <button
            type="button"
            onClick={handleSend}
            className="h-9 px-4 rounded-full bg-cove-noir hover:bg-cove-plum text-cove-ivory flex items-center gap-1.5 text-[13px] font-medium transition-all flex-shrink-0"
          >
            <span>Send</span>
            <CornerDownLeft size={14} />
          </button>
        </div>
      </div>
    </div>
  )
}
