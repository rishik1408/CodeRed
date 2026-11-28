import React, { useState, useCallback, useRef, useEffect } from 'react'
import {
  Mic,
  MicOff,
  Zap,
  MessageCircle,
  Send,
  AlertTriangle,
  Play,
  Volume2,
  VolumeX,
  Sparkles,
  RefreshCw,
  PhoneCall,
} from 'lucide-react'
import clsx from 'clsx'
import { api, wsUrl, type TurnState, type DemoScenario, type TurnResponse } from '../lib/api'
import { useVoice } from '../hooks/useVoice'

const TURN_COLORS: Record<TurnState, string> = {
  idle: 'text-white/40',
  listening: 'text-dot-green',
  thinking: 'text-dot-blue',
  speaking: 'text-coral',
  interrupted: 'text-status-urgent',
}

const TURN_LABELS: Record<TurnState, string> = {
  idle: 'IDLE',
  listening: 'LISTENING',
  thinking: 'THINKING',
  speaking: 'SPEAKING',
  interrupted: 'INTERRUPTED',
}

interface MessageItem {
  id: string
  role: 'user' | 'assistant' | 'escalation' | 'system'
  text: string
  channel?: string
  state?: string
  tools?: string[]
  ts: number
}

interface WhatsAppMsg {
  id: string
  sender: 'patient' | 'assistant' | 'hospital'
  text: string
  ts: number
}

