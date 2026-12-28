import { useCallback, useEffect, useRef, useState } from 'react'
import { wsUrl } from '../lib/api'

export type LiveConnectionState = 'disconnected' | 'connecting' | 'live' | 'error'

interface LiveCallbacks {
  ttsEnabled?: boolean
  onInputTranscript?: (text: string, finished: boolean) => void
  onOutputTranscript?: (text: string, finished: boolean) => void
  onTurnComplete?: (payload: {
    input_text?: string
    output_text?: string
    latency_ms?: number
    journey?: Record<string, unknown>
  }) => void
  onToolEvent?: (payload: Record<string, unknown>) => void
  onEscalation?: (payload: Record<string, unknown>) => void
  onJourneyUpdate?: (journey: Record<string, unknown>) => void
  onInterrupted?: () => void
  onError?: (err: string) => void
}

const CAPTURE_WORKLET_CODE = `
class CoveCaptureProcessor extends AudioWorkletProcessor {
  constructor() {
    super();
    this._targetRate = 16000;
    this._ratio = sampleRate / this._targetRate;
    this._srcPos = 0;
    this._chunkSize = 640; // 40ms @ 16kHz (25 packets/s — ultra-low WS overhead)
    this._out = new Int16Array(this._chunkSize);
    this._outIdx = 0;
    this._energySq = 0;
    this._noiseFloor = 0.008;
    this._wasSpeaking = false;
    this._speechFrames = 0;
    this._silenceMs = 0;
    this._keepaliveCount = 0;
  }

  process(inputs) {
    const input = inputs[0];
    if (!input || !input[0] || input[0].length === 0) return true;
    const ch = input[0];
    const len = ch.length;
    while (this._srcPos < len) {
      const idx = Math.floor(this._srcPos);
      const frac = this._srcPos - idx;
      const s0 = ch[idx];
      const s1 = idx + 1 < len ? ch[idx + 1] : s0;
      const sample = s0 + (s1 - s0) * frac;
      const clamped = Math.max(-1, Math.min(1, sample));
      this._out[this._outIdx++] = clamped < 0 ? clamped * 0x8000 : clamped * 0x7fff;
      this._energySq += clamped * clamped;
      this._srcPos += this._ratio;

      if (this._outIdx >= this._chunkSize) {
        const rms = Math.sqrt(this._energySq / this._chunkSize);
        const thresh = Math.min(0.045, Math.max(0.012, this._noiseFloor * 2.4));

        if (rms >= thresh) {
          this._speechFrames++;
          this._silenceMs = 0;
          if (this._speechFrames >= 2) {
            this._wasSpeaking = true;
          }
          const buf = this._out.buffer.slice(0);
          this.port.postMessage({ buffer: buf, rms }, [buf]);
        } else {
          this._noiseFloor = this._noiseFloor * 0.94 + rms * 0.06;
          this._silenceMs += 40;
          if (this._wasSpeaking && this._silenceMs <= 280) {
            // Send a brief zeroed tail during initial pause, then flush end-of-turn immediately at 280ms
            this._out.fill(0);
            const buf = this._out.buffer.slice(0);
            this.port.postMessage({ buffer: buf, rms }, [buf]);
          } else if (this._wasSpeaking && this._silenceMs > 280) {
            this._wasSpeaking = false;
            this._speechFrames = 0;
            this.port.postMessage({ speechEnd: true, rms });
          } else {
            // Suppressed background hiss; emit periodic RMS / light keepalive every ~480ms
            this._keepaliveCount++;
            if (this._keepaliveCount >= 12) {
              this._keepaliveCount = 0;
              this._out.fill(0);
              const buf = this._out.buffer.slice(0);
              this.port.postMessage({ buffer: buf, rms, silence: true }, [buf]);
            }
          }
        }
        this._outIdx = 0;
        this._energySq = 0;
      }
    }
    this._srcPos -= len;
    return true;
  }
}
registerProcessor('cove-live-capture', CoveCaptureProcessor);
`

