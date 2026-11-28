import React, { useState } from 'react'
import {
  Send,
  Sparkles,
  Bot,
  User,
  ShieldAlert,
  UserCheck,
  MessageSquare,
  CornerDownLeft,
} from 'lucide-react'
import type { TurnDialogue } from '../data/coveJourneys'

interface ConversationPanelProps {
  dialogue: TurnDialogue[]
  onSendTextTurn: (text: string) => void
  interimTranscript?: string
  isListening?: boolean
}

export default function ConversationPanel({
  dialogue,
  onSendTextTurn,
  interimTranscript,
  isListening,
}: ConversationPanelProps) {
  const [inputText, setInputText] = useState('')

  const handleSend = () => {
    if (!inputText.trim()) return
    onSendTextTurn(inputText.trim())
    setInputText('')
  }

  const quickPrompts = [
    { label: 'Book Ortho Slot', text: 'I need to book an Orthopedic appointment for knee pain.' },
    { label: 'Reschedule (Hinglish)', text: 'Namaste, mujhe apni appointment Friday ko shift karni hai.' },
    { label: 'Red-Flag Cardiac Symptom', text: 'I have severe chest pressure spreading to my left arm and cold sweats.' },
  ]

  return (
    <div className="cove-card p-5 flex flex-col justify-between h-[640px]">
      <div>
        {/* Panel Header */}
        <div className="flex items-center justify-between pb-3 border-b border-cove-mauve/20">
          <div className="flex items-center gap-2">
            <MessageSquare size={16} className="text-cove-plum" />
            <span className="cove-kicker">Live Conversation Stream</span>
          </div>

          <div className="flex items-center gap-2">
            <span className="text-[11px] font-mono text-cove-mauve">
              {dialogue.length} TURNS RECORDED
            </span>
          </div>
        </div>

        {/* Dialogue Stream Container */}
        <div className="mt-4 space-y-3.5 overflow-y-auto max-h-[440px] pr-2">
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
                        isCaller ? 'text-cove-sand' : isSafetySystem ? 'text-cove-alert' : isStaff ? 'text-cove-success' : 'text-cove-plum'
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
            Simulate turn:
          </span>
          {quickPrompts.map((p, i) => (
            <button
              key={i}
              onClick={() => onSendTextTurn(p.text)}
              className="text-[11px] font-sans px-2.5 py-1 rounded-lg bg-cove-ivory border border-cove-mauve/30 text-cove-plum hover:bg-cove-sand/40 hover:text-cove-noir transition-all flex-shrink-0"
            >
              {p.label}
            </button>
          ))}
        </div>

        {/* Text Input Fallback Bar */}
        <div className="flex items-center gap-2 bg-cove-ivory border border-cove-mauve/30 rounded-xl px-3 py-1.5 focus-within:border-cove-plum focus-within:ring-1 focus-within:ring-cove-plum">
          <input
            type="text"
            value={inputText}
            onChange={(e) => setInputText(e.target.value)}
            onKeyDown={(e) => e.key === 'Enter' && handleSend()}
            placeholder="Type patient voice input turn fallback (e.g., 'Book tomorrow morning')..."
            className="flex-1 bg-transparent text-xs text-cove-noir placeholder-cove-mauve/70 focus:outline-none"
          />
          <button
            onClick={handleSend}
            className="w-7 h-7 rounded-lg bg-cove-noir hover:bg-cove-plum text-cove-ivory flex items-center justify-center transition-all"
            title="Send text turn"
          >
            <CornerDownLeft size={13} />
          </button>
        </div>
      </div>
    </div>
  )
}
