import { useCallback, useEffect, useRef, useState } from 'react'
import { api, wsUrl } from '../lib/api'

export type RtcCallState = 'idle' | 'calling' | 'connecting' | 'connected' | 'error'

interface UseWebRtcCallReturn {
  callState: RtcCallState
  activeJourneyId: string | null
  isMuted: boolean
  errorMsg: string | null
  startCall: (journeyId: string, staffName?: string) => Promise<void>
  answerCall: (journeyId: string) => Promise<void>
  endCall: () => void
  toggleMute: () => void
}

const DEFAULT_ICE_SERVERS: RTCIceServer[] = [
  {
    urls: [
      'stun:stun.l.google.com:19302',
      'stun:stun1.l.google.com:19302',
      'stun:stun2.l.google.com:19302',
      'stun:stun.cloudflare.com:3478',
    ],
  },
]

function int16ToBase64(buf: ArrayBuffer): string {
  const bytes = new Uint8Array(buf)
  let bin = ''
  for (let i = 0; i < bytes.length; i++) {
    bin += String.fromCharCode(bytes[i])
  }
  return btoa(bin)
}

function base64ToFloat32(b64: string): Float32Array {
  const bin = atob(b64)
  const len = bin.length
  const bytes = new Uint8Array(len)
  for (let i = 0; i < len; i++) {
    bytes[i] = bin.charCodeAt(i)
  }
  const int16 = new Int16Array(bytes.buffer)
  const out = new Float32Array(int16.length)
  for (let i = 0; i < int16.length; i++) {
    out[i] = int16[i] / 32768
  }
  return out
}

