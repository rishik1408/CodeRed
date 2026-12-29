import { PermissionsAndroid, Platform } from 'react-native';
import { requireOptionalNativeModule, type NativeModule } from 'expo';

import { base64ToInt16 } from './pcm';
import type { AudioDriver, AudioRoute, DriverEvents, FocusState } from './types';

type CoveAudioEvents = {
  onFrame: (e: { pcm: string }) => void;
  onPlaying: (e: { playing: boolean }) => void;
  onFocus: (e: { state: FocusState }) => void;
  onRoute: (e: { route: AudioRoute }) => void;
  onError: (e: { message: string }) => void;
  onEndRequested: () => void;
};

declare class CoveAudioModule extends NativeModule<CoveAudioEvents> {
  startSession(title: string, body: string, speaker: boolean): Promise<void>;
  stopSession(): Promise<void>;
  setSpeaker(on: boolean): void;
  startCapture(sampleRate: number, frameSamples: number): Promise<void>;
  stopCapture(): Promise<void>;
  startPlayer(sampleRate: number): Promise<void>;
  enqueue(pcm: Uint8Array): void;
  flush(): void;
}

// Absent in Expo Go, where live voice is unavailable but the rest of the app still runs.
const native = requireOptionalNativeModule<CoveAudioModule>('CoveAudio');

function requireNative(): CoveAudioModule {
  if (!native) throw new Error('Live voice needs the installed Cove app, not Expo Go.');
  return native;
}

let events: DriverEvents | null = null;
native?.addListener('onFrame', (e) => events?.onFrame(base64ToInt16(e.pcm)));
native?.addListener('onPlaying', (e) => events?.onPlaying(e.playing));
native?.addListener('onFocus', (e) => events?.onFocus(e.state));
native?.addListener('onRoute', (e) => events?.onRoute(e.route));
native?.addListener('onError', (e) => events?.onError(e.message));
native?.addListener('onEndRequested', () => events?.onEndRequested());

export const audioDriver: AudioDriver = {
  supported: native != null,
  runsInBackground: true,
  async requestPermission() {
    const mic = PermissionsAndroid.PERMISSIONS.RECORD_AUDIO;
    if (!(await PermissionsAndroid.check(mic))) {
      const result = await PermissionsAndroid.request(mic);
      if (result === PermissionsAndroid.RESULTS.NEVER_ASK_AGAIN) return 'blocked';
      if (result !== PermissionsAndroid.RESULTS.GRANTED) return 'denied';
    }
    if (Number(Platform.Version) >= 33) {
      // Optional: it only shows the "voice session is running" notification.
      const notify = PermissionsAndroid.PERMISSIONS.POST_NOTIFICATIONS;
      if (!(await PermissionsAndroid.check(notify))) {
        await PermissionsAndroid.request(notify).catch(() => undefined);
      }
    }
    return 'granted';
  },
  setEvents: (next) => {
    events = next;
  },
  startSession: async (info) => requireNative().startSession(info.title, info.body, info.speaker),
  stopSession: async () => native?.stopSession(),
  setSpeaker: (on) => native?.setSpeaker(on),
  startCapture: async (rate, samples) => requireNative().startCapture(rate, samples),
  stopCapture: async () => native?.stopCapture(),
  startPlayer: async (rate) => requireNative().startPlayer(rate),
  enqueue: (pcm) => native?.enqueue(pcm),
  flush: () => native?.flush(),
};
