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
  elevenLabsConfigured = false,
  onToggleWhatsApp,
  isWhatsAppOpen,
  demoScenarios = [],
  onRunScenario,
  runningScenarioId,
  onResetJourney,
  ttsEnabled = true,
  onToggleTts,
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
    { label: 'Book Ortho Slot', text: 'I need to book an Orthopedic appointment for knee pain.' },
    { label: 'Reschedule (Hinglish)', text: 'Namaste, mujhe apni Cardiology appointment Friday ko shift karni hai.' },
    { label: 'Red-Flag Cardiac Symptom', text: 'I have severe chest pressure spreading to my left arm and cold sweats.' },
    { label: 'Fasting Query', text: 'Mera lipid profile test hai, fasting ke liye khali pet kya allowed hai?' },
  ]

  return (
    <div className="cove-card p-5 flex flex-col justify-between h-[660px]">
      <div>
        {/* Panel Header */}
        <div className="flex items-center justify-between pb-3 border-b border-cove-mauve/20">
          <div className="flex items-center gap-2">
            <MessageSquare size={16} className="text-cove-plum" />
            <span className="cove-kicker">Live Voice Conversation Stream</span>
          </div>

          <div className="flex items-center gap-2">
            {/* TTS Mute Toggle */}
            {onToggleTts && (
              <button
                onClick={onToggleTts}
                className="btn-cove-ghost !p-1.5 !rounded-lg"
                title={ttsEnabled ? 'Mute Speech Synthesis Audio' : 'Unmute Speech Synthesis Audio'}
              >
                {ttsEnabled ? <Volume2 size={13} className="text-cove-plum" /> : <VolumeX size={13} className="text-cove-mauve" />}
              </button>
            )}

            {/* WhatsApp Companion Toggle Pill */}
            {onToggleWhatsApp && (
              <button
                onClick={onToggleWhatsApp}
                className={`text-xs px-2.5 py-1 rounded-lg border flex items-center gap-1.5 transition-all ${
                  isWhatsAppOpen
                    ? 'bg-[#00a884] text-white border-[#00a884] shadow-sm'
                    : 'bg-[#00a884]/10 text-[#00a884] border-[#00a884]/30 hover:bg-[#00a884]/20'
                }`}
                title="Toggle Synced WhatsApp Companion Panel"
              >
                <MessageCircle size={13} />
                <span className="font-sans font-medium">WhatsApp</span>
              </button>
            )}

            {/* Reset / New Inbound Call */}
            {onResetJourney && (
              <button
                onClick={onResetJourney}
                className="btn-cove-ghost !p-1.5 !rounded-lg"
                title="Start New Call Session"
              >
                <RotateCcw size={13} />
              </button>
            )}

            <span className="text-[10px] font-mono text-cove-mauve bg-cove-ivory px-2 py-0.5 rounded-md border border-cove-mauve/20">
              {elevenLabsConfigured ? 'ELEVENLABS' : 'BROWSER TTS'}
            </span>
            <span className="text-[10px] font-mono text-cove-mauve bg-cove-ivory px-2 py-0.5 rounded-md border border-cove-mauve/20">
              {dialogue.length} TURNS
            </span>
          </div>
        </div>

        {/* Mic Error / Status Banner */}
        {micError && (
          <div className="mt-2.5 px-3 py-2 rounded-xl bg-cove-alert/10 border border-cove-alert/30 text-cove-alert text-xs flex items-start justify-between gap-2">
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
          <div className="mt-2 px-3 py-1.5 rounded-xl bg-cove-plum/10 border border-cove-plum/20 text-cove-plum text-[11px] font-mono">
            Transcribing your speech with ElevenLabs Scribe...
          </div>
        )}

        {/* 1-Click Flagship Scenarios Accordion Bar */}
        {demoScenarios.length > 0 && (
          <div className="mt-2.5 bg-cove-ivory/80 border border-cove-mauve/20 rounded-xl overflow-hidden">
            <button
              onClick={() => setShowDemos(!showDemos)}
              className="w-full px-3 py-2 flex items-center justify-between text-xs text-cove-plum hover:bg-cove-sand/20 transition-colors"
            >
              <div className="flex items-center gap-1.5 font-medium">
                <Sparkles size={12} className="text-cove-sand" />
                <span>1-Click Flagship Journey Scenarios ({demoScenarios.length})</span>
              </div>
              {showDemos ? <ChevronUp size={13} /> : <ChevronDown size={13} />}
            </button>

            {showDemos && (
              <div className="p-2.5 border-t border-cove-mauve/20 grid grid-cols-1 sm:grid-cols-2 gap-2 bg-white">
                {demoScenarios.map((sc) => (
                  <button
                    key={sc.id}
                    disabled={Boolean(runningScenarioId)}
                    onClick={() => onRunScenario && onRunScenario(sc)}
                    className={`p-2 rounded-lg border text-left text-xs transition-all flex items-start justify-between gap-2 ${
                      runningScenarioId === sc.id
                        ? 'border-cove-plum bg-cove-sand/30 shadow-sm'
                        : 'border-cove-mauve/20 hover:border-cove-plum hover:bg-cove-ivory'
                    }`}
                  >
                    <div>
                      <p className="font-serif font-semibold text-cove-noir text-[11px] line-clamp-1">
                        {sc.title}
                      </p>
                      <p className="text-[10px] text-cove-mauve line-clamp-1 mt-0.5 font-sans">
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
          </div>
        )}

        {/* Dialogue Stream Container */}
        <div
          ref={chatScrollRef}
          className={`mt-3 space-y-3.5 overflow-y-auto pr-2 ${
            showDemos ? 'max-h-[340px]' : 'max-h-[440px]'
          }`}
        >
          {dialogue.map((turn) => {
            const isCaller = turn.speaker === 'caller'
            const isCove = turn.speaker === 'cove'
            const isSafetySystem = turn.speaker === 'system'
            const isStaff = turn.speaker === 'staff'

            return (
              <div
                key={turn.id}
                className={`flex gap-3 text-xs leading-relaxed ${
                  isCaller ? 'flex-row-reverse' : 'flex-row'
                }`}
              >
                {/* Speaker Avatar Icon */}
                <div
                  className={`w-7 h-7 rounded-xl flex items-center justify-center flex-shrink-0 text-[11px] font-mono ${
                    isCaller
                      ? 'bg-cove-plum text-cove-ivory'
                      : isSafetySystem
                      ? 'bg-cove-alert text-white shadow-alert-glow'
                      : isStaff
                      ? 'bg-cove-success text-white'
                      : 'bg-cove-sand text-cove-noir font-bold'
                  }`}
                >
                  {isCaller ? (
                    <User size={13} />
                  ) : isSafetySystem ? (
                    <ShieldAlert size={14} />
                  ) : isStaff ? (
                    <UserCheck size={14} />
                  ) : (
                    <Bot size={13} />
                  )}
                </div>

                {/* Speech Bubble */}
                <div
                  className={`max-w-[82%] rounded-2xl p-3.5 border transition-all ${
                    isCaller
                      ? 'bg-cove-plum text-cove-ivory border-cove-plum/50 rounded-tr-sm'
                      : isSafetySystem
                      ? 'bg-cove-alert/10 text-cove-noir border-cove-alert shadow-alert-glow rounded-tl-sm'
                      : isStaff
                      ? 'bg-cove-success/10 text-cove-noir border-cove-success rounded-tl-sm'
                      : 'bg-cove-ivory/80 text-cove-noir border-cove-mauve/25 rounded-tl-sm'
                  }`}
                >
                  <div className="flex items-center justify-between gap-3 mb-1">
                    <span
                      className={`font-serif font-semibold text-[11px] ${
                        isCaller
                          ? 'text-cove-sand'
                          : isSafetySystem
                          ? 'text-cove-alert font-bold'
                          : isStaff
                          ? 'text-cove-success font-bold'
                          : 'text-cove-plum'
                      }`}
                    >
                      {turn.speakerName}
                    </span>
                    <span className="font-mono text-[9px] text-cove-mauve">
                      {turn.timestamp}
                    </span>
                  </div>

                  <p className="text-xs">{turn.text}</p>

                  {turn.toolCall && (
                    <div className="mt-2 pt-1.5 border-t border-cove-mauve/20 flex items-center gap-1.5 text-[10px] font-mono text-cove-plum">
                      <Sparkles size={11} className="text-cove-sand" />
                      <span>Triggered Tool: {turn.toolCall}</span>
                    </div>
                  )}
                </div>
              </div>
            )
          })}

          {/* Live Interim Speech Bubble */}
          {interimTranscript && (
            <div className="flex gap-3 text-xs flex-row-reverse animate-pulse">
              <div className="w-7 h-7 rounded-xl bg-cove-plum/40 text-cove-ivory flex items-center justify-center flex-shrink-0">
                <User size={13} />
              </div>
              <div className="max-w-[82%] bg-cove-plum/10 text-cove-noir border border-cove-plum/30 rounded-2xl p-3 rounded-tr-sm italic font-mono text-xs">
                &ldquo;{interimTranscript}&hellip;&rdquo;
              </div>
            </div>
          )}
        </div>
      </div>

      {/* Input & Quick Scenarios Bottom Bar */}
      <div className="pt-3 border-t border-cove-mauve/20 space-y-2">
        {/* Quick prompt injection chips */}
        <div className="flex items-center gap-1.5 overflow-x-auto pb-1">
          <span className="text-[10px] font-mono text-cove-mauve uppercase flex-shrink-0">
            Simulate:
          </span>
          {quickPrompts.map((p, i) => (
            <button
              key={i}
              onClick={() => onSendTextTurn(p.text)}
              className="text-[11px] font-sans px-2.5 py-1 rounded-lg bg-cove-ivory border border-cove-mauve/30 text-cove-plum hover:bg-cove-sand/40 hover:text-cove-noir transition-all flex-shrink-0 whitespace-nowrap"
            >
              {p.label}
            </button>
          ))}
        </div>

        {/* Text Input Fallback & Live Mic Bar (Figma Input Text 8px pattern) */}
        <div className="flex items-center gap-2 bg-white border border-cove-mauve/40 rounded-[8px] px-2.5 py-1.5 focus-within:border-cove-plum focus-within:ring-2 focus-within:ring-cove-plum/15 transition-all">
          {onToggleLiveMic && (
            <button
              type="button"
              onClick={onToggleLiveMic}
              className={`px-2.5 py-1.5 rounded-[6px] text-xs font-medium flex items-center gap-1.5 transition-all flex-shrink-0 ${
                isLiveMicActive
                  ? 'bg-cove-alert text-white shadow-sm animate-pulse'
                  : 'bg-cove-plum text-cove-ivory hover:bg-cove-noir'
              }`}
              title={isLiveMicActive ? 'Stop Microphone' : 'Start Speaking to Asha'}
            >
              {isLiveMicActive ? <Mic size={13} /> : <MicOff size={13} />}
              <span>{isLiveMicActive ? (sttMode === 'elevenlabs_recorder' ? 'Listening (EL)' : 'Listening') : 'Speak'}</span>
            </button>
          )}
          {isLiveMicActive && sttMode === 'elevenlabs_recorder' && onCommitRecordedTurn && (
            <button
              type="button"
              onClick={onCommitRecordedTurn}
              className="px-2 py-1 rounded-[6px] bg-cove-success text-white text-[11px] font-medium flex-shrink-0 hover:opacity-90"
              title="Send recorded speech now"
            >
              Send Audio
            </button>
          )}
          <input
            type="text"
            value={inputText}
            onChange={(e) => setInputText(e.target.value)}
            onKeyDown={(e) => e.key === 'Enter' && handleSend()}
            placeholder={isListening ? 'Speak into your microphone or type here...' : "Speak via Mic or type (e.g. 'I need to book tomorrow 10:30 AM')..."}
            className="flex-1 bg-transparent text-[13px] text-cove-noir placeholder-cove-mauve/65 focus:outline-none min-w-0"
          />
          <button
            type="button"
            onClick={handleSend}
            className="h-7 px-2.5 rounded-[6px] bg-cove-noir hover:bg-cove-plum text-cove-ivory flex items-center gap-1 text-[11px] font-medium transition-all flex-shrink-0"
            title="Send text turn"
          >
            <span>Send</span>
            <CornerDownLeft size={12} />
          </button>
        </div>
      </div>
    </div>
  )
}
