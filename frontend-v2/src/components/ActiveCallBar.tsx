import React from 'react'
import {
  Mic,
  MicOff,
  Zap,
  Radio,
  RotateCcw,
  AlertTriangle,
  Settings,
} from 'lucide-react'
import type { CoveJourneyData } from '../data/coveJourneys'
import type { VoiceOption } from '../lib/api'

interface ActiveCallBarProps {
  journey: CoveJourneyData
  onBargeIn: () => void
  isLiveMicActive: boolean
  onToggleMic: () => void
  micEnergy?: number
  onEndCall: () => void
  onSelectLanguage: (lang: 'en' | 'hi' | 'kn' | 'auto') => void
  currentLanguage: string
  voiceOptions?: VoiceOption[]
  selectedVoiceId?: string
  onSelectVoice?: (voiceId: string) => void
  elevenLabsConfigured?: boolean
  onOpenVoiceSettings?: () => void
}

export default function ActiveCallBar({
  journey,
  onBargeIn,
  isLiveMicActive,
  onToggleMic,
  micEnergy = 0,
  onEndCall,
  onSelectLanguage,
  currentLanguage,
  onOpenVoiceSettings,
}: ActiveCallBarProps) {
  const isEscalated = journey.activeStageId === 'HUMAN_TRIAGE_ESCALATION' || journey.turnStatus === 'escalated'
  const isListening = isLiveMicActive || journey.turnStatus === 'listening'
  const isSpeaking = journey.turnStatus === 'speaking'
  const isThinking = journey.turnStatus === 'thinking'
  const isBargeIn = journey.turnStatus === 'barge_in'

  return (
    <div className="px-5 sm:px-8 pt-3 flex-shrink-0">
      <div className="w-full bg-white/95 border border-cove-mauve/20 rounded-2xl shadow-[0px_4px_20px_-4px_rgba(27,11,30,0.06)] px-5 py-2.5 flex flex-wrap items-center justify-between gap-3">
        {/* Left: Caller Identity */}
        <div className="flex items-center gap-3.5 min-w-0">
          <div
            className={`w-11 h-11 rounded-2xl flex items-center justify-center flex-shrink-0 transition-all ${
              isEscalated
                ? 'bg-cove-alert text-white shadow-alert-glow animate-pulse'
                : 'bg-cove-plum/10 text-cove-plum'
            }`}
          >
            {isEscalated ? <AlertTriangle size={18} /> : <Radio size={18} />}
          </div>

          <div className="min-w-0">
            <div className="flex items-center gap-2.5">
              <span className="font-display font-semibold text-cove-noir text-base truncate">
                {journey.callerName}
              </span>
              <span className="text-xs font-mono text-cove-mauve">
                {journey.callerNumberMasked}
              </span>
              {isEscalated && (
                <span className="badge-cove-urgent text-[11px] font-semibold">
                  Safety Triage
                </span>
              )}
            </div>
            <p className="text-xs text-cove-mauve truncate">
              {journey.activeChannel} &bull; {journey.patient.uhid}
            </p>
          </div>
        </div>

        {/* Center: Clean Voice HUD Pill */}
        <div className="flex items-center gap-4 bg-cove-ivory/90 border border-cove-mauve/20 px-4 py-2 rounded-full">
          <div className="flex items-center gap-2">
            <span
              className={`w-2.5 h-2.5 rounded-full ${
                isEscalated
                  ? 'bg-cove-alert animate-ping'
                  : isListening
                  ? 'bg-cove-success animate-pulse'
                  : isSpeaking
                  ? 'bg-cove-plum animate-pulse'
                  : isThinking
                  ? 'bg-cove-warning animate-pulse'
                  : 'bg-cove-mauve'
              }`}
            />
            <span className="text-xs font-mono font-medium uppercase text-cove-noir">
              {isEscalated
                ? 'Triage'
                : isListening
                ? 'Listening'
                : isSpeaking
                ? 'Speaking'
                : isThinking
                ? 'Thinking'
                : isBargeIn
                ? 'Interrupted'
                : 'Ready'}
            </span>
          </div>

          <div className="flex items-end gap-1 h-5 w-24">
            {Array.from({ length: 10 }).map((_, i) => (
              <div
                key={i}
                className={`w-1 rounded-full transition-all duration-150 ${
                  isEscalated
                    ? 'bg-cove-alert'
                    : isListening
                    ? 'bg-cove-plum'
                    : isSpeaking
                    ? 'bg-cove-sand'
                    : 'bg-cove-mauve/30'
                }`}
                style={{
                  height: isListening
                    ? `${Math.min(100, Math.max(22, (micEnergy > 0.01 ? micEnergy * 450 : 30) * (0.6 + Math.abs(Math.sin(i * 0.7))))) }%`
                    : isSpeaking
                    ? `${Math.max(20, Math.cos(i * 0.8) * 65 + 35)}%`
                    : '24%',
                  animation:
                    isListening || isSpeaking
                      ? `coveWave ${0.5 + i * 0.05}s ease-in-out infinite alternate`
                      : 'none',
                }}
              />
            ))}
          </div>

          <span
            className={`hidden sm:inline text-xs font-mono font-medium pl-3 border-l border-cove-mauve/25 ${
              journey.measuredLatencyMs <= 800 ? 'text-cove-success' : 'text-cove-alert'
            }`}
          >
            {journey.measuredLatencyMs}ms
          </span>
        </div>

        {/* Right: Essential Controls Only */}
        <div className="flex items-center gap-2.5">
          <button
            type="button"
            onClick={onToggleMic}
            title={isLiveMicActive ? 'Turn microphone off' : 'Turn microphone on'}
            className={`px-4 py-2 rounded-full text-[13px] font-medium inline-flex items-center gap-2 transition-all border ${
              isLiveMicActive
                ? 'bg-cove-alert text-white border-cove-alert shadow-sm hover:opacity-90'
                : 'bg-cove-noir text-cove-ivory border-cove-noir hover:bg-cove-plum'
            }`}
          >
            {isLiveMicActive ? <MicOff size={15} /> : <Mic size={15} />}
            <span>{isLiveMicActive ? 'Mic Off' : 'Speak'}</span>
          </button>

          {isSpeaking && !isEscalated && (
            <button
              onClick={onBargeIn}
              className="px-3.5 py-2 rounded-full text-[13px] font-medium inline-flex items-center gap-1.5 bg-cove-alert/10 text-cove-alert border border-cove-alert/30 hover:bg-cove-alert/20 transition-all"
              title="Interrupt AI response"
            >
              <Zap size={14} />
              <span>Interrupt</span>
            </button>
          )}

          <select
            value={currentLanguage}
            onChange={(e) => onSelectLanguage(e.target.value as 'en' | 'hi' | 'kn' | 'auto')}
            aria-label="Conversation Language"
            className="bg-cove-ivory/90 border border-cove-mauve/25 text-[13px] text-cove-noir rounded-full px-3.5 py-2 focus:outline-none focus:border-cove-plum"
          >
            <option value="en">English</option>
            <option value="hi">Hindi / Hinglish</option>
            <option value="kn">Kannada (ಕನ್ನಡ)</option>
            <option value="auto">Auto</option>
          </select>

          {onOpenVoiceSettings && (
            <button
              onClick={onOpenVoiceSettings}
              className="p-2.5 rounded-full bg-cove-ivory/90 hover:bg-cove-sand/40 text-cove-noir/70 hover:text-cove-noir border border-cove-mauve/25 transition-colors"
              title="Voice & Audio Settings"
            >
              <Settings size={15} />
            </button>
          )}

          <button
            onClick={onEndCall}
            className="px-3.5 py-2 rounded-full text-[13px] font-medium inline-flex items-center gap-1.5 bg-white hover:bg-cove-ivory text-cove-noir/80 border border-cove-mauve/25 transition-colors"
            title="Start a fresh call session"
          >
            <RotateCcw size={14} />
            <span className="hidden sm:inline">New Call</span>
          </button>
        </div>
      </div>
    </div>
  )
}
