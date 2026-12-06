import React, { useState, useRef, useEffect } from 'react'
import {
  Send,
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
} from 'lucide-react'
import type { TurnDialogue } from '../data/coveJourneys'
import type { DemoScenario } from '../lib/api'

interface ConversationPanelProps {
  dialogue: TurnDialogue[]
  onSendTextTurn: (text: string) => void
  interimTranscript?: string
  isListening?: boolean
  isThinking?: boolean
  onToggleWhatsApp?: () => void
  isWhatsAppOpen?: boolean
  demoScenarios?: DemoScenario[]
  onRunScenario?: (scenario: DemoScenario) => void
  runningScenarioId?: string | null
  onResetJourney?: () => void
  ttsEnabled?: boolean
  onToggleTts?: () => void
  isSending?: boolean
}

export default function ConversationPanel({
  dialogue,
  onSendTextTurn,
  interimTranscript,
  isListening,
  isThinking = false,
  onToggleWhatsApp,
  isWhatsAppOpen,
  demoScenarios = [],
  onRunScenario,
  runningScenarioId,
  onResetJourney,
  ttsEnabled = true,
  onToggleTts,
  isSending = false,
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
            {/* AI Voice Mute Toggle */}
            {onToggleTts && (
              <button
                onClick={onToggleTts}
                className={`text-xs px-2.5 py-1 rounded-[6px] border flex items-center gap-1.5 transition-all ${
                  !ttsEnabled
                    ? 'bg-cove-alert-bg text-cove-alert border-cove-alert/35 font-medium'
                    : 'bg-white text-cove-plum border-cove-mauve/35 hover:bg-cove-ivory'
                }`}
                title={ttsEnabled ? 'Mute AI Voice (TTS)' : 'Unmute AI Voice (TTS)'}
              >
                {ttsEnabled ? <Volume2 size={13} className="text-cove-plum" /> : <VolumeX size={13} />}
                <span className="hidden sm:inline">{ttsEnabled ? 'Mute AI' : 'AI Muted'}</span>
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
              {dialogue.length} TURNS
            </span>
          </div>
        </div>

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

          {/* AI Thinking / Orchestrating Indicator */}
          {isThinking && (
            <div className="flex gap-3 text-xs">
              <div className="w-7 h-7 rounded-xl bg-cove-noir text-cove-sand flex items-center justify-center flex-shrink-0">
                <Bot size={13} />
              </div>
              <div className="bg-cove-ivory/90 text-cove-plum border border-cove-mauve/25 rounded-2xl rounded-tl-sm px-3.5 py-2.5 flex items-center gap-2">
                <span className="w-2 h-2 rounded-full bg-cove-plum animate-ping" />
                <span className="font-mono text-[11px]">Cove is orchestrating response…</span>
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

        {/* Text Input Fallback Bar (Figma Input Text 8px pattern) */}
        <div className="flex items-center gap-2 bg-white border border-cove-mauve/40 rounded-[8px] px-3.5 py-2 focus-within:border-cove-plum focus-within:ring-2 focus-within:ring-cove-plum/15 transition-all">
          <input
            type="text"
            value={inputText}
            onChange={(e) => setInputText(e.target.value)}
            onKeyDown={(e) => e.key === 'Enter' && handleSend()}
            placeholder="Type voice turn fallback (e.g. 'I need to book tomorrow 10:30 AM')..."
            className="flex-1 bg-transparent text-[13px] text-cove-noir placeholder-cove-mauve/65 focus:outline-none"
          />
          <button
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
