import { useEffect, useRef, useState, useCallback } from 'react'
import type { TurnState } from '../lib/api'

interface UseVoiceOptions {
  language: 'en-IN' | 'hi-IN'
  onTranscript: (text: string, final: boolean) => void
  onVADSilence: () => void
}

export function useVoice({ language, onTranscript, onVADSilence }: UseVoiceOptions) {
  const [supported, setSupported] = useState(true)
  const [micError, setMicError] = useState<string | null>(null)
  const [turnState, setTurnState] = useState<TurnState>('idle')
  const [energy, setEnergy] = useState(0)

  const recognitionRef = useRef<SpeechRecognition | null>(null)
  const audioCtxRef    = useRef<AudioContext | null>(null)
  const analyserRef    = useRef<AnalyserNode | null>(null)
  const rafRef         = useRef<number>(0)
  const silenceTimer   = useRef<ReturnType<typeof setTimeout> | null>(null)
  const streamRef      = useRef<MediaStream | null>(null)

  // VAD energy loop
  const startEnergyLoop = useCallback(() => {
    const analyser = analyserRef.current
    if (!analyser) return
    const buf = new Uint8Array(analyser.fftSize)
    const tick = () => {
      analyser.getByteTimeDomainData(buf)
      let sum = 0
      for (const v of buf) sum += (v - 128) ** 2
      const rms = Math.sqrt(sum / buf.length) / 128
      setEnergy(rms)

      if (rms > 0.03) {
        if (silenceTimer.current) { clearTimeout(silenceTimer.current); silenceTimer.current = null }
      } else {
        if (!silenceTimer.current) silenceTimer.current = setTimeout(() => { onVADSilence(); silenceTimer.current = null }, 1800)
      }
      rafRef.current = requestAnimationFrame(tick)
    }
    rafRef.current = requestAnimationFrame(tick)
  }, [onVADSilence])

  const startListening = useCallback(async () => {
    const SpeechRecognition = (window as unknown as { SpeechRecognition?: typeof window.SpeechRecognition; webkitSpeechRecognition?: typeof window.SpeechRecognition }).SpeechRecognition ?? (window as unknown as { webkitSpeechRecognition?: typeof window.SpeechRecognition }).webkitSpeechRecognition
    if (!SpeechRecognition) { setSupported(false); return }

    try {
      const stream = await navigator.mediaDevices.getUserMedia({ audio: true })
      streamRef.current = stream

      const ctx = new AudioContext()
      const analyser = ctx.createAnalyser()
      analyser.fftSize = 512
      ctx.createMediaStreamSource(stream).connect(analyser)
      audioCtxRef.current = ctx
      analyserRef.current = analyser
      startEnergyLoop()

      const rec = new SpeechRecognition()
      rec.lang = language
      rec.interimResults = true
      rec.continuous = true
      rec.onresult = (e) => {
        for (let i = e.resultIndex; i < e.results.length; i++) {
          const t = e.results[i][0].transcript
          onTranscript(t, e.results[i].isFinal)
        }
      }
      rec.onerror = (e) => {
        if (e.error === 'not-allowed') setMicError('Microphone permission denied. Please allow mic access and reload.')
        else if (e.error === 'no-speech') { /* ignore */ }
        else setMicError(`Speech recognition error: ${e.error}`)
        stopListening()
      }
      rec.onend = () => setTurnState('idle')
      recognitionRef.current = rec
      rec.start()
      setTurnState('listening')
      setMicError(null)
    } catch {
      setMicError('Could not access microphone. Check browser permissions.')
    }
  }, [language, onTranscript, startEnergyLoop])

  const stopListening = useCallback(() => {
    recognitionRef.current?.stop()
    cancelAnimationFrame(rafRef.current)
    audioCtxRef.current?.close()
    streamRef.current?.getTracks().forEach(t => t.stop())
    if (silenceTimer.current) clearTimeout(silenceTimer.current)
    setTurnState('idle')
    setEnergy(0)
  }, [])

  const interrupt = useCallback(() => {
    recognitionRef.current?.stop()
    window.speechSynthesis.cancel()
    setTurnState('interrupted')
  }, [])

  useEffect(() => () => stopListening(), [stopListening])

  return { supported, micError, turnState, setTurnState, energy, startListening, stopListening, interrupt }
}
