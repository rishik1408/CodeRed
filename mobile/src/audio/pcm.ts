/** Shared PCM16 helpers and the foreground-voice gate, ported from the web app's capture worklet. */

export const CAPTURE_RATE = 16000;
export const LIVE_PLAYBACK_RATE = 24000;
/** 40 ms at 16 kHz. */
export const FRAME_SAMPLES = 640;

export function bytesToBase64(bytes: Uint8Array): string {
  let binary = '';
  for (let i = 0; i < bytes.length; i += 4096) {
    binary += String.fromCharCode(...bytes.subarray(i, i + 4096));
  }
  return btoa(binary);
}

export function base64ToBytes(b64: string): Uint8Array {
  const binary = atob(b64);
  const out = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i++) out[i] = binary.charCodeAt(i);
  return out;
}

export function base64ToInt16(b64: string): Int16Array {
  const bytes = base64ToBytes(b64);
  return new Int16Array(bytes.buffer, 0, bytes.byteLength >> 1);
}

export function int16ToBytes(samples: Int16Array): Uint8Array {
  return new Uint8Array(samples.buffer, samples.byteOffset, samples.byteLength);
}

/** Wraps PCM16 mono samples in a WAV container. */
export function encodeWav(frames: Int16Array[], sampleRate: number): Uint8Array {
  const total = frames.reduce((n, f) => n + f.length, 0);
  const out = new Uint8Array(44 + total * 2);
  const view = new DataView(out.buffer);
  const ascii = (offset: number, text: string) => {
    for (let i = 0; i < text.length; i++) out[offset + i] = text.charCodeAt(i);
  };
  ascii(0, 'RIFF');
  view.setUint32(4, 36 + total * 2, true);
  ascii(8, 'WAVEfmt ');
  view.setUint32(16, 16, true);
  view.setUint16(20, 1, true);
  view.setUint16(22, 1, true);
  view.setUint32(24, sampleRate, true);
  view.setUint32(28, sampleRate * 2, true);
  view.setUint16(32, 2, true);
  view.setUint16(34, 16, true);
  ascii(36, 'data');
  view.setUint32(40, total * 2, true);
  let offset = 44;
  for (const frame of frames) {
    out.set(int16ToBytes(frame), offset);
    offset += frame.byteLength;
  }
  return out;
}

const PRE_ROLL_FRAMES = 3;
const HANGOVER_FRAMES = 6;
const SILENCE_TAIL_FRAMES = 5;
const KEEPALIVE_EVERY = 12;

export interface GateResult {
  /** Frames to send upstream, oldest first. */
  frames: Int16Array[];
  rms: number;
  open: boolean;
}

/**
 * Decides which microphone frames reach Gemini. The thresholds follow both the room's noise floor
 * and the main speaker's level, so background chatter stays out. Three frames of pre-roll keep the
 * first syllable, and a short quiet tail lets the server detect the end of speech quickly.
 */
export class VoiceGate {
  private noiseFloor = 0.008;
  private primaryPeak = 0.055;
  private isOpen = false;
  private loudStreak = 0;
  private hangover = 0;
  private silenceTail = 0;
  private keepalive = 0;
  private preRoll: Int16Array[] = [];
  private hp = { x1: 0, x2: 0, y1: 0, y2: 0 };

  constructor(private readonly highpass = true) {}

  push(input: Int16Array, aiSpeaking: boolean): GateResult {
    const frame = this.highpass ? this.filterRumble(input) : input;
    let sum = 0;
    for (let i = 0; i < frame.length; i++) {
      const s = frame[i] / 32768;
      sum += s * s;
    }
    const rms = Math.sqrt(sum / Math.max(1, frame.length));

    const noiseAnchor = Math.max(aiSpeaking ? 0.052 : 0.014, this.noiseFloor * 2.6);
    const speakerAnchor = Math.min(0.032, this.primaryPeak * 0.22);
    const openAt = aiSpeaking
      ? Math.max(0.052, noiseAnchor)
      : Math.min(0.034, Math.max(noiseAnchor, speakerAnchor));
    const sustainAt = openAt * 0.4;

    const frames: Int16Array[] = [];
    if (!this.isOpen) {
      if (rms >= openAt) {
        this.loudStreak += 1;
        this.remember(frame);
        if (this.loudStreak >= 2) {
          this.isOpen = true;
          this.hangover = HANGOVER_FRAMES;
          this.silenceTail = 0;
          this.primaryPeak = Math.min(
            0.14,
            Math.max(rms, this.primaryPeak * 0.85 + rms * 0.15)
          );
          frames.push(...this.preRoll);
          this.preRoll = [];
        }
      } else {
        this.loudStreak = 0;
        if (!aiSpeaking) this.noiseFloor = this.noiseFloor * 0.94 + rms * 0.06;
        this.primaryPeak = Math.max(0.04, this.primaryPeak * 0.997);
        this.remember(frame);
        if (this.silenceTail > 0) {
          this.silenceTail -= 1;
          frames.push(attenuate(frame));
        } else {
          this.keepalive += 1;
          if (this.keepalive >= KEEPALIVE_EVERY) {
            this.keepalive = 0;
            frames.push(new Int16Array(frame.length));
          }
        }
      }
    } else if (rms >= sustainAt) {
      this.hangover = HANGOVER_FRAMES;
      this.primaryPeak =
        rms > this.primaryPeak
          ? Math.min(0.14, this.primaryPeak * 0.7 + rms * 0.3)
          : Math.max(0.045, this.primaryPeak * 0.995 + rms * 0.005);
      frames.push(frame);
    } else if (this.hangover > 0) {
      this.hangover -= 1;
      frames.push(frame);
    } else {
      this.isOpen = false;
      this.loudStreak = 0;
      this.silenceTail = SILENCE_TAIL_FRAMES;
      frames.push(attenuate(frame));
    }
    return { frames, rms, open: this.isOpen };
  }

  private remember(frame: Int16Array) {
    this.preRoll.push(frame);
    if (this.preRoll.length > PRE_ROLL_FRAMES) this.preRoll.shift();
  }

  /** 85 Hz high-pass (Q 0.7), the same filter the web app puts before its gate. */
  private filterRumble(input: Int16Array): Int16Array {
    const out = new Int16Array(input.length);
    const s = this.hp;
    for (let i = 0; i < input.length; i++) {
      const x = input[i];
      const y = HP.b0 * x + HP.b1 * s.x1 + HP.b2 * s.x2 - HP.a1 * s.y1 - HP.a2 * s.y2;
      s.x2 = s.x1;
      s.x1 = x;
      s.y2 = s.y1;
      s.y1 = y;
      out[i] = y > 32767 ? 32767 : y < -32768 ? -32768 : y;
    }
    return out;
  }
}

const HP = (() => {
  const w = (2 * Math.PI * 85) / CAPTURE_RATE;
  // WebAudio reads a high-pass Q as decibels.
  const alpha = Math.sin(w) / (2 * Math.pow(10, 0.7 / 20));
  const c = Math.cos(w);
  const a0 = 1 + alpha;
  return {
    b0: (1 + c) / 2 / a0,
    b1: -(1 + c) / a0,
    b2: (1 + c) / 2 / a0,
    a1: (-2 * c) / a0,
    a2: (1 - alpha) / a0,
  };
})();

function attenuate(frame: Int16Array): Int16Array {
  const out = new Int16Array(frame.length);
  for (let i = 0; i < frame.length; i++) out[i] = (frame[i] * 0.02) | 0;
  return out;
}
