import type { PeerLike, StreamLike, WebRtcAdapter } from './types';

let element: HTMLAudioElement | null = null;

export const webrtc: WebRtcAdapter | null =
  typeof RTCPeerConnection === 'undefined'
    ? null
    : {
        getMicrophone: async () =>
          (await navigator.mediaDevices.getUserMedia({
            audio: { echoCancellation: true, noiseSuppression: true, autoGainControl: true },
          })) as unknown as StreamLike,
        createPeer: (iceServers) =>
          new RTCPeerConnection({ iceServers, iceCandidatePoolSize: 2 }) as unknown as PeerLike,
        addStream: (peer, stream) => {
          const media = stream as unknown as MediaStream;
          for (const track of media.getTracks()) {
            (peer as unknown as RTCPeerConnection).addTrack(track, media);
          }
        },
        description: (init) => init,
        candidate: (init) => init,
        attachRemote: (event) => {
          const { streams, track } = event as RTCTrackEvent;
          element ??= document.body.appendChild(document.createElement('audio'));
          element.autoplay = true;
          element.style.display = 'none';
          element.srcObject = streams[0] ?? new MediaStream([track]);
          void element.play().catch(() => undefined);
        },
        detachRemote: () => {
          element?.remove();
          element = null;
        },
      };
