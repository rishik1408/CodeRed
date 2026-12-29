import { coveApi } from '@/api/client';
import { CAPTURE_RATE, FRAME_SAMPLES, VoiceGate, encodeWav } from '@/audio/pcm';
import { ensureMicPermission, openVoiceSession, type VoiceSession } from '@/audio/voiceSession';

import { speak, stopSpeaking } from './speech';

export type TurnPhase = 'off' | 'starting' | 'listening' | 'transcribing' | 'waiting' | 'speaking';

export interface TurnVoiceState {
  phase: TurnPhase;
  micEnergy: number;
  error: string | null;
}

const FRAME_MS = (FRAME_SAMPLES / CAPTURE_RATE) * 1000;
const END_OF_SPEECH_MS = 700;
const MIN_SPEECH_MS = 320;
const MAX_SPEECH_MS = 25_000;

/**
 * Voice for a hospital server without a Gemini Live key: record one sentence, transcribe it, send
 * it as a normal chat turn, read the reply aloud, then listen again.
 */
export class TurnVoice {
  state: TurnVoiceState = { phase: 'off', micEnergy: 0, error: null };
  private audio: VoiceSession | null = null;
  private gate = new VoiceGate();
  private speech: Int16Array[] = [];
  private voicedMs = 0;
  private quietMs = 0;
  private run = 0;
  private language = 'auto';
  private energyAt = 0;

  constructor(
    private readonly onState: (state: TurnVoiceState) => void,
    /** Sends the sentence and resolves with the reply to read aloud, or null for silence. */
    private readonly onSentence: (
      text: string
    ) => Promise<{ reply: string; language: string } | null>
  ) {}

  get on(): boolean {
    return this.state.phase !== 'off';
  }

  async start(language: string): Promise<boolean> {
    stopSpeaking();
    const run = ++this.run;
    this.language = language;
    this.patch({ phase: 'starting', error: null });
    try {
      await ensureMicPermission();
      if (run !== this.run) return false;
      const audio = await openVoiceSession(
        { title: 'Talking to Asha', body: 'Cove is using the microphone', speaker: true },
        {
          onFrame: (samples) => this.onFrame(samples),
          onFocus: (focus) => {
            if (focus !== 'gained') this.stop();
          },
          onError: (message) => this.stop(message),
          onEndRequested: () => this.stop(),
          onReplaced: () => this.stop(),
        }
      );
      if (run !== this.run) {
        void audio.close();
        return false;
      }
      this.audio = audio;
      await audio.startCapture(CAPTURE_RATE, FRAME_SAMPLES);
      if (run !== this.run) return false;
      this.listen();
      return true;
    } catch (err) {
      if (run === this.run) {
        this.stop(err instanceof Error ? err.message : 'The microphone could not start.');
      }
      return false;
    }
  }

  stop(error: string | null = null) {
    this.run += 1;
    const audio = this.audio;
    this.audio = null;
    this.speech = [];
    if (this.on) stopSpeaking();
    void audio?.close().catch(() => undefined);
    this.patch({ phase: 'off', micEnergy: 0, error });
  }

  setLanguage(language: string) {
    this.language = language;
  }

  /** Stops the reply; listening resumes by itself. */
  interrupt() {
    if (this.state.phase === 'speaking') stopSpeaking();
  }

  /** Sends what has been said so far without waiting for a pause. */
  sendNow() {
    if (this.state.phase === 'listening') void this.finishSentence();
  }

  private listen() {
    this.gate = new VoiceGate();
    this.speech = [];
    this.voicedMs = 0;
    this.quietMs = 0;
    this.patch({ phase: 'listening' });
  }

  private onFrame(samples: Int16Array) {
    if (this.state.phase !== 'listening') return;
    const { frames, rms, open } = this.gate.push(samples, false);
    const now = Date.now();
    if (now - this.energyAt > 120) {
      this.energyAt = now;
      this.patch({ micEnergy: rms < 0.02 ? 0 : Math.round(rms * 40) / 40 });
    }
    if (open) {
      this.speech.push(...frames);
      this.voicedMs += FRAME_MS;
      this.quietMs = 0;
      if (this.voicedMs > MAX_SPEECH_MS) void this.finishSentence();
    } else if (this.speech.length > 0) {
      this.speech.push(samples);
      this.quietMs += FRAME_MS;
      if (this.quietMs >= END_OF_SPEECH_MS) void this.finishSentence();
    }
  }

  private async finishSentence() {
    const speech = this.speech;
    const long = this.voicedMs >= MIN_SPEECH_MS;
    this.listen();
    if (!long) return;
    const run = this.run;
    this.patch({ phase: 'transcribing', micEnergy: 0 });
    try {
      const { text } = await coveApi.transcribeWav(encodeWav(speech, CAPTURE_RATE), this.language);
      if (run !== this.run) return;
      if (text.trim().length > 1) {
        this.patch({ phase: 'waiting' });
        const reply = await this.onSentence(text.trim());
        if (run !== this.run) return;
        if (reply) {
          this.patch({ phase: 'speaking' });
          await speak(reply.reply, reply.language);
          if (run !== this.run) return;
        }
      }
      this.listen();
    } catch (err) {
      if (run !== this.run) return;
      const status = (err as { status?: number }).status;
      this.stop(
        status === 503
          ? 'This hospital server has no speech recognition set up. Please type your message.'
          : 'Asha could not make out the recording. Tap to try again, or type instead.'
      );
    }
  }

  private patch(next: Partial<TurnVoiceState>) {
    const keys = Object.keys(next) as (keyof TurnVoiceState)[];
    if (keys.every((k) => this.state[k] === next[k])) return;
    this.state = { ...this.state, ...next };
    this.onState(this.state);
  }
}