const PLAYER_WORKLET_CODE = `
class CovePlayerProcessor extends AudioWorkletProcessor {
  constructor() {
    super();
    this._inRate = 24000;
    this._step = this._inRate / sampleRate;
    this._capacity = 24000 * 16; // 16s jitter ring buffer
    this._ring = new Float32Array(this._capacity);
    this._writeIdx = 0;
    this._readPos = 0;
    this._available = 0;
    this._playing = false;
    this._silentFrames = 0;

    this.port.onmessage = (ev) => {
      const msg = ev.data;
      if (msg && msg.type === 'clear') {
        this._writeIdx = 0;
        this._readPos = 0;
        this._available = 0;
        this._silentFrames = 0;
        if (this._playing) {
          this._playing = false;
          this.port.postMessage({ type: 'state', playing: false });
        }
        return;
      }
      if (msg && msg.type === 'enqueue' && msg.pcm) {
        const int16 = new Int16Array(msg.pcm);
        for (let i = 0; i < int16.length; i++) {
          if (this._available >= this._capacity) {
            this._readPos = (this._readPos + 1) % this._capacity;
            this._available--;
          }
          this._ring[this._writeIdx] = int16[i] / 32768;
          this._writeIdx = (this._writeIdx + 1) % this._capacity;
          this._available++;
        }
        if (!this._playing && this._available > 0) {
          this._playing = true;
          this._silentFrames = 0;
          this.port.postMessage({ type: 'state', playing: true });
        }
      }
    };
  }

  process(_inputs, outputs) {
    const out = outputs[0]?.[0];
    if (!out) return true;
    const n = out.length;

    if (this._available <= 1) {
      out.fill(0);
      if (this._playing) {
        this._silentFrames++;
        // Report finished only after a brief jitter cushion (~140ms)
        if (this._silentFrames > Math.ceil((sampleRate * 0.14) / n)) {
          this._playing = false;
          this.port.postMessage({ type: 'state', playing: false });
        }
      }
      return true;
    }

    this._silentFrames = 0;
    for (let i = 0; i < n; i++) {
      if (this._available <= 1) {
        out[i] = 0;
        continue;
      }
      const idx0 = Math.floor(this._readPos) % this._capacity;
      const idx1 = (idx0 + 1) % this._capacity;
      const frac = this._readPos - Math.floor(this._readPos);
      const s0 = this._ring[idx0];
      const s1 = this._ring[idx1];
      out[i] = s0 + (s1 - s0) * frac;
      this._readPos += this._step;
      const consumed = Math.floor(this._readPos) - idx0;
      const wrappedConsumed = consumed >= 0 ? consumed : consumed + this._capacity;
      if (wrappedConsumed > 0) {
        this._available = Math.max(0, this._available - wrappedConsumed);
      }
      if (this._readPos >= this._capacity) {
        this._readPos -= this._capacity;
      }
    }
    return true;
  }
}
registerProcessor('cove-live-player', CovePlayerProcessor);
`

