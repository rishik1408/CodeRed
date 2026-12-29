export type MicPermission = 'granted' | 'denied' | 'blocked';
export type AudioRoute = 'speaker' | 'earpiece' | 'headset' | 'bluetooth';
/** What the system did with our audio focus, for example because a phone call came in. */
export type FocusState = 'gained' | 'interrupted' | 'lost';

export interface DriverEvents {
  onFrame: (samples: Int16Array) => void;
  onPlaying: (playing: boolean) => void;
  onFocus: (state: FocusState) => void;
  onRoute: (route: AudioRoute) => void;
  onError: (message: string) => void;
  onEndRequested: () => void;
}

export interface SessionInfo {
  /** Shown in Android's ongoing notification. */
  title: string;
  body: string;
  speaker: boolean;
}

/** One platform's microphone, speaker and routing. Use it through `openVoiceSession`. */
export interface AudioDriver {
  supported: boolean;
  /** True where a session survives the app going to the background. */
  runsInBackground: boolean;
  requestPermission(): Promise<MicPermission>;
  setEvents(events: DriverEvents | null): void;
  startSession(info: SessionInfo): Promise<void>;
  stopSession(): Promise<void>;
  setSpeaker(on: boolean): void;
  startCapture(sampleRate: number, frameSamples: number): Promise<void>;
  stopCapture(): Promise<void>;
  startPlayer(sampleRate: number): Promise<void>;
  enqueue(pcm: Uint8Array): void;
  flush(): void;
}
