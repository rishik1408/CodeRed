import { audioDriver } from './driver';
import type { AudioRoute, FocusState, MicPermission, SessionInfo } from './types';

export interface VoiceSessionHandlers {
  onFrame?: (samples: Int16Array) => void;
  onPlaying?: (playing: boolean) => void;
  onFocus?: (state: FocusState) => void;
  onRoute?: (route: AudioRoute) => void;
  /** The microphone or speaker failed while in use. */
  onError?: (message: string) => void;
  /** The person tapped End in the notification. */
  onEndRequested?: () => void;
  /** Another part of the app took the audio over, for example a staff call. */
  onReplaced?: () => void;
}

export class MicPermissionError extends Error {
  constructor(readonly blocked: boolean) {
    super(
      blocked
        ? 'Microphone access is turned off for Cove. Turn it on in Settings to speak with us.'
        : 'Cove needs the microphone to hear you. Tap again to allow it, or type instead.'
    );
  }
}

let current: VoiceSession | null = null;
let nativeOpen = false;
// Native start and stop calls run one after another, so a late stop can't end a newer session.
let queue: Promise<unknown> = Promise.resolve();

function enqueueTask<T>(task: () => Promise<T>): Promise<T> {
  const run = queue.then(task, task);
  queue = run.catch(() => undefined);
  return run;
}

export const voiceAudio = {
  supported: audioDriver.supported,
  runsInBackground: audioDriver.runsInBackground,
};

export async function ensureMicPermission(): Promise<void> {
  const status: MicPermission = await audioDriver.requestPermission();
  if (status !== 'granted') throw new MicPermissionError(status === 'blocked');
}

/** The app's only way to reach the microphone and speaker. At most one session is open at a time. */
export class VoiceSession {
  playing = false;

  constructor(private readonly handlers: VoiceSessionHandlers) {}

  get active(): boolean {
    return current === this;
  }

  private step(task: () => Promise<void>): Promise<void> {
    return enqueueTask(async () => {
      if (this.active) await task();
    });
  }

  startCapture(sampleRate: number, frameSamples: number) {
    return this.step(() => audioDriver.startCapture(sampleRate, frameSamples));
  }

  stopCapture() {
    return this.step(() => audioDriver.stopCapture());
  }

  startPlayer(sampleRate: number) {
    return this.step(() => audioDriver.startPlayer(sampleRate));
  }

  enqueue(pcm: Uint8Array) {
    if (this.active) audioDriver.enqueue(pcm);
  }

  flush() {
    if (this.active) audioDriver.flush();
  }

  setSpeaker(on: boolean) {
    if (this.active) audioDriver.setSpeaker(on);
  }

  close(): Promise<void> {
    if (current !== this) return Promise.resolve();
    current = null;
    audioDriver.setEvents(null);
    return enqueueTask(async () => {
      if (current || !nativeOpen) return;
      nativeOpen = false;
      await audioDriver.stopSession();
    });
  }

  /** @internal */
  bind() {
    const h = this.handlers;
    audioDriver.setEvents({
      onFrame: (s) => h.onFrame?.(s),
      onPlaying: (p) => {
        this.playing = p;
        h.onPlaying?.(p);
      },
      onFocus: (s) => h.onFocus?.(s),
      onRoute: (r) => h.onRoute?.(r),
      onError: (m) => h.onError?.(m),
      onEndRequested: () => h.onEndRequested?.(),
    });
  }

  /** @internal */
  replaced() {
    this.handlers.onReplaced?.();
  }
}

export async function openVoiceSession(
  info: SessionInfo,
  handlers: VoiceSessionHandlers
): Promise<VoiceSession> {
  const session = new VoiceSession(handlers);
  const previous = current;
  current = session;
  audioDriver.setEvents(null);
  previous?.replaced();
  try {
    await enqueueTask(async () => {
      if (nativeOpen) {
        nativeOpen = false;
        await audioDriver.stopSession();
      }
      if (current !== session) return;
      session.bind();
      nativeOpen = true;
      await audioDriver.startSession(info);
    });
  } catch (err) {
    if (current === session) {
      current = null;
      audioDriver.setEvents(null);
    }
    throw err;
  }
  return session;
}
