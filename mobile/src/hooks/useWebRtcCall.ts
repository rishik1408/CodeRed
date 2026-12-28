import { useCallback, useEffect, useRef, useState } from 'react';
import { Platform } from 'react-native';
import { requestRecordingPermissionsAsync, setAudioModeAsync } from 'expo-audio';
import * as WebBrowser from 'expo-web-browser';

import { coveApi, getRtcWsUrl } from '@/api/client';

// Register react-native-webrtc globals (RTCPeerConnection, mediaDevices, etc.) on native dev/APK builds
if (Platform.OS !== 'web') {
  try {
    // eslint-disable-next-line @typescript-eslint/no-require-imports
    const webrtc = require('react-native-webrtc') as { registerGlobals?: () => void };
    webrtc.registerGlobals?.();
  } catch {
    // Expo Go without custom dev client does not include native WebRTC module
  }
}

export type RtcCallState = 'idle' | 'calling' | 'connecting' | 'connected' | 'error';

interface UseWebRtcCallReturn {
  callState: RtcCallState;
  activeJourneyId: string | null;
  isMuted: boolean;
  errorMsg: string | null;
  supportsNativeWebRtc: boolean;
  startCall: (journeyId: string, staffName?: string) => Promise<void>;
  answerCall: (journeyId: string) => Promise<void>;
  endCall: () => void;
  toggleMute: () => void;
}

const DEFAULT_ICE_SERVERS: RTCIceServer[] = [
  { urls: ['stun:stun.l.google.com:19302', 'stun:stun1.l.google.com:19302'] },
];

function hasWebRtcSupport(): boolean {
  return (
    typeof globalThis.RTCPeerConnection !== 'undefined' &&
    typeof navigator !== 'undefined' &&
    Boolean(navigator.mediaDevices?.getUserMedia)
  );
}

function serializeCandidate(candidate: RTCIceCandidate): RTCIceCandidateInit {
  if (typeof candidate.toJSON === 'function') {
    return candidate.toJSON();
  }
  return {
    candidate: candidate.candidate,
    sdpMid: candidate.sdpMid ?? undefined,
    sdpMLineIndex: candidate.sdpMLineIndex ?? undefined,
  };
}

