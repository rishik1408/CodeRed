import { useCallback, useEffect, useRef, useState } from 'react'
import { wsUrl } from '../lib/api'

export type LiveConnectionState = 'disconnected' | 'connecting' | 'ready' | 'live' | 'error'

interface LiveCallbacks {
  ttsEnabled?: boolean
  onInputTranscript?: (text: string, finished: boolean) => void
  onInputTranscriptCorrected?: (payload: { turn_seq?: number; text?: string; previous_text?: string }) => void
  onOutputTranscript?: (text: string, finished: boolean) => void
  onTurnComplete?: (payload: {
    turn_seq?: number
    input_text?: string
    output_text?: string
    latency_ms?: number
    journey?: Record<string, unknown>
  }) => void
  onToolEvent?: (payload: Record<string, unknown>) => void
  onEscalation?: (payload: Record<string, unknown>) => void
  onEscalationUpdated?: (payload: Record<string, unknown>) => void
  onJourneyUpdate?: (journey: Record<string, unknown>) => void
  onRtcIncomingCall?: (payload: { journey_id?: string; staff_name?: string }) => void
  onRtcCallEnded?: () => void
  onInterrupted?: () => void
  onError?: (err: string) => void
}

/**
 * Foreground-Voice Isolation Capture Processor:
 * - Resamples input to 16kHz Int16 mono in 40ms frames (640 samples).
 * - Maintains a 120ms (3-frame) pre-roll ring so the first syllable is never clipped.
 * - Uses dual-threshold adaptive gating anchored to BOTH ambient noiseFloor AND
 *   the foreground speaker's recent peak RMS so distant background chatter never
 *   opens the gate or triggers Gemini.
 * - Preserves 220ms hangover tail and follows with clean digital zeros so server
 *   VAD detects end-of-speech almost instantaneously without choppy ASR or stream resets.
 */