export default function PatientView() {
  const [journeyId, setJourneyId] = useState<string | null>(null)
  const [language, setLanguage] = useState<'en' | 'hi' | 'auto'>('en')
  const [currentState, setCurrentState] = useState<string>('INIT')
  const [messages, setMessages] = useState<MessageItem[]>([])
  const [wpMessages, setWpMessages] = useState<WhatsAppMsg[]>([])
  const [latencyMs, setLatencyMs] = useState<number | null>(null)
  const [ttsEnabled, setTtsEnabled] = useState(true)
  const [textInput, setTextInput] = useState('')
  const [wpInput, setWpInput] = useState('')
  const [interimText, setInterimText] = useState('')
  const [demoScenarios, setDemoScenarios] = useState<DemoScenario[]>([])
  const [runningDemoId, setRunningDemoId] = useState<string | null>(null)

  const voiceWsRef = useRef<WebSocket | null>(null)
  const chatScrollRef = useRef<HTMLDivElement | null>(null)
  const wpScrollRef = useRef<HTMLDivElement | null>(null)
  const ttsQueueRef = useRef<{ text: string; lang: string }[]>([])
  const isSpeakingRef = useRef(false)

  // Auto-scroll chat boxes
  useEffect(() => {
    if (chatScrollRef.current) {
      chatScrollRef.current.scrollTop = chatScrollRef.current.scrollHeight
    }
  }, [messages, interimText])

  useEffect(() => {
    if (wpScrollRef.current) {
      wpScrollRef.current.scrollTop = wpScrollRef.current.scrollHeight
    }
  }, [wpMessages])

  // Load official demo scenarios
  useEffect(() => {
    api<{ scenarios: DemoScenario[] }>('/api/demo/scenarios')
      .then((data) => {
        if (data?.scenarios) setDemoScenarios(data.scenarios)
      })
      .catch(() => {})
  }, [])

  // TTS Queue player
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
        setTurnState('idle')
      }
    }
    utt.onerror = () => {
      isSpeakingRef.current = false
      setTurnState('idle')
    }
    setTurnState('speaking')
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

  const handleTurnComplete = useCallback(
    (res: TurnResponse) => {
      if (res.state) setCurrentState(res.state)
      const ms = res.latency?.orchestration_ms ?? res.latency?.total_ms ?? 0
      setLatencyMs(ms)

      const isEsc = Boolean(res.escalation)
      const role: MessageItem['role'] = isEsc ? 'escalation' : 'assistant'
      const toolNames = (res.tool_calls || []).map((t) => t.tool_name || t.tool || 'tool')

      if (res.channel === 'whatsapp') {
        setWpMessages((prev) => [
          ...prev,
          { id: `wp-${Date.now()}`, sender: 'assistant', text: res.reply, ts: Date.now() },
        ])
      } else {
        setMessages((prev) => [
          ...prev,
          {
            id: `msg-${Date.now()}`,
            role,
            text: res.reply,
            channel: res.channel,
            state: res.state,
            tools: toolNames,
            ts: Date.now(),
          },
        ])
        if (ttsEnabled && res.reply) {
          enqueueTts(res.reply, res.language)
        }
      }
      setTurnState('idle')
    },
    [ttsEnabled, enqueueTts]
  )

  // Voice websocket setup
  const connectVoiceWs = useCallback(
    (id: string) => {
      if (voiceWsRef.current) {
        try {
          voiceWsRef.current.close()
        } catch {}
      }
      const ws = new WebSocket(wsUrl(`/ws/voice/${id}`))
      ws.onmessage = (ev) => {
        try {
          const msg = JSON.parse(ev.data)
          if (msg.type === 'turn_status') {
            const st = msg.payload?.status
            if (st === 'thinking') setTurnState('thinking')
          } else if (msg.type === 'tts_chunk') {
            if (ttsEnabled && msg.payload?.chunk) {
              enqueueTts(msg.payload.chunk, msg.payload.language)
            }
          } else if (msg.type === 'turn_complete') {
            handleTurnComplete(msg.payload)
          } else if (msg.type === 'tool_event') {
            const toolName = msg.payload?.tool_name || msg.payload?.tool
            if (toolName === 'send_whatsapp_notification' || msg.payload?.channel === 'whatsapp') {
              setWpMessages((prev) => [
                ...prev,
                {
                  id: `wp-${Date.now()}`,
                  sender: 'hospital',
                  text: msg.payload?.message || msg.payload?.reply || 'Notification received',
                  ts: Date.now(),
                },
              ])
            }
          }
        } catch {}
      }
      voiceWsRef.current = ws
    },
    [ttsEnabled, enqueueTts, handleTurnComplete]
  )

  const startNewVoiceJourney = useCallback(
    async (forcedLang?: 'en' | 'hi' | 'auto') => {
      const activeLang = forcedLang || language
      try {
        const res = await api<{ journey: { journey_id: string } }>('/api/journeys', {
          method: 'POST',
          body: JSON.stringify({
            language: activeLang,
            channel: 'voice',
          }),
        })
        const newId = res.journey.journey_id
        setJourneyId(newId)
        setMessages([
          {
            id: `msg-${Date.now()}`,
            role: 'system',
            text: `Connected to journey ${newId.slice(0, 8)}… (${activeLang.toUpperCase()})`,
            ts: Date.now(),
          },
        ])
        connectVoiceWs(newId)
        return newId
      } catch (e) {
        console.error(e)
        return null
      }
    },
    [language, connectVoiceWs]
  )

  // Voice Hook
  const { supported, micError, turnState, setTurnState, energy, startListening, stopListening, interrupt: voiceInterrupt } = useVoice({
    language: language === 'hi' ? 'hi-IN' : 'en-IN',
    onTranscript: (text, final) => {
      if (final) {
        setInterimText('')
        sendTurn(text, 'voice')
      } else {
        setInterimText(text)
        if (voiceWsRef.current && voiceWsRef.current.readyState === WebSocket.OPEN) {
          voiceWsRef.current.send(JSON.stringify({ type: 'interim', text }))
        }
      }
    },
    onVADSilence: () => {
      if (interimText.trim()) {
        const text = interimText.trim()
        setInterimText('')
        sendTurn(text, 'voice')
      }
    },
  })

  // Turn sender
  const sendTurn = useCallback(
    async (text: string, channel: 'voice' | 'whatsapp' = 'voice') => {
      if (!text.trim()) return
      let jId = journeyId
      if (!jId) {
        jId = await startNewVoiceJourney()
        if (!jId) return
      }

      const activeLang = language === 'auto' ? 'en' : language

      if (channel === 'whatsapp') {
        setWpMessages((prev) => [
          ...prev,
          { id: `wp-${Date.now()}`, sender: 'patient', text, ts: Date.now() },
        ])
      } else {
        setMessages((prev) => [
          ...prev,
          { id: `msg-${Date.now()}`, role: 'user', text, channel, ts: Date.now() },
        ])
      }

      setTurnState('thinking')

      if (channel === 'voice' && voiceWsRef.current && voiceWsRef.current.readyState === WebSocket.OPEN) {
        voiceWsRef.current.send(
          JSON.stringify({
            type: 'turn',
            text,
            channel,
            language: activeLang,
          })
        )
      } else {
        try {
          const res = await api<TurnResponse>(`/api/journeys/${jId}/turn`, {
            method: 'POST',
            body: JSON.stringify({
              text,
              channel,
              language: activeLang,
            }),
          })
          handleTurnComplete(res)
        } catch (err) {
          setTurnState('idle')
        }
      }
    },
    [journeyId, language, startNewVoiceJourney, handleTurnComplete, setTurnState]
  )

  const handleBargeIn = useCallback(() => {
    voiceInterrupt()
    ttsQueueRef.current = []
    isSpeakingRef.current = false
    window.speechSynthesis.cancel()
    setTurnState('interrupted')

    if (voiceWsRef.current && voiceWsRef.current.readyState === WebSocket.OPEN) {
      voiceWsRef.current.send(JSON.stringify({ type: 'barge_in' }))
    }
    if (journeyId) {
      api(`/api/journeys/${journeyId}/barge-in`, { method: 'POST' }).catch(() => {})
    }
  }, [voiceInterrupt, journeyId, setTurnState])

  // Run demo scenario turn by turn
  const runDemoScenario = async (sc: DemoScenario) => {
    setRunningDemoId(sc.id)
    const forcedLang = (sc.language === 'auto' ? 'auto' : sc.language === 'hi' ? 'hi' : 'en') as 'en' | 'hi' | 'auto'
    setLanguage(forcedLang)
    const newId = await startNewVoiceJourney(forcedLang)
    if (!newId) {
      setRunningDemoId(null)
      return
    }

    for (let i = 0; i < sc.turns.length; i++) {
      const turn = sc.turns[i]
      await sendTurn(turn, (sc.channel as 'voice' | 'whatsapp') || 'voice')
      await new Promise((r) => setTimeout(r, 900))
    }
    setRunningDemoId(null)
  }

  // Trigger No-Show Outreach
  const handleTriggerOutreach = async () => {
    try {
      const res = await api<{ ok: boolean; message?: string }>('/api/outreach/trigger', {
        method: 'POST',
        body: JSON.stringify({ journey_id: journeyId || undefined }),
      })
      setMessages((prev) => [
        ...prev,
        {
          id: `msg-${Date.now()}`,
          role: 'system',
          text: `Proactive Outreach triggered: ${res.message || 'Dispatched reminder to high no-show risk patient.'}`,
          ts: Date.now(),
        },
      ])
    } catch {}
  }

  return (
    <div className="grid grid-cols-1 lg:grid-cols-2 gap-6 animate-fade-in">
      {/* ── Left Column: Patient Voice Console ── */}
      <div className="card p-6 flex flex-col justify-between space-y-6">
        <div>
          {/* Header */}
          <div className="flex items-center justify-between pb-4 border-b border-border">
            <div className="flex items-center gap-3">
              <div className="w-10 h-10 rounded-full bg-coral/10 border border-coral/30 flex items-center justify-center text-coral shadow-glow-red">
                <PhoneCall size={18} />
              </div>
              <div>
                <p className="section-label">Patient Experience</p>
                <h3 className="text-lg font-serif font-semibold text-white">Live Voice Console</h3>
              </div>
            </div>

            <div className="flex items-center gap-3">
              {/* FSM State Badge */}
              <div className="card-inner px-2.5 py-1 text-xs font-mono text-white/70">
                {currentState}
              </div>

              {/* Turn State HUD */}
              <div className={clsx('flex items-center gap-1.5 font-mono text-xs font-medium', TURN_COLORS[turnState])}>
                <span
                  className={clsx('w-2 h-2 rounded-full', {
                    'bg-dot-green animate-pulse': turnState === 'listening',
                    'bg-dot-blue animate-pulse': turnState === 'thinking',
                    'bg-coral animate-pulse': turnState === 'speaking',
                    'bg-status-urgent': turnState === 'interrupted',
                    'bg-white/20': turnState === 'idle',
                  })}
                />
                {TURN_LABELS[turnState]}
              </div>
            </div>
          </div>

          {/* Warnings / Error messaging */}
          {micError && (
            <div className="mt-4 flex items-start gap-3 p-3 rounded-xl bg-coral/10 border border-coral/30">
              <AlertTriangle size={16} className="text-coral flex-shrink-0 mt-0.5" />
              <div className="text-xs text-white/80">
                <p className="font-medium text-coral">Microphone Error</p>
                <p className="text-white/60 mt-0.5">{micError}</p>
              </div>
            </div>
          )}

          {!supported && (
            <div className="mt-4 p-3 rounded-xl bg-amber-500/10 border border-amber-500/30 text-xs text-amber-300">
              Speech Recognition is not supported by your current browser. Fallback text input is active below.
            </div>
          )}

          {/* Waveform Visualizer + VAD */}
          <div className="my-5 flex flex-col items-center justify-center bg-surface-3 border border-border rounded-2xl p-4">
            <div className="flex items-end justify-center gap-1.5 h-12 w-full max-w-xs">
              {Array.from({ length: 24 }).map((_, i) => (
                <div
                  key={i}
                  className={clsx(
                    'w-1 rounded-full transition-all duration-75',
                    turnState === 'listening' ? 'bg-coral' : 'bg-white/10'
                  )}
                  style={{
                    height:
                      turnState === 'listening'
                        ? `${Math.max(12, energy * 160 * (0.4 + Math.sin(i * 0.5) * 0.6))}%`
                        : '10%',
                  }}
                />
              ))}
            </div>

            {/* Live Interim Transcript Bubble */}
            {interimText && (
              <p className="mt-2 text-xs text-coral/80 font-mono italic animate-pulse">
                &ldquo;{interimText}&hellip;&rdquo;
              </p>
            )}
          </div>

          {/* Action Row: Start / Mic / Barge-In / Lang / TTS */}
          <div className="flex flex-wrap items-center gap-2">
            {!journeyId ? (
              <button
                onClick={() => {
                  startNewVoiceJourney()
                  startListening()
                }}
                className="btn-primary flex-1 justify-center py-2.5"
              >
                <Mic size={15} /> Start Live Voice Call
              </button>
            ) : turnState === 'listening' ? (
              <>
                <button
                  onClick={stopListening}
                  className="btn-primary flex-1 justify-center !bg-surface-4 !border !border-border hover:!bg-surface-3 !shadow-none"
                >
                  <MicOff size={15} /> Pause Mic
                </button>
                <button onClick={handleBargeIn} className="btn-ghost text-status-urgent border-status-urgent/30 hover:border-status-urgent">
                  <Zap size={14} /> Barge-In
                </button>
              </>
            ) : (
              <>
                <button onClick={startListening} className="btn-primary flex-1 justify-center py-2.5">
                  <Mic size={15} /> Speak
                </button>
                <button onClick={handleBargeIn} className="btn-ghost">
                  <Zap size={14} /> Interrupt
                </button>
              </>
            )}

            {/* Language Selection */}
            <select
              value={language}
              onChange={(e) => setLanguage(e.target.value as 'en' | 'hi' | 'auto')}
              className="bg-surface-3 border border-border text-xs text-white/80 px-3 py-2.5 rounded-full focus:outline-none"
            >
              <option value="en">English (en-IN)</option>
              <option value="hi">Hindi (hi-IN)</option>
              <option value="auto">Auto-Detect</option>
            </select>

            {/* TTS Toggle */}
            <button
              onClick={() => setTtsEnabled(!ttsEnabled)}
              title={ttsEnabled ? 'Disable TTS Speech' : 'Enable TTS Speech'}
              className="btn-icon"
            >
              {ttsEnabled ? <Volume2 size={15} /> : <VolumeX size={15} className="text-white/30" />}
            </button>

            {/* Reset / New Journey */}
            <button
              onClick={() => startNewVoiceJourney()}
              title="Reset and start new journey"
              className="btn-icon"
            >
              <RefreshCw size={14} />
            </button>
          </div>

          {/* Latency badge */}
          {latencyMs !== null && (
            <div className="mt-3 flex items-center justify-between text-xs px-3 py-1.5 rounded-lg bg-surface-3/50 border border-border">
              <span className="text-white/40">Latency Target (&lt; 800ms)</span>
              <span className={clsx('font-mono font-medium', latencyMs <= 800 ? 'text-dot-green' : 'text-coral')}>
                {latencyMs}ms {latencyMs <= 800 ? '✓' : '⚠️ budget exceeded'}
              </span>
            </div>
          )}

          {/* Transcript Feed */}
          <div
            ref={chatScrollRef}
            className="mt-4 p-3 bg-surface-1 border border-border rounded-xl space-y-3 h-52 overflow-y-auto"
          >
            {messages.length === 0 && (
              <div className="h-full flex items-center justify-center text-white/20 text-xs">
                Voice transcript turns will stream here in real time
              </div>
            )}
            {messages.map((m) => (
              <div
                key={m.id}
                className={clsx('flex flex-col text-xs', m.role === 'user' ? 'items-end' : 'items-start')}
              >
                <div
                  className={clsx(
                    'px-3.5 py-2 rounded-2xl max-w-sm leading-relaxed',
                    m.role === 'user'
                      ? 'bg-coral/20 text-white border border-coral/30 rounded-tr-sm'
                      : m.role === 'escalation'
                      ? 'bg-coral/25 text-white border border-coral shadow-glow-red rounded-tl-sm'
                      : m.role === 'system'
                      ? 'bg-surface-3 text-white/50 border border-border italic text-[11px] self-center'
                      : 'bg-surface-3 text-white/80 border border-border rounded-tl-sm'
                  )}
                >
                  {m.text}
                </div>
                {m.tools && m.tools.length > 0 && (
                  <div className="flex gap-1 mt-1">
                    {m.tools.map((t, idx) => (
                      <span key={idx} className="text-[10px] font-mono text-dot-blue bg-dot-blue/10 px-1.5 py-0.5 rounded">
                        ⚡ {t}
                      </span>
                    ))}
                  </div>
                )}
              </div>
            ))}
          </div>

          {/* Text Turn Fallback Input */}
          <div className="mt-3 flex gap-2">
            <input
              value={textInput}
              onChange={(e) => setTextInput(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === 'Enter') {
                  sendTurn(textInput, 'voice')
                  setTextInput('')
                }
              }}
              placeholder="Text turn fallback (e.g., 'I want to book an appointment')..."
              className="flex-1 bg-surface-3 border border-border rounded-full px-4 py-2 text-xs text-white placeholder-white/30 focus:outline-none focus:border-white/40"
            />
            <button
              onClick={() => {
                sendTurn(textInput, 'voice')
                setTextInput('')
              }}
              className="btn-icon"
            >
              <Send size={13} />
            </button>
          </div>
        </div>

        {/* Flagship Journey Demos Section */}
        <div className="pt-4 border-t border-border space-y-3">
          <div className="flex items-center justify-between">
            <div className="flex items-center gap-1.5 text-xs font-mono text-white/50">
              <Sparkles size={13} className="text-coral" />
              <span>1-CLICK FLAGSHIP JOURNEYS</span>
            </div>
            <button
              onClick={handleTriggerOutreach}
              className="text-[11px] text-amber-400 hover:text-amber-300 font-mono underline"
            >
              Trigger No-Show Outreach
            </button>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-2 gap-2">
            {demoScenarios.slice(0, 4).map((sc) => (
              <button
                key={sc.id}
                disabled={runningDemoId !== null}
                onClick={() => runDemoScenario(sc)}
                className={clsx(
                  'card-inner p-2.5 text-left transition-all group flex items-start justify-between gap-2',
                  runningDemoId === sc.id
                    ? 'border-coral bg-coral/10'
                    : 'hover:border-border-strong hover:bg-surface-4'
                )}
              >
                <div>
                  <p className="text-xs font-medium text-white/90 group-hover:text-coral transition-colors line-clamp-1">
                    {sc.title}
                  </p>
                  <p className="text-[11px] text-white/40 line-clamp-1 mt-0.5">{sc.subtitle}</p>
                </div>
                <Play
                  size={12}
                  className={clsx(
                    'flex-shrink-0 mt-0.5 text-white/40 group-hover:text-coral transition-colors',
                    runningDemoId === sc.id && 'animate-spin'
                  )}
                />
              </button>
            ))}
          </div>
        </div>
      </div>

      {/* ── Right Column: WhatsApp Companion Panel ── */}
      <div className="card p-6 flex flex-col justify-between space-y-4">
        <div>
          {/* Header */}
          <div className="flex items-center justify-between pb-4 border-b border-border">
            <div className="flex items-center gap-3">
              <div className="w-10 h-10 rounded-full bg-dot-green/10 border border-dot-green/30 flex items-center justify-center text-dot-green">
                <MessageCircle size={18} />
              </div>
              <div>
                <p className="section-label">Companion Channel</p>
                <h3 className="text-lg font-serif font-semibold text-white">WhatsApp Mirror</h3>
              </div>
            </div>

            <div className="card-inner px-2.5 py-1 text-xs font-mono text-dot-green">
              {journeyId ? `SYNCED: ${journeyId.slice(0, 8)}` : 'AWAITING CALL'}
            </div>
          </div>

          <p className="mt-3 text-xs text-white/40 leading-relaxed">
            Automated slot confirmations, prep instructions, and reminders sent by AI tool calls appear here.
            Patients can reply back on WhatsApp to modify or confirm bookings.
          </p>

          {/* WhatsApp message bubble feed */}
          <div
            ref={wpScrollRef}
            className="mt-4 p-4 bg-[#0c1410] border border-border rounded-2xl h-80 overflow-y-auto space-y-3"
          >
            {wpMessages.length === 0 && (
              <div className="h-full flex flex-col items-center justify-center text-center text-white/20 text-xs px-6">
                <MessageCircle size={28} className="mb-2 opacity-30 text-dot-green" />
                No WhatsApp notifications yet. Trigger a booking or schedule flow from the voice console.
              </div>
            )}

            {wpMessages.map((m) => (
              <div
                key={m.id}
                className={clsx('flex flex-col text-xs', m.sender === 'patient' ? 'items-end' : 'items-start')}
              >
                <div
                  className={clsx(
                    'px-3.5 py-2 rounded-2xl max-w-sm leading-relaxed',
                    m.sender === 'patient'
                      ? 'bg-[#005c4b] text-white rounded-tr-sm'
                      : m.sender === 'hospital'
                      ? 'bg-[#1f2c34] text-amber-200 border border-amber-500/30 rounded-tl-sm'
                      : 'bg-[#202c33] text-white/90 rounded-tl-sm'
                  )}
                >
                  {m.sender === 'hospital' && (
                    <div className="text-[10px] uppercase font-mono text-amber-400 mb-0.5">
                      🏥 Hospital Notification
                    </div>
                  )}
                  {m.text}
                </div>
                <span className="text-[10px] text-white/25 mt-0.5 px-1 font-mono">
                  {new Date(m.ts).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}
                </span>
              </div>
            ))}
          </div>
        </div>

        {/* WhatsApp input bar */}
        <div className="flex gap-2 pt-2 border-t border-border">
          <input
            value={wpInput}
            onChange={(e) => setWpInput(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === 'Enter') {
                sendTurn(wpInput, 'whatsapp')
                setWpInput('')
              }
            }}
            placeholder="Reply as patient over WhatsApp (e.g. 'Yes confirm slot')..."
            className="flex-1 bg-surface-3 border border-border rounded-full px-4 py-2 text-xs text-white placeholder-white/30 focus:outline-none focus:border-dot-green"
          />
          <button
            onClick={() => {
              sendTurn(wpInput, 'whatsapp')
              setWpInput('')
            }}
            className="btn-icon !bg-dot-green/20 !border-dot-green/40 !text-dot-green hover:!bg-dot-green/30"
          >
            <Send size={13} />
          </button>
        </div>
      </div>
    </div>
  )
}