export function useGeminiLive(callbacks: LiveCallbacks) {
  const [connectionState, setConnectionState] = useState<LiveConnectionState>('disconnected')
  const [isMicStreaming, setIsMicStreaming] = useState(false)
  const [isAiSpeaking, setIsAiSpeaking] = useState(false)
  const [micEnergy, setMicEnergy] = useState(0)
  const [liveError, setLiveError] = useState<string | null>(null)
  const [activeVoice, setActiveVoice] = useState<string>('Aoede')

  const wsRef = useRef<WebSocket | null>(null)
  const audioCtxRef = useRef<AudioContext | null>(null)
  const streamRef = useRef<MediaStream | null>(null)
  const captureNodeRef = useRef<AudioWorkletNode | null>(null)
  const playerNodeRef = useRef<AudioWorkletNode | null>(null)
  const captureGainRef = useRef<GainNode | null>(null)
  const mutedRef = useRef(false)
  const ttsEnabledRef = useRef(callbacks.ttsEnabled !== false)
  const lastRmsUiRef = useRef(0)

  const cbRef = useRef(callbacks)
  useEffect(() => {
    cbRef.current = callbacks
    ttsEnabledRef.current = callbacks.ttsEnabled !== false
    if (callbacks.ttsEnabled === false) {
      playerNodeRef.current?.port.postMessage({ type: 'clear' })
    }
  }, [callbacks])

  const clearPlayback = useCallback(() => {
    playerNodeRef.current?.port.postMessage({ type: 'clear' })
    setIsAiSpeaking(false)
  }, [])

  const stopLiveSession = useCallback(() => {
    if (wsRef.current) {
      try {
        wsRef.current.close()
      } catch {}
      wsRef.current = null
    }
    try {
      captureNodeRef.current?.disconnect()
    } catch {}
    captureNodeRef.current = null
    try {
      captureGainRef.current?.disconnect()
    } catch {}
    captureGainRef.current = null
    try {
      playerNodeRef.current?.port.postMessage({ type: 'clear' })
      playerNodeRef.current?.disconnect()
    } catch {}
    playerNodeRef.current = null
    if (streamRef.current) {
      streamRef.current.getTracks().forEach((t) => t.stop())
      streamRef.current = null
    }
    if (audioCtxRef.current) {
      audioCtxRef.current.close().catch(() => {})
      audioCtxRef.current = null
    }
    mutedRef.current = false
    setIsMicStreaming(false)
    setIsAiSpeaking(false)
    setMicEnergy(0)
    setConnectionState('disconnected')
  }, [])

  const startLiveSession = useCallback(
    async ({
      journeyId,
      language = 'auto',
      voiceName = 'Aoede',
    }: {
      journeyId: string
      language?: string
      voiceName?: string
    }): Promise<boolean> => {
      stopLiveSession()
      setLiveError(null)
      setConnectionState('connecting')

      try {
        if (!navigator.mediaDevices?.getUserMedia) {
          throw new Error('Microphone access requires HTTPS or localhost in this browser.')
        }
        const stream = await navigator.mediaDevices.getUserMedia({
          audio: {
            echoCancellation: true,
            noiseSuppression: true,
            autoGainControl: true,
            channelCount: 1,
          },
        })
        streamRef.current = stream

        const AudioCtx =
          window.AudioContext ||
          (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext
        const ctx = new AudioCtx()
        audioCtxRef.current = ctx
        if (ctx.state === 'suspended') {
          await ctx.resume()
        }

        const captureUrl = URL.createObjectURL(
          new Blob([CAPTURE_WORKLET_CODE], { type: 'application/javascript' })
        )
        const playerUrl = URL.createObjectURL(
          new Blob([PLAYER_WORKLET_CODE], { type: 'application/javascript' })
        )
        try {
          await ctx.audioWorklet.addModule(captureUrl)
          await ctx.audioWorklet.addModule(playerUrl)
        } finally {
          URL.revokeObjectURL(captureUrl)
          URL.revokeObjectURL(playerUrl)
        }

        const playerNode = new AudioWorkletNode(ctx, 'cove-live-player')
        playerNode.connect(ctx.destination)
        playerNode.port.onmessage = (ev) => {
          if (ev.data?.type === 'state') {
            setIsAiSpeaking(Boolean(ev.data.playing))
          }
        }
        playerNodeRef.current = playerNode

        const source = ctx.createMediaStreamSource(stream)
        const captureNode = new AudioWorkletNode(ctx, 'cove-live-capture')
        const silentSink = ctx.createGain()
        silentSink.gain.value = 0
        source.connect(captureNode)
        captureNode.connect(silentSink)
        silentSink.connect(ctx.destination)
        captureNodeRef.current = captureNode
        captureGainRef.current = silentSink

        const q = new URLSearchParams({ language, voice: voiceName })
        const ws = new WebSocket(wsUrl(`/ws/live/${journeyId}?${q.toString()}`))
        ws.binaryType = 'arraybuffer'
        wsRef.current = ws

        captureNode.port.onmessage = (ev) => {
          const data = ev.data as { buffer?: ArrayBuffer; rms?: number; speechEnd?: boolean; silence?: boolean } | undefined
          if (!data) return
          const now = performance.now()
          if (typeof data.rms === 'number' && now - lastRmsUiRef.current >= 70) {
            lastRmsUiRef.current = now
            setMicEnergy(mutedRef.current ? 0 : data.rms)
          }
          if (mutedRef.current || ws.readyState !== WebSocket.OPEN) return
          if (data.speechEnd) {
            ws.send(JSON.stringify({ type: 'audio_end' }))
            return
          }
          if (data.buffer) {
            ws.send(data.buffer)
          }
        }

        return await new Promise<boolean>((resolve) => {
          let settled = false
          const timeout = setTimeout(() => {
            if (!settled) {
              settled = true
              setLiveError('Timed out connecting to Gemini Live session.')
              stopLiveSession()
              resolve(false)
            }
          }, 12000)

          ws.onmessage = (ev) => {
            if (ev.data instanceof ArrayBuffer) {
              if (ttsEnabledRef.current && playerNodeRef.current) {
                const copy = ev.data.slice(0)
                playerNodeRef.current.port.postMessage({ type: 'enqueue', pcm: copy }, [copy])
              }
              return
            }
            try {
              const msg = JSON.parse(String(ev.data))
              if (msg.type === 'live_ready') {
                setConnectionState('live')
                setIsMicStreaming(true)
                if (msg.payload?.voice_name) setActiveVoice(msg.payload.voice_name)
                if (!settled) {
                  settled = true
                  clearTimeout(timeout)
                  resolve(true)
                }
              } else if (msg.type === 'interrupted') {
                clearPlayback()
                cbRef.current.onInterrupted?.()
              } else if (msg.type === 'input_transcript') {
                cbRef.current.onInputTranscript?.(msg.text || '', Boolean(msg.finished))
              } else if (msg.type === 'output_transcript') {
                cbRef.current.onOutputTranscript?.(msg.text || '', Boolean(msg.finished))
              } else if (msg.type === 'turn_complete') {
                cbRef.current.onTurnComplete?.(msg.payload || {})
              } else if (msg.type === 'tool_event') {
                cbRef.current.onToolEvent?.(msg.payload || {})
              } else if (msg.type === 'escalation_alert') {
                cbRef.current.onEscalation?.(msg.payload || {})
              } else if (msg.type === 'journey_update') {
                cbRef.current.onJourneyUpdate?.(msg.payload || {})
              } else if (msg.type === 'live_error') {
                const errStr = msg.error || 'Gemini Live error'
                setLiveError(errStr)
                setConnectionState('error')
                cbRef.current.onError?.(errStr)
                if (!settled) {
                  settled = true
                  clearTimeout(timeout)
                  stopLiveSession()
                  resolve(false)
                }
              }
            } catch {}
          }

          ws.onerror = () => {
            if (!settled) {
              settled = true
              clearTimeout(timeout)
              setLiveError('Gemini Live WebSocket connection failed.')
              stopLiveSession()
              resolve(false)
            }
          }

          ws.onclose = () => {
            if (!settled) {
              settled = true
              clearTimeout(timeout)
              stopLiveSession()
              resolve(false)
            } else {
              stopLiveSession()
            }
          }
        })
      } catch (err) {
        const msg = err instanceof Error ? err.message : 'Unable to start Gemini Live session.'
        setLiveError(msg)
        stopLiveSession()
        return false
      }
    },
    [clearPlayback, stopLiveSession]
  )

  const sendLiveText = useCallback((text: string): boolean => {
    const cleaned = text.trim()
    if (!cleaned || !wsRef.current || wsRef.current.readyState !== WebSocket.OPEN) {
      return false
    }
    wsRef.current.send(JSON.stringify({ type: 'text', text: cleaned }))
    return true
  }, [])

  const interruptLive = useCallback(() => {
    clearPlayback()
    if (wsRef.current && wsRef.current.readyState === WebSocket.OPEN) {
      wsRef.current.send(JSON.stringify({ type: 'interrupt' }))
    }
  }, [clearPlayback])

  const setMicMuted = useCallback((mute: boolean) => {
    mutedRef.current = mute
    setIsMicStreaming(!mute)
    if (mute) setMicEnergy(0)
  }, [])

  useEffect(() => stopLiveSession, [stopLiveSession])

  return {
    connectionState,
    isLiveConnected: connectionState === 'live',
    isMicStreaming,
    isAiSpeaking,
    micEnergy,
    liveError,
    activeVoice,
    clearLiveError: () => setLiveError(null),
    startLiveSession,
    stopLiveSession,
    sendLiveText,
    interruptLive,
    setMicMuted,
  }
}
