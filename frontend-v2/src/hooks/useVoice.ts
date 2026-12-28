import { useEffect, useRef, useState, useCallback } from 'react'
import type { TurnState } from '../lib/api'

export type SttMode = 'browser_asr' | 'elevenlabs_recorder'

interface SpeechRecognitionResultEventLike {
  resultIndex: number
  results: ArrayLike<{
    isFinal: boolean
    0: { transcript: string }
  }>
}

interface SpeechRecognitionErrorEventLike {
  error: string
}

interface SpeechRecognitionInstance {
  lang: string
  interimResults: boolean
  continuous: boolean
  onresult: ((e: SpeechRecognitionResultEventLike) => void) | null
  onerror: ((e: SpeechRecognitionErrorEventLike) => void) | null
  onend: (() => void) | null
  start: () => void
  stop: () => void
}

type SpeechRecognitionCtor = new () => SpeechRecognitionInstance

interface UseVoiceOptions {
  language: 'en-IN' | 'hi-IN' | 'kn-IN'
  preferRecorder?: boolean
  isAssistantSpeaking?: boolean
  onTranscript: (text: string, final: boolean) => void
  onVADSilence: () => void
  onAudioCaptured?: (blob: Blob) => void
  onBargeInDetected?: () => void
}

export function useVoice({
  language,
  preferRecorder = false,
  isAssistantSpeaking = false,
  onTranscript,
  onVADSilence,
  onAudioCaptured,
  onBargeInDetected,
}: UseVoiceOptions) {
  const [supported, setSupported] = useState(true)
  const [sttMode, setSttMode] = useState<SttMode>(preferRecorder ? 'elevenlabs_recorder' : 'browser_asr')
  const [micError, setMicError] = useState<string | null>(null)
  const [turnState, setTurnState] = useState<TurnState>('idle')
  const [energy, setEnergy] = useState(0)

  const recognitionRef = useRef<SpeechRecognitionInstance | null>(null)
  const mediaRecorderRef = useRef<MediaRecorder | null>(null)
  const recordedChunksRef = useRef<BlobPart[]>([])
  const audioCtxRef = useRef<AudioContext | null>(null)
  const analyserRef = useRef<AnalyserNode | null>(null)
  const rafRef = useRef<number>(0)
  const silenceTimer = useRef<ReturnType<typeof setTimeout> | null>(null)
  const restartTimer = useRef<ReturnType<typeof setTimeout> | null>(null)
  const streamRef = useRef<MediaStream | null>(null)
  const shouldListenRef = useRef(false)
  const speechDetectedInClipRef = useRef(false)
  const discardClipRef = useRef(false)
  const speechFramesRef = useRef(0)
  const bargeInFramesRef = useRef(0)
  const noiseFloorRef = useRef(0.01)
  const echoCooldownUntilRef = useRef(0)
  const modeRef = useRef<SttMode>(preferRecorder ? 'elevenlabs_recorder' : 'browser_asr')

  // Keep latest callbacks & flags in refs so loops/listeners never go stale
  const onTranscriptRef = useRef(onTranscript)
  const onVADSilenceRef = useRef(onVADSilence)
  const onAudioCapturedRef = useRef(onAudioCaptured)
  const onBargeInRef = useRef(onBargeInDetected)
  const isSpeakingRef = useRef(isAssistantSpeaking)
  const languageRef = useRef(language)
  const preferRecorderRef = useRef(preferRecorder)

  useEffect(() => {
    onTranscriptRef.current = onTranscript
  }, [onTranscript])
  useEffect(() => {
    onVADSilenceRef.current = onVADSilence
  }, [onVADSilence])
  useEffect(() => {
    onAudioCapturedRef.current = onAudioCaptured
  }, [onAudioCaptured])
  useEffect(() => {
    onBargeInRef.current = onBargeInDetected
  }, [onBargeInDetected])
  useEffect(() => {
    languageRef.current = language
  }, [language])
  useEffect(() => {
    preferRecorderRef.current = preferRecorder
  }, [preferRecorder])

  const clearMicError = useCallback(() => setMicError(null), [])

  const startRecorderSession = useCallback((stream: MediaStream) => {
    if (!shouldListenRef.current || isSpeakingRef.current) return
    if (mediaRecorderRef.current && mediaRecorderRef.current.state !== 'inactive') return
    if (typeof MediaRecorder === 'undefined') {
      setSupported(false)
      setMicError('Audio recording is not supported in this browser. Use the text input below.')
      return
    }
    modeRef.current = 'elevenlabs_recorder'
    setSttMode('elevenlabs_recorder')

    const mimeCandidates = ['audio/webm;codecs=opus', 'audio/webm', 'audio/mp4', 'audio/ogg']
    const mimeType = mimeCandidates.find((m) => MediaRecorder.isTypeSupported(m)) || ''
    const recorder = mimeType ? new MediaRecorder(stream, { mimeType }) : new MediaRecorder(stream)

    recordedChunksRef.current = []
    speechDetectedInClipRef.current = false
    discardClipRef.current = false
    speechFramesRef.current = 0

    // Keep EVERY chunk from start(200) so the WebM/MP4 container header chunk[0] is always intact
    recorder.ondataavailable = (ev) => {
      if (ev.data && ev.data.size > 0) {
        recordedChunksRef.current.push(ev.data)
      }
    }

    recorder.onstop = () => {
      const shouldSend = !discardClipRef.current && speechDetectedInClipRef.current && speechFramesRef.current >= 3
      const chunks = recordedChunksRef.current
      recordedChunksRef.current = []
      speechDetectedInClipRef.current = false
      discardClipRef.current = false
      speechFramesRef.current = 0
      mediaRecorderRef.current = null

      if (shouldSend && chunks.length > 0) {
        const blob = new Blob(chunks, { type: recorder.mimeType || 'audio/webm' })
        if (blob.size > 2000) {
          onAudioCapturedRef.current?.(blob)
        }
      }

      if (shouldListenRef.current && streamRef.current && !isSpeakingRef.current && modeRef.current === 'elevenlabs_recorder') {
        if (restartTimer.current) clearTimeout(restartTimer.current)
        restartTimer.current = setTimeout(() => {
          if (shouldListenRef.current && streamRef.current && !isSpeakingRef.current) {
            startRecorderSession(streamRef.current)
          }
        }, 100)
      }
    }

    mediaRecorderRef.current = recorder
    recorder.start(200)
  }, [])

  // Handle AI speaking start/stop cleanly: discard echo clip while AI talks, start fresh headered clip after cooldown
  useEffect(() => {
    const wasSpeaking = isSpeakingRef.current
    isSpeakingRef.current = isAssistantSpeaking

    if (!wasSpeaking && isAssistantSpeaking) {
      if (silenceTimer.current) {
        clearTimeout(silenceTimer.current)
        silenceTimer.current = null
      }
      if (restartTimer.current) {
        clearTimeout(restartTimer.current)
        restartTimer.current = null
      }
      if (mediaRecorderRef.current && mediaRecorderRef.current.state !== 'inactive') {
        discardClipRef.current = true
        try {
          mediaRecorderRef.current.stop()
        } catch {}
      }
    } else if (wasSpeaking && !isAssistantSpeaking) {
      echoCooldownUntilRef.current = Date.now() + 380
      if (shouldListenRef.current && streamRef.current && modeRef.current === 'elevenlabs_recorder') {
        if (restartTimer.current) clearTimeout(restartTimer.current)
        restartTimer.current = setTimeout(() => {
          if (shouldListenRef.current && streamRef.current && !isSpeakingRef.current) {
            startRecorderSession(streamRef.current)
          }
        }, 380)
      }
    }
  }, [isAssistantSpeaking, startRecorderSession])

  // Adaptive VAD energy loop (calibrates ambient noise floor, suppresses AI speaker echo, detects speech pauses)
  const startEnergyLoop = useCallback(() => {
    const analyser = analyserRef.current
    if (!analyser) return
    const buf = new Uint8Array(analyser.fftSize)
    let lastEnergyUpdate = 0
    let lastEnergyValue = 0

    const tick = () => {
      if (!shouldListenRef.current || !analyserRef.current) return
      analyser.getByteTimeDomainData(buf)
      let sum = 0
      for (const v of buf) sum += (v - 128) ** 2
      const rms = Math.sqrt(sum / buf.length) / 128
      const now = performance.now()
      if (now - lastEnergyUpdate >= 80 && Math.abs(rms - lastEnergyValue) > 0.012) {
        lastEnergyUpdate = now
        lastEnergyValue = rms
        setEnergy(rms)
      }

      const inEchoWindow = isSpeakingRef.current || Date.now() < echoCooldownUntilRef.current

      // Require sustained high mic energy (>0.22 for 4+ frames) to auto-barge-in while AI speaks
      if (isSpeakingRef.current) {
        if (rms > 0.22) {
          bargeInFramesRef.current += 1
          if (bargeInFramesRef.current >= 4) {
            bargeInFramesRef.current = 0
            echoCooldownUntilRef.current = 0
            onBargeInRef.current?.()
          }
        } else {
          bargeInFramesRef.current = 0
        }
        rafRef.current = requestAnimationFrame(tick)
        return
      }
      bargeInFramesRef.current = 0

      if (inEchoWindow) {
        rafRef.current = requestAnimationFrame(tick)
        return
      }

      // Smoothly adapt ambient noise floor when below speech threshold
      const speechThreshold = Math.min(0.055, Math.max(0.011, noiseFloorRef.current * 2.4))
      if (rms < speechThreshold) {
        noiseFloorRef.current = noiseFloorRef.current * 0.96 + rms * 0.04
      }

      if (rms >= speechThreshold) {
        speechFramesRef.current += 1
        if (speechFramesRef.current >= 3) {
          speechDetectedInClipRef.current = true
        }
        if (silenceTimer.current) {
          clearTimeout(silenceTimer.current)
          silenceTimer.current = null
        }
      } else if (speechDetectedInClipRef.current && !silenceTimer.current) {
        silenceTimer.current = setTimeout(() => {
          silenceTimer.current = null
          if (modeRef.current === 'elevenlabs_recorder') {
            if (mediaRecorderRef.current && mediaRecorderRef.current.state === 'recording') {
              mediaRecorderRef.current.stop()
            }
          } else {
            onVADSilenceRef.current()
          }
        }, 1100)
      }

      rafRef.current = requestAnimationFrame(tick)
    }
    rafRef.current = requestAnimationFrame(tick)
  }, [])

  const stopListening = useCallback(() => {
    shouldListenRef.current = false
    if (restartTimer.current) {
      clearTimeout(restartTimer.current)
      restartTimer.current = null
    }
    try {
      recognitionRef.current?.stop()
    } catch {}
    recognitionRef.current = null

    if (mediaRecorderRef.current && mediaRecorderRef.current.state !== 'inactive') {
      discardClipRef.current = true
      try {
        mediaRecorderRef.current.stop()
      } catch {}
    }
    mediaRecorderRef.current = null

    cancelAnimationFrame(rafRef.current)
    if (audioCtxRef.current) {
      audioCtxRef.current.close().catch(() => {})
      audioCtxRef.current = null
    }
    analyserRef.current = null
    if (streamRef.current) {
      streamRef.current.getTracks().forEach((t) => t.stop())
      streamRef.current = null
    }
    if (silenceTimer.current) {
      clearTimeout(silenceTimer.current)
      silenceTimer.current = null
    }
    setTurnState('idle')
    setEnergy(0)
  }, [])

  const startListening = useCallback(async (): Promise<boolean> => {
    if (shouldListenRef.current) return true
    if (!navigator.mediaDevices?.getUserMedia) {
      setSupported(false)
      setMicError('Microphone API unavailable in this context (requires localhost or HTTPS).')
      return false
    }

    try {
      const stream = await navigator.mediaDevices.getUserMedia({
        audio: {
          echoCancellation: true,
          noiseSuppression: true,
          autoGainControl: true,
          channelCount: 1,
        },
      })
      streamRef.current = stream
      shouldListenRef.current = true
      noiseFloorRef.current = 0.01
      setSupported(true)
      setMicError(null)

      const ctx = new (window.AudioContext || (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext)()
      if (ctx.state === 'suspended') {
        await ctx.resume().catch(() => {})
      }
      const analyser = ctx.createAnalyser()
      analyser.fftSize = 512
      ctx.createMediaStreamSource(stream).connect(analyser)
      audioCtxRef.current = ctx
      analyserRef.current = analyser
      startEnergyLoop()

      const win = window as unknown as {
        SpeechRecognition?: SpeechRecognitionCtor
        webkitSpeechRecognition?: SpeechRecognitionCtor
      }
      const SpeechRec = win.SpeechRecognition ?? win.webkitSpeechRecognition

      if (!SpeechRec && !preferRecorderRef.current) {
        setSupported(false)
        setMicError('Live voice recognition requires Chrome/Edge or ElevenLabs STT. Please type your message below.')
        stopListening()
        return false
      }

      if (preferRecorderRef.current || !SpeechRec) {
        startRecorderSession(stream)
        setTurnState('listening')
        return true
      }

      modeRef.current = 'browser_asr'
      setSttMode('browser_asr')

      const startWebSpeech = () => {
        if (!shouldListenRef.current) return
        const rec = new SpeechRec()
        rec.lang = languageRef.current
        rec.interimResults = true
        rec.continuous = true

        rec.onresult = (e) => {
          if (isSpeakingRef.current || Date.now() < echoCooldownUntilRef.current) {
            return
          }
          for (let i = e.resultIndex; i < e.results.length; i++) {
            const t = e.results[i][0].transcript
            onTranscriptRef.current(t, e.results[i].isFinal)
          }
        }

        rec.onerror = (e) => {
          if (e.error === 'no-speech' || e.error === 'aborted') {
            return
          }
          if (e.error === 'not-allowed') {
            setMicError('Microphone permission denied. Please allow mic access in your browser.')
            stopListening()
            return
          }
          if (e.error === 'network' || e.error === 'service-not-allowed' || e.error === 'language-not-supported') {
            try {
              rec.onend = null
              rec.stop()
            } catch {}
            recognitionRef.current = null
            if (preferRecorderRef.current && shouldListenRef.current && streamRef.current) {
              startRecorderSession(streamRef.current)
            } else {
              setMicError('Browser speech recognition is unavailable in this window. Use Chrome/Edge or type below.')
              stopListening()
            }
            return
          }
          if (preferRecorderRef.current && shouldListenRef.current && streamRef.current) {
            setMicError(`Speech recognition error (${e.error}). Switching to audio capture.`)
            startRecorderSession(streamRef.current)
          } else {
            setMicError(`Speech recognition paused (${e.error}). Please try again or type below.`)
            stopListening()
          }
        }

        rec.onend = () => {
          if (shouldListenRef.current && modeRef.current === 'browser_asr') {
            setTimeout(() => {
              if (shouldListenRef.current && modeRef.current === 'browser_asr') {
                try {
                  startWebSpeech()
                } catch {
                  if (streamRef.current) startRecorderSession(streamRef.current)
                }
              }
            }, 120)
          } else if (!shouldListenRef.current) {
            setTurnState('idle')
          }
        }

        recognitionRef.current = rec
        rec.start()
      }

      startWebSpeech()
      setTurnState('listening')
      return true
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err)
      if (msg.toLowerCase().includes('denied') || msg.toLowerCase().includes('notallowed')) {
        setMicError('Microphone permission denied. Allow microphone access in browser settings and retry.')
      } else if (msg.toLowerCase().includes('notfound') || msg.toLowerCase().includes('device')) {
        setMicError('No microphone device found. Connect a mic or use the text input below.')
      } else {
        setMicError(`Could not start microphone: ${msg}`)
      }
      shouldListenRef.current = false
      setTurnState('idle')
      return false
    }
  }, [startEnergyLoop, startRecorderSession, stopListening])

  const commitRecordedTurn = useCallback(() => {
    if (modeRef.current === 'elevenlabs_recorder' && mediaRecorderRef.current?.state === 'recording') {
      speechDetectedInClipRef.current = true
      speechFramesRef.current = Math.max(speechFramesRef.current, 3)
      mediaRecorderRef.current.stop()
    } else if (modeRef.current === 'browser_asr') {
      try {
        recognitionRef.current?.stop()
      } catch {}
    }
  }, [])

  const interrupt = useCallback(() => {
    if ('speechSynthesis' in window) {
      window.speechSynthesis.cancel()
    }
    setTurnState('interrupted')
  }, [])

  useEffect(() => () => stopListening(), [stopListening])

  return {
    supported,
    sttMode,
    micError,
    clearMicError,
    turnState,
    setTurnState,
    energy,
    startListening,
    stopListening,
    commitRecordedTurn,
    interrupt,
  }
}
