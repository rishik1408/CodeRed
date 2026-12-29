import { NativeModules } from 'react-native';
import type * as RnWebRtc from 'react-native-webrtc';

import type { IceServer, PeerLike, StreamLike, WebRtcAdapter } from './types';

// The library throws on import when its native half is missing, as in Expo Go.
const lib: typeof RnWebRtc | null = NativeModules.WebRTCModule
  ? // eslint-disable-next-line @typescript-eslint/no-require-imports
    (require('react-native-webrtc') as typeof RnWebRtc)
  : null;

export const webrtc: WebRtcAdapter | null =
  lib
    ? {
        getMicrophone: async () =>
          (await lib.mediaDevices.getUserMedia({ audio: true, video: false })) as unknown as StreamLike,
        createPeer: (iceServers: IceServer[]) =>
          new lib.RTCPeerConnection({ iceServers, iceCandidatePoolSize: 2 }) as unknown as PeerLike,
        addStream: (peer, stream) => {
          const native = stream as unknown as RnWebRtc.MediaStream;
          for (const track of native.getTracks()) {
            (peer as unknown as RnWebRtc.RTCPeerConnection).addTrack(track, native);
          }
        },
        description: (init) =>
          new lib.RTCSessionDescription(init as { sdp: string; type: 'offer' | 'answer' }),
        candidate: (init) => new lib.RTCIceCandidate(init as { candidate: string }),
        // The native library plays remote audio by itself.
        attachRemote: () => {},
        detachRemote: () => {},
      }
    : null;
