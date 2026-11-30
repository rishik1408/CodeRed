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
  language: 'en-IN' | 'hi-IN'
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
  const streamRef = useRef<MediaStream | null>(null)
  const shouldListenRef = useRef(false)
  const speechDetectedInClipRef = useRef(false)
  const modeRef = useRef<SttMode>(preferRecorder ? 'elevenlabs_recorder' : 'browser_asr')

  // Keep latest callbacks & flags in refs so loops/listeners never go stale
  const onTranscriptRef = useRef(onTranscript)
  const onVADSilenceRef = useRef(onVADSilence)
  const onAudioCapturedRef = useRef(onAudioCaptured)
  const onBargeInRef = useRef(onBargeInDetected)
  const isSpeakingRef = useRef(isAssistantSpeaking)
  const languageRef = useRef(language)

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
    isSpeakingRef.current = isAssistantSpeaking
  }, [isAssistantSpeaking])
  useEffect(() => {
    languageRef.current = language
  }, [language])

  const clearMicError = useCallback(() => setMicError(null), [])

  const startRecorderSession = useCallback((stream: MediaStream) => {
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

    recorder.ondataavailable = (ev) => {
      if (ev.data && ev.data.size > 0) {
        recordedChunksRef.current.push(ev.data)
      }
    }

    recorder.onstop = () => {
      const hadSpeech = speechDetectedInClipRef.current
      const chunks = recordedChunksRef.current
      recordedChunksRef.current = []
      speechDetectedInClipRef.current = false

      if (chunks.length > 0 && hadSpeech) {
        const blob = new Blob(chunks, { type: recorder.mimeType || 'audio/webm' })
        if (blob.size > 1200) {
          onAudioCapturedRef.current?.(blob)
        }
      }

      if (shouldListenRef.current && streamRef.current) {
        setTimeout(() => {
          if (shouldListenRef.current && streamRef.current) {
            startRecorderSession(streamRef.current)
          }
        }, 120)
      }
    }

    mediaRecorderRef.current = recorder
    recorder.start(250)
  }, [])

  // VAD energy loop (drives waveform, barge-in, and silence auto-commit)
  const startEnergyLoop = useCallback(() => {
    const analyser = analyserRef.current
    if (!analyser) return
    const buf = new Uint8Array(analyser.fftSize)

    const tick = () => {
      if (!shouldListenRef.current || !analyserRef.current) return
      analyser.getByteTimeDomainData(buf)
      let sum = 0
      for (const v of buf) sum += (v - 128) ** 2
      const rms = Math.sqrt(sum / buf.length) / 128
      setEnergy(rms)

      if (isSpeakingRef.current && rms > 0.14) {
        onBargeInRef.current?.()
      }

      if (rms > 0.028) {
        speechDetectedInClipRef.current = true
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
        }, 1500)
      }

      rafRef.current = requestAnimationFrame(tick)
    }
    rafRef.current = requestAnimationFrame(tick)
  }, [])

  const stopListening = useCallback(() => {
    shouldListenRef.current = false
    try {
      recognitionRef.current?.stop()
    } catch {}
    recognitionRef.current = null

    if (mediaRecorderRef.current && mediaRecorderRef.current.state !== 'inactive') {
      try {
        // Commit any captured speech when user explicitly stops mic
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
        },
      })
      streamRef.current = stream
      shouldListenRef.current = true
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

      if (preferRecorder || !SpeechRec) {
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
          // Embedded/Chromium browsers often fire 'network' or 'service-not-allowed' for Web Speech API;
          // fall back seamlessly to MediaRecorder + backend ElevenLabs Scribe STT.
          if (e.error === 'network' || e.error === 'service-not-allowed' || e.error === 'language-not-supported') {
            try {
              rec.onend = null
              rec.stop()
            } catch {}
            recognitionRef.current = null
            if (shouldListenRef.current && streamRef.current) {
              startRecorderSession(streamRef.current)
            }
            return
          }
          setMicError(`Speech recognition error (${e.error}). Switching to audio capture.`)
          if (shouldListenRef.current && streamRef.current) {
            startRecorderSession(streamRef.current)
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
            }, 150)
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
  }, [preferRecorder, startEnergyLoop, startRecorderSession, stopListening])

  const commitRecordedTurn = useCallback(() => {
    if (modeRef.current === 'elevenlabs_recorder' && mediaRecorderRef.current?.state === 'recording') {
      speechDetectedInClipRef.current = true
      mediaRecorderRef.current.stop()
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
