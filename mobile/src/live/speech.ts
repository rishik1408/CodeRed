import { Platform } from 'react-native';
import { createAudioPlayer, setAudioModeAsync, type AudioPlayer } from 'expo-audio';
import { File, Paths } from 'expo-file-system';
import * as Speech from 'expo-speech';

import { coveApi } from '@/api/client';

let turn = 0;
let player: AudioPlayer | null = null;
let finish: (() => void) | null = null;

/** Stops whatever is being read aloud. */
export function stopSpeaking() {
  turn += 1;
  finish?.();
  void Speech.stop();
}

/**
 * Reads a reply aloud with the hospital's voice provider, or with the phone's own voice when the
 * server has none. Used only when Gemini Live is not speaking for itself.
 */
export async function speak(text: string, language: string): Promise<void> {
  stopSpeaking();
  const id = turn;
  try {
    const { buffer, contentType } = await coveApi.synthesizeTtsBytes(text, language);
    if (id !== turn) return;
    await playBytes(buffer, contentType, id);
  } catch {
    if (id === turn) await speakOnDevice(text, language);
  }
}

async function playBytes(buffer: ArrayBuffer, contentType: string, id: number) {
  // Mixing keeps the player from taking the audio away from our own microphone session.
  await setAudioModeAsync({ playsInSilentMode: true, interruptionMode: 'mixWithOthers' });
  if (id !== turn) return;
  let file: File | null = null;
  let uri: string;
  if (Platform.OS === 'web') {
    uri = URL.createObjectURL(new Blob([buffer], { type: contentType }));
  } else {
    file = new File(Paths.cache, `cove-reply-${id}.${contentType.includes('wav') ? 'wav' : 'mp3'}`);
    file.write(new Uint8Array(buffer));
    uri = file.uri;
  }
  const current = createAudioPlayer({ uri });
  player = current;
  await new Promise<void>((resolve) => {
    let started = false;
    const done = () => {
      if (finish !== done) return;
      finish = null;
      clearTimeout(guard);
      subscription.remove();
      current.remove();
      if (player === current) player = null;
      if (file?.exists) file.delete();
      else if (!file) URL.revokeObjectURL(uri);
      resolve();
    };
    finish = done;
    // A file the phone cannot decode never reports an end.
    const guard = setTimeout(() => {
      if (!started) done();
    }, 6000);
    const subscription = current.addListener('playbackStatusUpdate', (status) => {
      if (status.playing) started = true;
      if (status.didJustFinish) done();
    });
    current.play();
  });
}

function speakOnDevice(text: string, language: string): Promise<void> {
  const locale = language.startsWith('hi') ? 'hi-IN' : language.startsWith('kn') ? 'kn-IN' : 'en-IN';
  return new Promise((resolve) => {
    Speech.speak(text, {
      language: locale,
      rate: 1.0,
      onDone: resolve,
      onStopped: resolve,
      onError: () => resolve(),
    });
  });
}
