import React from 'react'
import {
  Mic,
  MicOff,
  Zap,
  Clock,
  Globe,
  Radio,
  PhoneOff,
  AlertTriangle,
  Sliders,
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
  onSelectLanguage: (lang: 'en' | 'hi' | 'auto') => void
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
  voiceOptions = [],
  selectedVoiceId = '',
  onSelectVoice,
  elevenLabsConfigured = false,
  onOpenVoiceSettings,
}: ActiveCallBarProps) {
  const isEscalated = journey.activeStageId === 'HUMAN_TRIAGE_ESCALATION' || journey.turnStatus === 'escalated'
  const isListening = isLiveMicActive || journey.turnStatus === 'listening'
  const isSpeaking = journey.turnStatus === 'speaking'
  const isThinking = journey.turnStatus === 'thinking'
  const isBargeIn = journey.turnStatus === 'barge_in'

  return (
    <div className="w-full bg-white border-y border-cove-mauve/25 shadow-sm px-4 sm:px-6 py-3.5 transition-colors">
      <div className="max-w-7xl mx-auto flex flex-col md:flex-row items-start md:items-center justify-between gap-4">
        {/* Caller Identity & Call Channel */}
        <div className="flex items-center gap-3">
          <div
            className={`w-10 h-10 rounded-2xl flex items-center justify-center text-sm font-semibold transition-all ${
              isEscalated
                ? 'bg-cove-alert text-white shadow-alert-glow animate-pulse'
                : 'bg-cove-plum text-cove-sand'
            }`}
          >
            {isEscalated ? <AlertTriangle size={18} /> : <Radio size={18} />}
          </div>

          <div>
            <div className="flex items-center gap-2">
              <span className="font-serif font-semibold text-cove-noir text-sm">
                {journey.callerName}
              </span>
              <span className="text-[11px] font-mono text-cove-mauve">
                {journey.callerNumberMasked}
              </span>
              {isEscalated && (
                <span className="badge-cove-urgent flex items-center gap-1 font-bold">
                  <span className="w-1.5 h-1.5 rounded-full bg-cove-alert animate-ping" />
                  SAFETY GATE HALT
                </span>
              )}
            </div>

            <p className="text-[11px] text-cove-plum/70 font-sans">
              Channel: <span className="font-medium text-cove-noir">{journey.activeChannel}</span> &bull; UHID:{' '}
              <span className="font-mono text-cove-mauve font-medium">{journey.patient.uhid}</span>
            </p>
          </div>
        </div>

        {/* Live Audio Waveform & Turn State HUD */}
        <div className="flex items-center gap-4 bg-cove-ivory/80 border border-cove-mauve/20 px-4 py-2 rounded-2xl">
          {/* Turn status pill */}
          <div className="flex items-center gap-2">
            <span
              className={`w-2 h-2 rounded-full ${
                isEscalated
                  ? 'bg-cove-alert animate-ping'
                  : isListening
                  ? 'bg-cove-success animate-pulse'
                  : isSpeaking
                  ? 'bg-cove-sand animate-pulse'
                  : isThinking
                  ? 'bg-cove-plum animate-pulse'
                  : 'bg-cove-mauve'
              }`}
            />
            <span className="text-xs font-mono font-medium uppercase text-cove-noir">
              {isEscalated
                ? 'Clinical Transfer'
                : isListening
                ? 'Listening'
                : isSpeaking
                ? 'AI Speaking'
                : isThinking
                ? 'Orchestrating'
                : isBargeIn
                ? 'Interrupted'
                : 'Connected'}
            </span>
          </div>

          {/* Audio Waveform Bars */}
          <div className="flex items-end gap-1 h-6 w-24">
            {Array.from({ length: 12 }).map((_, i) => (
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
                    ? `${Math.min(100, Math.max(20, (micEnergy > 0.01 ? micEnergy * 450 : 30) * (0.6 + Math.abs(Math.sin(i * 0.7))))) }%`
                    : isSpeaking
                    ? `${Math.max(15, Math.cos(i * 0.8) * 70 + 35)}%`
                    : '20%',
                  animation:
                    isListening || isSpeaking
                      ? `coveWave ${0.5 + i * 0.05}s ease-in-out infinite alternate`
                      : 'none',
                }}
              />
            ))}
          </div>

          {/* Latency Readout */}
          <div className="hidden sm:flex items-center gap-2 pl-3 border-l border-cove-mauve/30 text-xs font-mono">
            <Clock size={12} className="text-cove-mauve" />
            <span
              className={`font-semibold ${
                journey.measuredLatencyMs <= 800 ? 'text-cove-success' : 'text-cove-alert'
              }`}
            >
              {journey.measuredLatencyMs}ms
            </span>
            <span className="text-[10px] text-cove-mauve">/ &lt;800ms</span>
          </div>

          {/* Language Badge */}
          <div className="hidden md:flex items-center gap-1.5 pl-3 border-l border-cove-mauve/30 text-xs font-sans text-cove-noir font-medium">
            <Globe size={12} className="text-cove-mauve" />
            <span>{journey.language}</span>
          </div>
        </div>

        {/* Call Operations Controls */}
        <div className="flex items-center gap-2 flex-wrap">
          {/* Barge-In Interrupt Button */}
          <button
            onClick={onBargeIn}
            disabled={isEscalated}
            className="btn-cove-ghost hover:border-cove-alert/40 text-cove-noir disabled:opacity-40"
            title="Interrupt AI speaking immediately (energy-based or manual VAD barge-in)"
          >
            <Zap size={13} className="text-cove-alert" />
            <span className="hidden sm:inline">Barge-In</span>
          </button>

          {/* Live Mic Toggle Button */}
          <button
            onClick={onToggleMic}
            className={`btn-cove-ghost ${
              isLiveMicActive
                ? 'bg-cove-success/15 text-cove-success border-cove-success/40 font-semibold'
                : 'bg-cove-plum/5 text-cove-plum border-cove-plum/30'
            }`}
            title={isLiveMicActive ? 'Stop Microphone' : 'Start Speaking via Microphone'}
          >
            {isLiveMicActive ? <Mic size={13} className="animate-pulse" /> : <MicOff size={13} />}
            <span className="hidden sm:inline">{isLiveMicActive ? 'Mic On' : 'Speak'}</span>
          </button>

          {/* ElevenLabs Voice Picker */}
          {voiceOptions.length > 0 && onSelectVoice && (
            <select
              value={selectedVoiceId}
              onChange={(e) => onSelectVoice(e.target.value)}
              title={elevenLabsConfigured ? 'ElevenLabs AI Voice' : 'ElevenLabs Voice (configure API key to activate)'}
              className="bg-cove-ivory border border-cove-mauve/30 text-xs text-cove-noir rounded-xl px-2.5 py-1.5 max-w-[165px] focus:outline-none focus:border-cove-plum"
            >
              {voiceOptions.map((v) => (
                <option key={v.voice_id} value={v.voice_id}>
                  {v.name}
                </option>
              ))}
            </select>
          )}

          {onOpenVoiceSettings && (
            <button
              onClick={onOpenVoiceSettings}
              className={`btn-cove-ghost !px-2.5 !py-1.5 text-xs ${
                elevenLabsConfigured
                  ? 'border-cove-success/40 text-cove-success bg-cove-success/5'
                  : 'border-cove-sand text-cove-plum bg-cove-sand/20'
              }`}
              title="Configure ElevenLabs API Key & Voice"
            >
              <Sliders size={12} />
              <span className="hidden lg:inline">{elevenLabsConfigured ? 'ElevenLabs' : 'Set Voice Key'}</span>
            </button>
          )}

          {/* Language Selector Dropdown */}
          <select
            value={currentLanguage}
            onChange={(e) => onSelectLanguage(e.target.value as 'en' | 'hi' | 'auto')}
            className="bg-cove-ivory border border-cove-mauve/30 text-xs text-cove-noir rounded-xl px-2.5 py-1.5 focus:outline-none focus:border-cove-plum"
          >
            <option value="en">English (en-IN)</option>
            <option value="hi">Hindi (hi-IN)</option>
            <option value="auto">Auto-Detect</option>
          </select>

          {/* End Call Button */}
          <button
            onClick={onEndCall}
            className="btn-cove-danger !py-1.5 !px-3"
            title="End active call and archive journey"
          >
            <PhoneOff size={13} />
            <span className="hidden sm:inline">End</span>
          </button>
        </div>
      </div>
    </div>
  )
}