export function useWebRtcCall(role: 'staff' | 'patient'): UseWebRtcCallReturn {
  const [callState, setCallState] = useState<RtcCallState>('idle')
  const [activeJourneyId, setActiveJourneyId] = useState<string | null>(null)
  const [isMuted, setIsMuted] = useState(false)
  const [errorMsg, setErrorMsg] = useState<string | null>(null)

  const pcRef = useRef<RTCPeerConnection | null>(null)
  const wsRef = useRef<WebSocket | null>(null)
  const localStreamRef = useRef<MediaStream | null>(null)
  const audioElRef = useRef<HTMLAudioElement | null>(null)
  const pendingCandidatesRef = useRef<RTCIceCandidateInit[]>([])
  const keepaliveTimerRef = useRef<ReturnType<typeof setInterval> | null>(null)
  const disconnectTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null)
  const epochRef = useRef(0)
  const isMutedRef = useRef(false)

  // WebSocket 16kHz PCM fallback relay (activates only if WebRTC ICE fails across symmetric NATs)
  const relayActiveRef = useRef(false)
  const relayCtxRef = useRef<AudioContext | null>(null)
  const relayProcRef = useRef<ScriptProcessorNode | null>(null)
  const relaySrcRef = useRef<MediaStreamAudioSourceNode | null>(null)
  const relayNextPlayRef = useRef(0)

  const stopRelayAudio = useCallback(() => {
    relayActiveRef.current = false
    if (relayProcRef.current) {
      try {
        relayProcRef.current.disconnect()
      } catch {}
      relayProcRef.current = null
    }
    if (relaySrcRef.current) {
      try {
        relaySrcRef.current.disconnect()
      } catch {}
      relaySrcRef.current = null
    }
    if (relayCtxRef.current) {
      relayCtxRef.current.close().catch(() => {})
      relayCtxRef.current = null
    }
    relayNextPlayRef.current = 0
  }, [])

  const startRelayAudio = useCallback((stream: MediaStream, ws: WebSocket) => {
    if (relayActiveRef.current || ws.readyState !== WebSocket.OPEN) return
    try {
      const AudioCtx =
        window.AudioContext ||
        (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext
      const ctx = new AudioCtx({ sampleRate: 16000 })
      if (ctx.state === 'suspended') {
        void ctx.resume().catch(() => {})
      }
      const src = ctx.createMediaStreamSource(stream)
      const proc = ctx.createScriptProcessor(2048, 1, 1)
      const silentGain = ctx.createGain()
      silentGain.gain.value = 0

      proc.onaudioprocess = (ev) => {
        if (!relayActiveRef.current || isMutedRef.current || ws.readyState !== WebSocket.OPEN) return
        const input = ev.inputBuffer.getChannelData(0)
        const pcm = new Int16Array(input.length)
        for (let i = 0; i < input.length; i++) {
          const s = Math.max(-1, Math.min(1, input[i]))
          pcm[i] = s < 0 ? s * 0x8000 : s * 0x7fff
        }
        ws.send(JSON.stringify({ type: 'pcm_audio', payload: { b64: int16ToBase64(pcm.buffer) } }))
      }

      src.connect(proc)
      proc.connect(silentGain)
      silentGain.connect(ctx.destination)

      relayCtxRef.current = ctx
      relaySrcRef.current = src
      relayProcRef.current = proc
      relayActiveRef.current = true
      relayNextPlayRef.current = ctx.currentTime
      setCallState('connected')
    } catch {
      // Fallback couldn't start
    }
  }, [])

  const playRelayChunk = useCallback((b64: string) => {
    const ctx = relayCtxRef.current
    if (!ctx || ctx.state === 'closed') return
    if (ctx.state === 'suspended') {
      void ctx.resume().catch(() => {})
    }
    const floats = base64ToFloat32(b64)
    const buf = ctx.createBuffer(1, floats.length, 16000)
    buf.getChannelData(0).set(floats)
    const src = ctx.createBufferSource()
    src.buffer = buf
    src.connect(ctx.destination)
    const startAt = Math.max(ctx.currentTime, relayNextPlayRef.current)
    src.start(startAt)
    relayNextPlayRef.current = startAt + buf.duration
  }, [])

  const ensureAudioElement = useCallback((): HTMLAudioElement => {
    if (!audioElRef.current) {
      const el = document.createElement('audio')
      el.autoplay = true
      ;(el as HTMLAudioElement & { playsInline?: boolean }).playsInline = true
      el.style.display = 'none'
      document.body.appendChild(el)
      audioElRef.current = el
    }
    return audioElRef.current
  }, [])

  const cleanup = useCallback(() => {
    epochRef.current += 1
    if (keepaliveTimerRef.current) {
      clearInterval(keepaliveTimerRef.current)
      keepaliveTimerRef.current = null
    }
    if (disconnectTimerRef.current) {
      clearTimeout(disconnectTimerRef.current)
      disconnectTimerRef.current = null
    }
    stopRelayAudio()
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
    if (pcRef.current) {
      try {
        pcRef.current.onicecandidate = null
        pcRef.current.ontrack = null
        pcRef.current.onconnectionstatechange = null
        pcRef.current.oniceconnectionstatechange = null
        pcRef.current.close()
      } catch {}
      pcRef.current = null
    }
    if (localStreamRef.current) {
      localStreamRef.current.getTracks().forEach((t) => t.stop())
      localStreamRef.current = null
    }
    if (audioElRef.current) {
      try {
        audioElRef.current.pause()
        audioElRef.current.srcObject = null
        audioElRef.current.remove()
      } catch {}
      audioElRef.current = null
    }
    pendingCandidatesRef.current = []
    isMutedRef.current = false
    setIsMuted(false)
    setActiveJourneyId(null)
    setCallState('idle')
  }, [stopRelayAudio])

  useEffect(() => {
    return () => {
      cleanup()
    }
  }, [cleanup])

  const getIceServers = useCallback(async (): Promise<RTCIceServer[]> => {
    try {
      const res = await api<{ iceServers: RTCIceServer[] }>('/api/rtc/ice-servers')
      return res.iceServers?.length ? res.iceServers : DEFAULT_ICE_SERVERS
    } catch {
      return DEFAULT_ICE_SERVERS
    }
  }, [])

  const bindPcEvents = useCallback(
    (pc: RTCPeerConnection, stream: MediaStream, ws: WebSocket, myEpoch: number) => {
      pc.ontrack = (ev) => {
        if (epochRef.current !== myEpoch) return
        const el = ensureAudioElement()
        const remoteStream = ev.streams?.[0] ?? new MediaStream([ev.track])
        el.srcObject = remoteStream
        el.play().catch(() => {})
        setCallState('connected')
      }

      pc.onicecandidate = (ev) => {
        if (epochRef.current !== myEpoch) return
        if (ev.candidate && ws.readyState === WebSocket.OPEN) {
          ws.send(JSON.stringify({ type: 'ice', payload: { candidate: ev.candidate.toJSON() } }))
        }
      }

      pc.onconnectionstatechange = () => {
        if (epochRef.current !== myEpoch) return
        if (pc.connectionState === 'connected') {
          if (disconnectTimerRef.current) {
            clearTimeout(disconnectTimerRef.current)
            disconnectTimerRef.current = null
          }
          setCallState('connected')
        } else if (pc.connectionState === 'disconnected') {
          // Transient ICE fluctuation: give WebRTC 6s to recover, otherwise switch seamlessly to WS relay
          if (!disconnectTimerRef.current) {
            disconnectTimerRef.current = setTimeout(() => {
              disconnectTimerRef.current = null
              if (epochRef.current === myEpoch && pc.connectionState !== 'connected') {
                startRelayAudio(stream, ws)
              }
            }, 6000)
          }
        } else if (pc.connectionState === 'failed') {
          if (disconnectTimerRef.current) {
            clearTimeout(disconnectTimerRef.current)
            disconnectTimerRef.current = null
          }
          startRelayAudio(stream, ws)
        }
      }

      pc.oniceconnectionstatechange = () => {
        if (epochRef.current !== myEpoch) return
        if (pc.iceConnectionState === 'failed') {
          startRelayAudio(stream, ws)
        }
      }
    },
    [ensureAudioElement, startRelayAudio]
  )

  const startCall = useCallback(
    async (journeyId: string, staffName = 'Front-Desk Staff') => {
      if (role !== 'staff') return
      cleanup()
      const myEpoch = epochRef.current
      setErrorMsg(null)
      setActiveJourneyId(journeyId)
      setCallState('calling')
      ensureAudioElement()

      try {
        if (!navigator.mediaDevices?.getUserMedia) {
          throw new Error('Microphone access requires HTTPS or localhost.')
        }
        const [stream, iceServers] = await Promise.all([
          navigator.mediaDevices.getUserMedia({
            audio: { echoCancellation: true, noiseSuppression: true, autoGainControl: true },
          }),
          getIceServers(),
        ])
        if (epochRef.current !== myEpoch) {
          stream.getTracks().forEach((t) => t.stop())
          return
        }
        localStreamRef.current = stream

        const pc = new RTCPeerConnection({ iceServers, iceCandidatePoolSize: 2 })
        stream.getTracks().forEach((track) => pc.addTrack(track, stream))
        pcRef.current = pc

        // Open WebSocket and attach all handlers synchronously in the same tick (zero race!)
        const ws = new WebSocket(wsUrl(`/ws/rtc/${journeyId}?role=staff`))
        wsRef.current = ws
        bindPcEvents(pc, stream, ws, myEpoch)

        let makingOffer = false
        const sendOffer = async (forceRestart = false) => {
          if (makingOffer || epochRef.current !== myEpoch) return
          if (!forceRestart && pc.signalingState !== 'stable') return
          makingOffer = true
          try {
            const offer = await pc.createOffer(forceRestart ? { iceRestart: true } : undefined)
            await pc.setLocalDescription(offer)
            if (ws.readyState === WebSocket.OPEN) {
              ws.send(JSON.stringify({ type: 'offer', payload: { sdp: offer, staff_name: staffName } }))
            }
          } finally {
            makingOffer = false
          }
        }

        ws.onopen = () => {
          if (epochRef.current !== myEpoch) return
          ws.send(JSON.stringify({ type: 'call_request', payload: { staff_name: staffName } }))
          keepaliveTimerRef.current = setInterval(() => {
            if (ws.readyState === WebSocket.OPEN) {
              ws.send(JSON.stringify({ type: 'ping' }))
            }
          }, 20000)
        }

        ws.onmessage = async (ev) => {
          if (epochRef.current !== myEpoch) return
          try {
            const msg = JSON.parse(ev.data)
            if ((msg.type === 'peer_joined' && msg.role === 'patient') || msg.type === 'patient_ready') {
              setCallState('connecting')
              await sendOffer(Boolean(pc.localDescription))
            } else if (msg.type === 'answer' && msg.payload?.sdp) {
              if (pc.signalingState === 'have-local-offer') {
                await pc.setRemoteDescription(new RTCSessionDescription(msg.payload.sdp))
                for (const c of pendingCandidatesRef.current) {
                  await pc.addIceCandidate(new RTCIceCandidate(c)).catch(() => {})
                }
                pendingCandidatesRef.current = []
              }
            } else if (msg.type === 'ice' && msg.payload?.candidate) {
              if (pc.remoteDescription) {
                await pc.addIceCandidate(new RTCIceCandidate(msg.payload.candidate)).catch(() => {})
              } else {
                pendingCandidatesRef.current.push(msg.payload.candidate)
              }
            } else if (msg.type === 'pcm_audio' && msg.payload?.b64) {
              if (!relayActiveRef.current) startRelayAudio(stream, ws)
              playRelayChunk(msg.payload.b64)
            } else if (msg.type === 'hangup' || msg.type === 'peer_left') {
              cleanup()
            }
          } catch {}
        }

        ws.onerror = () => {
          if (epochRef.current !== myEpoch) return
          setErrorMsg('WebRTC signaling connection failed.')
          setCallState('error')
        }

        ws.onclose = () => {
          if (epochRef.current !== myEpoch) return
          if (wsRef.current === ws) cleanup()
        }
      } catch (err: unknown) {
        if (epochRef.current !== myEpoch) return
        setErrorMsg(err instanceof Error ? err.message : 'Microphone access denied.')
        setCallState('error')
      }
    },
    [bindPcEvents, cleanup, ensureAudioElement, getIceServers, playRelayChunk, role, startRelayAudio]
  )

  const answerCall = useCallback(
    async (journeyId: string) => {
      cleanup()
      const myEpoch = epochRef.current
      setErrorMsg(null)
      setActiveJourneyId(journeyId)
      setCallState('connecting')
      ensureAudioElement()

      try {
        if (!navigator.mediaDevices?.getUserMedia) {
          throw new Error('Microphone access requires HTTPS or localhost.')
        }
        const [stream, pc] = await Promise.all([
          navigator.mediaDevices.getUserMedia({
            audio: { echoCancellation: true, noiseSuppression: true, autoGainControl: true },
          }),
          getIceServers().then((iceServers) => new RTCPeerConnection({ iceServers, iceCandidatePoolSize: 2 })),
        ])
        if (epochRef.current !== myEpoch) {
          stream.getTracks().forEach((t) => t.stop())
          pc.close()
          return
        }
        localStreamRef.current = stream
        stream.getTracks().forEach((track) => pc.addTrack(track, stream))
        pcRef.current = pc

        // Open WebSocket and bind handlers synchronously in the same tick (zero race!)
        const ws = new WebSocket(wsUrl(`/ws/rtc/${journeyId}?role=patient`))
        wsRef.current = ws
        bindPcEvents(pc, stream, ws, myEpoch)

        ws.onopen = () => {
          if (epochRef.current !== myEpoch) return
          ws.send(JSON.stringify({ type: 'patient_ready', payload: {} }))
          keepaliveTimerRef.current = setInterval(() => {
            if (ws.readyState === WebSocket.OPEN) {
              ws.send(JSON.stringify({ type: 'ping' }))
            }
          }, 20000)
        }

        ws.onmessage = async (ev) => {
          if (epochRef.current !== myEpoch) return
          try {
            const msg = JSON.parse(ev.data)
            if (msg.type === 'offer' && msg.payload?.sdp) {
              await pc.setRemoteDescription(new RTCSessionDescription(msg.payload.sdp))
              for (const c of pendingCandidatesRef.current) {
                await pc.addIceCandidate(new RTCIceCandidate(c)).catch(() => {})
              }
              pendingCandidatesRef.current = []
              const answer = await pc.createAnswer()
              await pc.setLocalDescription(answer)
              if (ws.readyState === WebSocket.OPEN) {
                ws.send(JSON.stringify({ type: 'answer', payload: { sdp: answer } }))
              }
            } else if (msg.type === 'ice' && msg.payload?.candidate) {
              if (pc.remoteDescription) {
                await pc.addIceCandidate(new RTCIceCandidate(msg.payload.candidate)).catch(() => {})
              } else {
                pendingCandidatesRef.current.push(msg.payload.candidate)
              }
            } else if (msg.type === 'pcm_audio' && msg.payload?.b64) {
              if (!relayActiveRef.current) startRelayAudio(stream, ws)
              playRelayChunk(msg.payload.b64)
            } else if (msg.type === 'hangup' || msg.type === 'peer_left') {
              cleanup()
            }
          } catch {}
        }

        ws.onerror = () => {
          if (epochRef.current !== myEpoch) return
          setErrorMsg('Could not connect live voice call.')
          setCallState('error')
        }

        ws.onclose = () => {
          if (epochRef.current !== myEpoch) return
          if (wsRef.current === ws) cleanup()
        }
      } catch (err: unknown) {
        if (epochRef.current !== myEpoch) return
        setErrorMsg(err instanceof Error ? err.message : 'Microphone access denied.')
        setCallState('error')
      }
    },
    [bindPcEvents, cleanup, ensureAudioElement, getIceServers, playRelayChunk, startRelayAudio]
  )

  const endCall = useCallback(() => {
    if (wsRef.current && wsRef.current.readyState === WebSocket.OPEN) {
      try {
        wsRef.current.send(JSON.stringify({ type: 'hangup', payload: {} }))
      } catch {}
    }
    cleanup()
  }, [cleanup])

  const toggleMute = useCallback(() => {
    if (!localStreamRef.current) return
    setIsMuted((prev) => {
      const next = !prev
      isMutedRef.current = next
      localStreamRef.current?.getAudioTracks().forEach((t) => {
        t.enabled = !next
      })
      return next
    })
  }, [])

  return {
    callState,
    activeJourneyId,
    isMuted,
    errorMsg,
    startCall,
    answerCall,
    endCall,
    toggleMute,
  }
}
