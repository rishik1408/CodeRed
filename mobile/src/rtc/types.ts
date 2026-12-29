export interface IceServer {
  urls: string | string[];
  username?: string;
  credential?: string;
}

export interface SdpInit {
  type: string;
  sdp: string;
}

export interface StreamLike {
  getTracks(): { stop(): void; enabled: boolean }[];
}

/** The part of RTCPeerConnection that browsers and react-native-webrtc share. */
export interface PeerLike {
  signalingState: string;
  connectionState: string;
  iceConnectionState: string;
  localDescription: unknown;
  remoteDescription: unknown;
  createOffer(options?: { iceRestart?: boolean }): Promise<SdpInit>;
  createAnswer(): Promise<SdpInit>;
  setLocalDescription(sdp: SdpInit): Promise<void>;
  setRemoteDescription(sdp: unknown): Promise<void>;
  addIceCandidate(candidate: unknown): Promise<void>;
  close(): void;
  onicecandidate: ((ev: { candidate: { toJSON(): unknown } | null }) => void) | null;
  ontrack: ((ev: unknown) => void) | null;
  onconnectionstatechange: (() => void) | null;
  oniceconnectionstatechange: (() => void) | null;
}

export interface WebRtcAdapter {
  getMicrophone(): Promise<StreamLike>;
  createPeer(iceServers: IceServer[]): PeerLike;
  addStream(peer: PeerLike, stream: StreamLike): void;
  description(init: SdpInit): unknown;
  candidate(init: unknown): unknown;
  attachRemote(trackEvent: unknown): void;
  detachRemote(): void;
}