const CAPTURE_WORKLET_CODE = `
class CoveCaptureProcessor extends AudioWorkletProcessor {
  constructor() {
    super();
    this._targetRate = 16000;
    this._ratio = sampleRate / this._targetRate;
    this._srcPos = 0;
    this._chunkSize = 640; // 40ms @ 16kHz
    this._out = new Int16Array(this._chunkSize);
    this._outIdx = 0;
    this._energySq = 0;
    this._noiseFloor = 0.008;
    this._primaryPeakRms = 0.055;
    this._gateOpen = false;
    this._loudStreak = 0;
    this._hangoverFrames = 0;
    this._silenceTailCount = 0;
    this._keepaliveCount = 0;
    this._preRoll = []; // up to 3 previous frames (120ms)
    this._aiSpeaking = false;
    this.port.onmessage = (ev) => {
      if (ev.data && ev.data.type === 'ai_speaking') {
        this._aiSpeaking = Boolean(ev.data.active);
      }
    };
  }

  _pushPreRoll(bufCopy) {
    this._preRoll.push(bufCopy);
    if (this._preRoll.length > 3) this._preRoll.shift();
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

        // Higher threshold while AI speaker plays so speaker echo never triggers fake foreign-script noise;
        // sensitive foreground gate while AI is quiet so main speaker never gets clipped.
        const noiseAnchor = Math.max(this._aiSpeaking ? 0.052 : 0.014, this._noiseFloor * 2.6);
        const speakerAnchor = Math.min(0.032, this._primaryPeakRms * 0.22);
        const openThresh = this._aiSpeaking ? Math.max(0.052, noiseAnchor) : Math.min(0.034, Math.max(noiseAnchor, speakerAnchor));
        const sustainThresh = openThresh * 0.4;

        if (!this._gateOpen) {
          if (rms >= openThresh) {
            this._loudStreak++;
            this._pushPreRoll(this._out.buffer.slice(0));
            if (this._loudStreak >= 2) {
              this._gateOpen = true;
              this._hangoverFrames = 6; // 240ms hangover preserves soft consonant endings
              this._silenceTailCount = 0;
              this._primaryPeakRms = Math.min(0.14, Math.max(rms, this._primaryPeakRms * 0.85 + rms * 0.15));
              while (this._preRoll.length > 0) {
                const pre = this._preRoll.shift();
                this.port.postMessage({ buffer: pre, rms }, [pre]);
              }
            }
          } else {
            this._loudStreak = 0;
            if (!this._aiSpeaking) {
              this._noiseFloor = this._noiseFloor * 0.94 + rms * 0.06;
            }
            this._primaryPeakRms = Math.max(0.04, this._primaryPeakRms * 0.997);
            this._pushPreRoll(this._out.buffer.slice(0));

            if (this._silenceTailCount > 0) {
              this._silenceTailCount--;
              // Soft attenuation instead of harsh zero click
              for (let k = 0; k < this._chunkSize; k++) this._out[k] = (this._out[k] * 0.02) | 0;
              const sil = this._out.buffer.slice(0);
              this.port.postMessage({ buffer: sil, rms: 0, silence: true }, [sil]);
            } else {
              this._keepaliveCount++;
              if (this._keepaliveCount >= 12) {
                this._keepaliveCount = 0;
                this._out.fill(0);
                const sil = this._out.buffer.slice(0);
                this.port.postMessage({ buffer: sil, rms: 0, silence: true }, [sil]);
              }
            }
          }
        } else {
          if (rms >= sustainThresh) {
            this._hangoverFrames = 6;
            if (rms > this._primaryPeakRms) {
              this._primaryPeakRms = Math.min(0.14, this._primaryPeakRms * 0.7 + rms * 0.3);
            } else {
              this._primaryPeakRms = Math.max(0.045, this._primaryPeakRms * 0.995 + rms * 0.005);
            }
            const buf = this._out.buffer.slice(0);
            this.port.postMessage({ buffer: buf, rms }, [buf]);
          } else if (this._hangoverFrames > 0) {
            this._hangoverFrames--;
            const buf = this._out.buffer.slice(0);
            this.port.postMessage({ buffer: buf, rms }, [buf]);
          } else {
            this._gateOpen = false;
            this._loudStreak = 0;
            this._silenceTailCount = 5; // 200ms soft-attenuated tail triggers 80ms Gemini VAD cleanly
            for (let k = 0; k < this._chunkSize; k++) this._out[k] = (this._out[k] * 0.02) | 0;
            const sil = this._out.buffer.slice(0);
            this.port.postMessage({ buffer: sil, rms: 0, silence: true }, [sil]);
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
  const workletsLoadedRef = useRef(false)
  const streamRef = useRef<MediaStream | null>(null)
  const captureNodeRef = useRef<AudioWorkletNode | null>(null)
  const playerNodeRef = useRef<AudioWorkletNode | null>(null)
  const captureNodesToDisconnectRef = useRef<AudioNode[]>([])
  const keepaliveTimerRef = useRef<ReturnType<typeof setInterval> | null>(null)
  const warmedMetaRef = useRef<{ journeyId: string; language: string; voiceName: string } | null>(null)
  const connectInFlightRef = useRef<{ key: string; promise: Promise<boolean> } | null>(null)
  const epochRef = useRef(0)
  const isMicActiveRef = useRef(false)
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

  const detachMicOnly = useCallback(() => {
    isMicActiveRef.current = false
    setIsMicStreaming(false)
    setMicEnergy(0)
    for (const node of captureNodesToDisconnectRef.current) {
      try {
        node.disconnect()
      } catch {}
    }
    captureNodesToDisconnectRef.current = []
    captureNodeRef.current = null
    if (streamRef.current) {
      streamRef.current.getTracks().forEach((t) => t.stop())
      streamRef.current = null
    }
  }, [])

  const stopLiveSession = useCallback(() => {
    epochRef.current += 1
    connectInFlightRef.current = null
    if (keepaliveTimerRef.current) {
      clearInterval(keepaliveTimerRef.current)
      keepaliveTimerRef.current = null
    }
    detachMicOnly()
    if (wsRef.current) {
      const oldWs = wsRef.current
      wsRef.current = null
      try {
        oldWs.onopen = null
        oldWs.onmessage = null
        oldWs.onerror = null
        oldWs.onclose = null
        oldWs.close()
      } catch {}
    }
    try {
      playerNodeRef.current?.port.postMessage({ type: 'clear' })
      playerNodeRef.current?.disconnect()
    } catch {}
    playerNodeRef.current = null
    if (audioCtxRef.current) {
      audioCtxRef.current.close().catch(() => {})
      audioCtxRef.current = null
    }
    workletsLoadedRef.current = false
    warmedMetaRef.current = null
    mutedRef.current = false
    setIsAiSpeaking(false)
    setConnectionState('disconnected')
  }, [detachMicOnly])

  const ensureAudioEngine = useCallback(async (): Promise<AudioContext> => {
    let ctx = audioCtxRef.current
    if (!ctx || ctx.state === 'closed') {
      const AudioCtx =
        window.AudioContext ||
        (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext
      ctx = new AudioCtx()
      audioCtxRef.current = ctx
      workletsLoadedRef.current = false
    }
    if (ctx.state === 'suspended') {
      await ctx.resume().catch(() => {})
    }
    if (!workletsLoadedRef.current) {
      const captureUrl = URL.createObjectURL(
        new Blob([CAPTURE_WORKLET_CODE], { type: 'application/javascript' })
      )
      const playerUrl = URL.createObjectURL(
        new Blob([PLAYER_WORKLET_CODE], { type: 'application/javascript' })
      )
      try {
        await Promise.all([
          ctx.audioWorklet.addModule(captureUrl),
          ctx.audioWorklet.addModule(playerUrl),
        ])
        workletsLoadedRef.current = true
      } finally {
        URL.revokeObjectURL(captureUrl)
        URL.revokeObjectURL(playerUrl)
      }
    }
    if (!playerNodeRef.current) {
      const playerNode = new AudioWorkletNode(ctx, 'cove-live-player')
      playerNode.connect(ctx.destination)
      playerNode.port.onmessage = (ev) => {
        if (ev.data?.type === 'state') {
          const active = Boolean(ev.data.playing)
          setIsAiSpeaking(active)
          captureNodeRef.current?.port.postMessage({ type: 'ai_speaking', active })
        }
      }
      playerNodeRef.current = playerNode
    }
    return ctx
  }, [])

  const openWsConnection = useCallback(
    async ({
      journeyId,
      language = 'auto',
      voiceName = 'Aoede',
      asStandby = false,
    }: {
      journeyId: string
      language?: string
      voiceName?: string
      asStandby?: boolean
    }): Promise<boolean> => {
      const sessionKey = `${journeyId}|${language}|${voiceName}`

      // 1. Reuse existing hot WebSocket if matching session is already open!
      const curMeta = warmedMetaRef.current
      if (
        wsRef.current &&
        wsRef.current.readyState === WebSocket.OPEN &&
        curMeta &&
        `${curMeta.journeyId}|${curMeta.language}|${curMeta.voiceName}` === sessionKey
      ) {
        return true
      }

      // 2. Coalesce concurrent connect attempts for the exact same session (prevents double WS!)
      if (connectInFlightRef.current && connectInFlightRef.current.key === sessionKey) {
        return await connectInFlightRef.current.promise
      }

      const myEpoch = ++epochRef.current
      if (keepaliveTimerRef.current) {
        clearInterval(keepaliveTimerRef.current)
        keepaliveTimerRef.current = null
      }
      if (wsRef.current) {
        const oldWs = wsRef.current
        wsRef.current = null
        try {
          oldWs.onopen = null
          oldWs.onmessage = null
          oldWs.onerror = null
          oldWs.onclose = null
          oldWs.close()
        } catch {}
      }

      warmedMetaRef.current = { journeyId, language, voiceName }
      if (!asStandby) {
        setConnectionState('connecting')
      }

      const q = new URLSearchParams({ language, voice: voiceName })
      const ws = new WebSocket(wsUrl(`/ws/live/${journeyId}?${q.toString()}`))
      ws.binaryType = 'arraybuffer'
      wsRef.current = ws

      const connectPromise = new Promise<boolean>((resolve) => {
        let settled = false
        const finish = (ok: boolean) => {
          if (connectInFlightRef.current?.key === sessionKey) {
            connectInFlightRef.current = null
          }
          if (!settled) {
            settled = true
            clearTimeout(timeout)
            resolve(ok)
          }
        }
        const timeout = setTimeout(() => {
          if (!asStandby && myEpoch === epochRef.current) {
            setLiveError('Timed out connecting to Asha Live session.')
            setConnectionState('error')
          }
          finish(false)
        }, 12000)

        ws.onmessage = (ev) => {
          if (myEpoch !== epochRef.current || wsRef.current !== ws) {
            try {
              ws.close()
            } catch {}
            return
          }
          if (ev.data instanceof ArrayBuffer) {
            if (ttsEnabledRef.current && playerNodeRef.current) {
              if (audioCtxRef.current?.state === 'suspended') {
                void audioCtxRef.current.resume().catch(() => {})
              }
              const copy = ev.data.slice(0)
              playerNodeRef.current.port.postMessage({ type: 'enqueue', pcm: copy }, [copy])
            }
            return
          }
          try {
            const msg = JSON.parse(String(ev.data))
            if (msg.type === 'live_ready') {
              if (msg.payload?.voice_name) setActiveVoice(msg.payload.voice_name)
              setConnectionState(isMicActiveRef.current ? 'live' : 'ready')
              if (!keepaliveTimerRef.current) {
                keepaliveTimerRef.current = setInterval(() => {
                  if (ws.readyState === WebSocket.OPEN) {
                    ws.send(JSON.stringify({ type: 'ping' }))
                  }
                }, 20000)
              }
              finish(true)
            } else if (msg.type === 'interrupted') {
              clearPlayback()
              cbRef.current.onInterrupted?.()
            } else if (msg.type === 'input_transcript') {
              cbRef.current.onInputTranscript?.(msg.text || '', Boolean(msg.finished))
            } else if (msg.type === 'input_transcript_corrected') {
              cbRef.current.onInputTranscriptCorrected?.(msg.payload || {})
            } else if (msg.type === 'output_transcript') {
              cbRef.current.onOutputTranscript?.(msg.text || '', Boolean(msg.finished))
            } else if (msg.type === 'turn_complete') {
              cbRef.current.onTurnComplete?.(msg.payload || {})
            } else if (msg.type === 'tool_event') {
              cbRef.current.onToolEvent?.(msg.payload || {})
            } else if (msg.type === 'escalation_alert') {
              cbRef.current.onEscalation?.(msg.payload || {})
            } else if (msg.type === 'escalation_updated') {
              cbRef.current.onEscalationUpdated?.(msg.payload || {})
            } else if (msg.type === 'journey_update') {
              cbRef.current.onJourneyUpdate?.(msg.payload || {})
            } else if (msg.type === 'rtc_incoming_call') {
              cbRef.current.onRtcIncomingCall?.(msg.payload || {})
            } else if (msg.type === 'rtc_call_ended') {
              cbRef.current.onRtcCallEnded?.()
            } else if (msg.type === 'live_error') {
              const errStr = msg.error || 'Asha Live error'
              if (!asStandby) {
                setLiveError(errStr)
                setConnectionState('error')
                cbRef.current.onError?.(errStr)
              }
              finish(false)
            }
          } catch {}
        }

        ws.onerror = () => {
          if (myEpoch !== epochRef.current) {
            finish(false)
            return
          }
          if (!asStandby) setLiveError('Asha Live WebSocket connection failed.')
          finish(false)
        }

        ws.onclose = () => {
          if (keepaliveTimerRef.current && wsRef.current === ws) {
            clearInterval(keepaliveTimerRef.current)
            keepaliveTimerRef.current = null
          }
          finish(false)
          if (wsRef.current === ws) {
            wsRef.current = null
            detachMicOnly()
            setConnectionState('disconnected')
          }
        }
      })

      connectInFlightRef.current = { key: sessionKey, promise: connectPromise }
      return await connectPromise
    },
    [clearPlayback, detachMicOnly]
  )

  /** Pre-open Gemini Live WebSocket right when portal opens so Tap-to-Speak is 0ms instant! */
  const prewarmSession = useCallback(
    async (opts: { journeyId: string; language?: string; voiceName?: string }) => {
      if (!opts.journeyId || opts.journeyId.startsWith('JRN-2026') || opts.journeyId.startsWith('JRN-LOCAL')) {
        return false
      }
      return await openWsConnection({ ...opts, asStandby: true })
    },
    [openWsConnection]
  )

  const pauseMic = useCallback(() => {
    detachMicOnly()
    if (wsRef.current && wsRef.current.readyState === WebSocket.OPEN) {
      setConnectionState('ready')
    } else {
      setConnectionState('disconnected')
    }
  }, [detachMicOnly])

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
      setLiveError(null)

      try {
        if (!navigator.mediaDevices?.getUserMedia) {
          throw new Error('Microphone access requires HTTPS or localhost in this browser.')
        }

        // Run mic permission, AudioContext worklets, AND Gemini Live WS handshake IN PARALLEL!
        // If already pre-warmed, openWsConnection returns immediately in 0ms!
        const [stream, ctx, wsOk] = await Promise.all([
          navigator.mediaDevices.getUserMedia({
            audio: {
              echoCancellation: true,
              noiseSuppression: true,
              autoGainControl: true,
              channelCount: 1,
            },
          }),
          ensureAudioEngine(),
          openWsConnection({ journeyId, language, voiceName, asStandby: false }),
        ])

        if (!wsOk || !wsRef.current || wsRef.current.readyState !== WebSocket.OPEN) {
          stream.getTracks().forEach((t) => t.stop())
          return false
        }

        if (ctx.state === 'suspended') {
          await ctx.resume()
        }

        detachMicOnly()
        streamRef.current = stream

        const source = ctx.createMediaStreamSource(stream)
        // Gentle sub-bass rumble filter only (85Hz) so all high-frequency English consonants stay crystal clear
        const highpass = ctx.createBiquadFilter()
        highpass.type = 'highpass'
        highpass.frequency.value = 85
        highpass.Q.value = 0.7

        const captureNode = new AudioWorkletNode(ctx, 'cove-live-capture')
        const silentSink = ctx.createGain()
        silentSink.gain.value = 0

        source.connect(highpass)
        highpass.connect(captureNode)
        captureNode.connect(silentSink)
        silentSink.connect(ctx.destination)

        captureNodesToDisconnectRef.current = [source, highpass, captureNode, silentSink]
        captureNodeRef.current = captureNode

        const activeWs = wsRef.current
        let lastEmittedRms = -1
        captureNode.port.onmessage = (ev) => {
          const data = ev.data as { buffer?: ArrayBuffer; rms?: number; silence?: boolean } | undefined
          if (!data) return
          const now = performance.now()
          if (typeof data.rms === 'number' && now - lastRmsUiRef.current >= 200) {
            lastRmsUiRef.current = now
            const nextRms = mutedRef.current || data.rms < 0.025 ? 0 : Math.round(data.rms * 20) / 20
            if (nextRms !== lastEmittedRms) {
              lastEmittedRms = nextRms
              setMicEnergy(nextRms)
            }
          }
          if (!mutedRef.current && data.buffer && activeWs.readyState === WebSocket.OPEN) {
            activeWs.send(data.buffer)
          }
        }

        isMicActiveRef.current = true
        setIsMicStreaming(true)
        setConnectionState('live')
        return true
      } catch (err) {
        const msg = err instanceof Error ? err.message : 'Unable to start Asha Live session.'
        setLiveError(msg)
        detachMicOnly()
        return false
      }
    },
    [detachMicOnly, ensureAudioEngine, openWsConnection]
  )

  const sendLiveText = useCallback((text: string): boolean => {
    const cleaned = text.trim()
    if (!cleaned || !wsRef.current || wsRef.current.readyState !== WebSocket.OPEN) {
      return false
    }
    if (audioCtxRef.current?.state === 'suspended') {
      void audioCtxRef.current.resume().catch(() => {})
    }
    wsRef.current.send(JSON.stringify({ type: 'text', text: cleaned }))
    return true
  }, [])

  const syncContext = useCallback((text: string) => {
    const cleaned = text.trim()
    if (!cleaned || !wsRef.current || wsRef.current.readyState !== WebSocket.OPEN) {
      return
    }
    wsRef.current.send(JSON.stringify({ type: 'sync_context', text: cleaned }))
  }, [])

  const refreshStandby = useCallback(
    async (opts: { journeyId: string; language?: string; voiceName?: string }) => {
      if (isMicActiveRef.current || connectInFlightRef.current) return
      if (wsRef.current) {
        const oldWs = wsRef.current
        wsRef.current = null
        warmedMetaRef.current = null
        try {
          oldWs.onopen = null
          oldWs.onmessage = null
          oldWs.onerror = null
          oldWs.onclose = null
          oldWs.close()
        } catch {}
      }
      await prewarmSession(opts)
    },
    [prewarmSession]
  )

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
    isLiveWarmed: connectionState === 'ready' || connectionState === 'live',
    isMicStreaming,
    isAiSpeaking,
    micEnergy,
    liveError,
    activeVoice,
    clearLiveError: () => setLiveError(null),
    prewarmSession,
    startLiveSession,
    pauseMic,
    stopLiveSession,
    sendLiveText,
    syncContext,
    refreshStandby,
    interruptLive,
    setMicMuted,
  }
}