export function useWebRtcCall(role: 'staff' | 'patient'): UseWebRtcCallReturn {
  const [callState, setCallState] = useState<RtcCallState>('idle');
  const [activeJourneyId, setActiveJourneyId] = useState<string | null>(null);
  const [isMuted, setIsMuted] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  const pcRef = useRef<RTCPeerConnection | null>(null);
  const wsRef = useRef<WebSocket | null>(null);
  const localStreamRef = useRef<MediaStream | null>(null);
  const audioElRef = useRef<HTMLAudioElement | null>(null);
  const pendingCandidatesRef = useRef<RTCIceCandidateInit[]>([]);

  const supportsNativeWebRtc = hasWebRtcSupport();

  const cleanup = useCallback(() => {
    if (wsRef.current) {
      try {
        wsRef.current.close();
      } catch {
        // ignore
      }
      wsRef.current = null;
    }
    if (pcRef.current) {
      try {
        pcRef.current.close();
      } catch {
        // ignore
      }
      pcRef.current = null;
    }
    if (localStreamRef.current) {
      localStreamRef.current.getTracks().forEach((t) => t.stop());
      localStreamRef.current = null;
    }
    if (audioElRef.current) {
      try {
        audioElRef.current.srcObject = null;
      } catch {
        // ignore
      }
    }
    pendingCandidatesRef.current = [];
    setIsMuted(false);
    setActiveJourneyId(null);
    setCallState('idle');
  }, []);

  useEffect(() => {
    return () => {
      cleanup();
    };
  }, [cleanup]);

  const getIceServers = useCallback(async (): Promise<RTCIceServer[]> => {
    try {
      const res = await coveApi.iceServers();
      return res.iceServers?.length ? (res.iceServers as RTCIceServer[]) : DEFAULT_ICE_SERVERS;
    } catch {
      return DEFAULT_ICE_SERVERS;
    }
  }, []);

  const acquireMicStream = useCallback(async (): Promise<MediaStream> => {
    if (Platform.OS !== 'web') {
      const perm = await requestRecordingPermissionsAsync();
      if (!perm.granted) {
        throw new Error('Microphone permission is required for live voice calls.');
      }
      await setAudioModeAsync({
        playsInSilentMode: true,
        allowsRecording: true,
        shouldRouteThroughEarpiece: false,
      }).catch(() => {});
    }
    return navigator.mediaDevices.getUserMedia({
      audio:
        Platform.OS === 'web'
          ? { echoCancellation: true, noiseSuppression: true, autoGainControl: true }
          : true,
    });
  }, []);

  const createPeerConnection = useCallback(
    (stream: MediaStream, ws: WebSocket, iceServers: RTCIceServer[]) => {
      const pc = new RTCPeerConnection({ iceServers });
      pcRef.current = pc;

      stream.getTracks().forEach((track) => {
        pc.addTrack(track, stream);
      });

      pc.ontrack = (ev) => {
        if (Platform.OS === 'web' && typeof Audio !== 'undefined') {
          if (!audioElRef.current) {
            audioElRef.current = new Audio();
            audioElRef.current.autoplay = true;
          }
          const [remoteStream] = ev.streams;
          if (remoteStream) {
            audioElRef.current.srcObject = remoteStream;
            audioElRef.current.play().catch(() => {});
          }
        }
        setCallState('connected');
      };

      pc.onicecandidate = (ev) => {
        if (ev.candidate && ws.readyState === WebSocket.OPEN) {
          ws.send(
            JSON.stringify({
              type: 'ice',
              payload: { candidate: serializeCandidate(ev.candidate) },
            })
          );
        }
      };

      pc.oniceconnectionstatechange = () => {
        const state = pc.iceConnectionState;
        if (state === 'connected' || state === 'completed') {
          setCallState('connected');
        } else if (state === 'failed' || state === 'closed') {
          cleanup();
        }
      };

      pc.onconnectionstatechange = () => {
        if (pc.connectionState === 'connected') {
          setCallState('connected');
        } else if (pc.connectionState === 'failed' || pc.connectionState === 'closed') {
          cleanup();
        }
      };

      return pc;
    },
    [cleanup]
  );

  const startCall = useCallback(
    async (journeyId: string, staffName = 'Front-Desk Staff') => {
      if (role !== 'staff') return;
      cleanup();
      setErrorMsg(null);
      setActiveJourneyId(journeyId);
      setCallState('calling');

      if (!hasWebRtcSupport()) {
        const ws = new WebSocket(getRtcWsUrl(journeyId, 'staff'));
        wsRef.current = ws;
        ws.onopen = () => {
          ws.send(JSON.stringify({ type: 'call_request', payload: { staff_name: staffName } }));
        };
        ws.onmessage = (ev) => {
          try {
            const msg = JSON.parse(String(ev.data)) as { type?: string };
            if (msg.type === 'peer_joined') {
              setErrorMsg(
                'Patient answered! Opening web voice bridge for 2-way WebRTC audio (Expo Go has no native WebRTC module).'
              );
              void WebBrowser.openBrowserAsync('https://cove-arogyacare.vercel.app');
            } else if (msg.type === 'hangup' || msg.type === 'peer_left') {
              cleanup();
            }
          } catch {
            // ignore
          }
        };
        ws.onerror = () => {
          setErrorMsg('WebRTC signaling connection failed.');
          setCallState('error');
        };
        return;
      }

      try {
        const [stream, iceServers] = await Promise.all([acquireMicStream(), getIceServers()]);
        localStreamRef.current = stream;

        // Create WebSocket and attach handlers synchronously before any further awaits
        const ws = new WebSocket(getRtcWsUrl(journeyId, 'staff'));
        wsRef.current = ws;
        const pc = createPeerConnection(stream, ws, iceServers);

        const sendOffer = async () => {
          if (pc.signalingState === 'have-local-offer' && pc.localDescription) {
            if (ws.readyState === WebSocket.OPEN) {
              ws.send(
                JSON.stringify({
                  type: 'offer',
                  payload: {
                    sdp: { type: pc.localDescription.type, sdp: pc.localDescription.sdp },
                    staff_name: staffName,
                  },
                })
              );
            }
            return;
          }
          if (pc.signalingState !== 'stable') return;
          const offer = await pc.createOffer({
            offerToReceiveAudio: true,
            offerToReceiveVideo: false,
          } as RTCOfferOptions);
          await pc.setLocalDescription(offer);
          if (ws.readyState === WebSocket.OPEN) {
            ws.send(
              JSON.stringify({
                type: 'offer',
                payload: {
                  sdp: { type: offer.type, sdp: offer.sdp },
                  staff_name: staffName,
                },
              })
            );
          }
        };

        const sendCallRequest = () => {
          ws.send(JSON.stringify({ type: 'call_request', payload: { staff_name: staffName } }));
        };

        ws.onopen = sendCallRequest;
        if (ws.readyState === WebSocket.OPEN) {
          sendCallRequest();
        }

        ws.onmessage = async (ev) => {
          try {
            const msg = JSON.parse(String(ev.data)) as {
              type: string;
              role?: string;
              payload?: { sdp?: RTCSessionDescriptionInit; candidate?: RTCIceCandidateInit };
            };
            if ((msg.type === 'peer_joined' && msg.role === 'patient') || msg.type === 'peer_ready') {
              setCallState('connecting');
              await sendOffer();
            } else if (msg.type === 'answer' && msg.payload?.sdp) {
              await pc.setRemoteDescription(new RTCSessionDescription(msg.payload.sdp));
              for (const c of pendingCandidatesRef.current) {
                await pc.addIceCandidate(new RTCIceCandidate(c)).catch(() => {});
              }
              pendingCandidatesRef.current = [];
            } else if (msg.type === 'ice' && msg.payload?.candidate) {
              if (pc.remoteDescription) {
                await pc.addIceCandidate(new RTCIceCandidate(msg.payload.candidate)).catch(() => {});
              } else {
                pendingCandidatesRef.current.push(msg.payload.candidate);
              }
            } else if (msg.type === 'hangup' || msg.type === 'peer_left') {
              cleanup();
            }
          } catch {
            // ignore
          }
        };

        ws.onerror = () => {
          setErrorMsg('WebRTC signaling connection failed.');
          setCallState('error');
        };
      } catch (err) {
        setErrorMsg(err instanceof Error ? err.message : 'Microphone access denied.');
        setCallState('error');
      }
    },
    [acquireMicStream, cleanup, createPeerConnection, getIceServers, role]
  );

  const answerCall = useCallback(
    async (journeyId: string) => {
      cleanup();
      setErrorMsg(null);
      setActiveJourneyId(journeyId);
      setCallState('connecting');

      if (!hasWebRtcSupport()) {
        setCallState('idle');
        setActiveJourneyId(null);
        await WebBrowser.openBrowserAsync('https://cove-arogyacare.vercel.app');
        return;
      }

      try {
        const [stream, iceServers] = await Promise.all([acquireMicStream(), getIceServers()]);
        localStreamRef.current = stream;

        // Create WebSocket and attach onmessage synchronously
        const ws = new WebSocket(getRtcWsUrl(journeyId, 'patient'));
        wsRef.current = ws;
        const pc = createPeerConnection(stream, ws, iceServers);

        const notifyReady = () => {
          if (ws.readyState === WebSocket.OPEN) {
            ws.send(JSON.stringify({ type: 'peer_ready', payload: {} }));
          }
        };
        ws.onopen = notifyReady;
        if (ws.readyState === WebSocket.OPEN) {
          notifyReady();
        }

        ws.onmessage = async (ev) => {
          try {
            const msg = JSON.parse(String(ev.data)) as {
              type: string;
              payload?: { sdp?: RTCSessionDescriptionInit; candidate?: RTCIceCandidateInit };
            };
            if (msg.type === 'offer' && msg.payload?.sdp) {
              await pc.setRemoteDescription(new RTCSessionDescription(msg.payload.sdp));
              for (const c of pendingCandidatesRef.current) {
                await pc.addIceCandidate(new RTCIceCandidate(c)).catch(() => {});
              }
              pendingCandidatesRef.current = [];
              const answer = await pc.createAnswer();
              await pc.setLocalDescription(answer);
              if (ws.readyState === WebSocket.OPEN) {
                ws.send(
                  JSON.stringify({
                    type: 'answer',
                    payload: { sdp: { type: answer.type, sdp: answer.sdp } },
                  })
                );
              }
            } else if (msg.type === 'ice' && msg.payload?.candidate) {
              if (pc.remoteDescription) {
                await pc.addIceCandidate(new RTCIceCandidate(msg.payload.candidate)).catch(() => {});
              } else {
                pendingCandidatesRef.current.push(msg.payload.candidate);
              }
            } else if (msg.type === 'hangup' || msg.type === 'peer_left') {
              cleanup();
            }
          } catch {
            // ignore
          }
        };

        ws.onerror = () => {
          setErrorMsg('Could not connect live voice call.');
          setCallState('error');
        };
      } catch (err) {
        setErrorMsg(err instanceof Error ? err.message : 'Microphone access denied.');
        setCallState('error');
      }
    },
    [acquireMicStream, cleanup, createPeerConnection, getIceServers]
  );

  const endCall = useCallback(() => {
    if (wsRef.current && wsRef.current.readyState === WebSocket.OPEN) {
      try {
        wsRef.current.send(JSON.stringify({ type: 'hangup', payload: {} }));
      } catch {
        // ignore
      }
    }
    cleanup();
  }, [cleanup]);

  const toggleMute = useCallback(() => {
    if (!localStreamRef.current) return;
    setIsMuted((prev) => {
      const next = !prev;
      localStreamRef.current?.getAudioTracks().forEach((t) => {
        t.enabled = !next;
      });
      return next;
    });
  }, []);

  return {
    callState,
    activeJourneyId,
    isMuted,
    errorMsg,
    supportsNativeWebRtc,
    startCall,
    answerCall,
    endCall,
    toggleMute,
  };
}
