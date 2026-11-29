import React, { useState, useRef, useEffect } from 'react'
import {
  MessageCircle,
  Send,
  X,
  CheckCheck,
  Building2,
  Calendar,
  Sparkles,
} from 'lucide-react'

export interface WhatsAppMessage {
  id: string
  sender: 'patient' | 'hospital'
  text: string
  timestamp: string
  status?: 'sent' | 'delivered' | 'read'
  type?: 'notification' | 'chat'
}

interface WhatsAppCompanionProps {
  isOpen: boolean
  onClose: () => void
  journeyId: string
  patientName: string
  messages: WhatsAppMessage[]
  onSendMessage: (text: string) => void
}

export default function WhatsAppCompanion({
  isOpen,
  onClose,
  journeyId,
  patientName,
  messages,
  onSendMessage,
}: WhatsAppCompanionProps) {
  const [inputText, setInputText] = useState('')
  const scrollRef = useRef<HTMLDivElement>(null)

  useEffect(() => {
    if (scrollRef.current) {
      scrollRef.current.scrollTop = scrollRef.current.scrollHeight
    }
  }, [messages])

  if (!isOpen) return null

  const handleSend = () => {
    if (!inputText.trim()) return
    onSendMessage(inputText.trim())
    setInputText('')
  }

  return (
    <div className="fixed inset-y-0 right-0 z-50 w-full max-w-md bg-[#111b21] text-white shadow-2xl flex flex-col border-l border-white/10 animate-fade-in">
      {/* Header */}
      <div className="bg-[#202c33] p-4 flex items-center justify-between border-b border-white/10">
        <div className="flex items-center gap-3">
          <div className="w-10 h-10 rounded-full bg-[#00a884]/20 border border-[#00a884]/40 flex items-center justify-center text-[#00a884]">
            <MessageCircle size={20} />
          </div>
          <div>
            <div className="flex items-center gap-2">
              <h3 className="font-sans font-semibold text-sm text-white">ArogyaCare Reception</h3>
              <span className="text-[10px] font-mono bg-[#00a884]/20 text-[#00a884] px-1.5 py-0.2 rounded">
                VERIFIED
              </span>
            </div>
            <p className="text-[11px] text-white/50 font-mono">
              Synced with {journeyId || 'Voice Session'} &bull; {patientName}
            </p>
          </div>
        </div>

        <button
          onClick={onClose}
          className="w-8 h-8 rounded-full bg-white/5 hover:bg-white/10 flex items-center justify-center text-white/60 hover:text-white transition-colors"
        >
          <X size={16} />
        </button>
      </div>

      {/* Notice Banner */}
      <div className="bg-[#182229] px-4 py-2 border-b border-white/5 flex items-center justify-between text-[11px] text-white/60">
        <span>Dual-Channel Sync Active</span>
        <span className="text-[#00a884] font-mono">CHANNEL: WHATSAPP</span>
      </div>

      {/* Messages Feed */}
      <div
        ref={scrollRef}
        className="flex-1 p-4 space-y-3 overflow-y-auto bg-[#0b141a]"
        style={{
          backgroundImage:
            'radial-gradient(ellipse at 50% 50%, rgba(0, 168, 132, 0.03) 0%, transparent 80%)',
        }}
      >
        {messages.length === 0 ? (
          <div className="h-full flex flex-col items-center justify-center text-center text-white/30 text-xs px-6 space-y-2">
            <MessageCircle size={32} className="opacity-30 text-[#00a884]" />
            <p>No WhatsApp messages yet in this journey.</p>
            <p className="text-[11px] text-white/20">
              When tool calls dispatch confirmations, digital OPD cards, or fasting instructions, they appear
              here in real time.
            </p>
          </div>
        ) : (
          messages.map((m) => {
            const isPatient = m.sender === 'patient'

            return (
              <div
                key={m.id}
                className={`flex flex-col ${isPatient ? 'items-end' : 'items-start'}`}
              >
                <div
                  className={`max-w-[85%] rounded-2xl p-3 text-xs leading-relaxed shadow-sm ${
                    isPatient
                      ? 'bg-[#005c4b] text-white rounded-tr-sm'
                      : 'bg-[#202c33] text-white/95 rounded-tl-sm border border-white/5'
                  }`}
                >
                  {m.type === 'notification' && (
                    <div className="flex items-center gap-1.5 text-[10px] uppercase font-mono text-[#00a884] mb-1 pb-1 border-b border-white/10">
                      <Sparkles size={11} />
                      <span>Automated Hospital Dispatch</span>
                    </div>
                  )}

                  <p className="whitespace-pre-wrap">{m.text}</p>

                  <div className="flex items-center justify-end gap-1 text-[10px] text-white/40 mt-1 font-mono">
                    <span>{m.timestamp}</span>
                    {isPatient && <CheckCheck size={13} className="text-[#53bdeb]" />}
                  </div>
                </div>
              </div>
            )
          })
        )}
      </div>

      {/* Quick Reply Suggestions */}
      <div className="p-2 bg-[#202c33] border-t border-white/5 flex items-center gap-1.5 overflow-x-auto text-[11px]">
        <button
          onClick={() => onSendMessage('Yes, please confirm this slot.')}
          className="bg-white/5 hover:bg-white/10 text-white/80 px-2.5 py-1 rounded-full whitespace-nowrap"
        >
          &ldquo;Yes, confirm slot&rdquo;
        </button>
        <button
          onClick={() => onSendMessage('Can you send the fasting instructions again?')}
          className="bg-white/5 hover:bg-white/10 text-white/80 px-2.5 py-1 rounded-full whitespace-nowrap"
        >
          &ldquo;Fasting instructions?&rdquo;
        </button>
        <button
          onClick={() => onSendMessage('Where is the visitor parking located?')}
          className="bg-white/5 hover:bg-white/10 text-white/80 px-2.5 py-1 rounded-full whitespace-nowrap"
        >
          &ldquo;Parking location?&rdquo;
        </button>
      </div>

      {/* Input bar */}
      <div className="p-3 bg-[#202c33] border-t border-white/10 flex items-center gap-2">
        <input
          type="text"
          value={inputText}
          onChange={(e) => setInputText(e.target.value)}
          onKeyDown={(e) => e.key === 'Enter' && handleSend()}
          placeholder="Type message as patient on WhatsApp..."
          className="flex-1 bg-[#2a3942] text-white placeholder-white/40 text-xs px-4 py-2.5 rounded-xl focus:outline-none focus:ring-1 focus:ring-[#00a884]"
        />
        <button
          onClick={handleSend}
          className="w-9 h-9 rounded-xl bg-[#00a884] hover:bg-[#008f70] text-white flex items-center justify-center transition-colors flex-shrink-0"
        >
          <Send size={15} />
        </button>
      </div>
    </div>
  )
}
