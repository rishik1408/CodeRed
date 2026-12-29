import type { AudioDriver } from './types';

const unsupported = async () => {
  throw new Error('Live voice needs the Cove Android app. You can still type to Asha here.');
};

/** Platforms without a native voice engine (iOS today). Text chat keeps working there. */
export const audioDriver: AudioDriver = {
  supported: false,
  runsInBackground: false,
  requestPermission: async () => 'denied',
  setEvents: () => {},
  startSession: unsupported,
  stopSession: async () => {},
  setSpeaker: () => {},
  startCapture: unsupported,
  stopCapture: async () => {},
  startPlayer: unsupported,
  enqueue: () => {},
  flush: () => {},
};
