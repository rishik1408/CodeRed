import { useCallback, useEffect, useRef, useState } from 'react';
import { Platform } from 'react-native';
import { setAudioModeAsync } from 'expo-audio';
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

  const setupPeerConnection = useCallback(
    async (stream: MediaStream, ws: WebSocket) => {
      const iceServers = await getIceServers();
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
          ws.send(JSON.stringify({ type: 'ice', payload: { candidate: ev.candidate.toJSON() } }));
        }
      };

      pc.onconnectionstatechange = () => {
        if (pc.connectionState === 'connected') {
          setCallState('connected');
        } else if (pc.connectionState === 'failed' || pc.connectionState === 'disconnected') {
          cleanup();
        }
      };

      return pc;
    },
    [cleanup, getIceServers]
  );

  const startCall = useCallback(
    async (journeyId: string, staffName = 'Front-Desk Staff') => {
      if (role !== 'staff') return;
      cleanup();
      setErrorMsg(null);
      setActiveJourneyId(journeyId);
      setCallState('calling');

      if (!hasWebRtcSupport()) {
        // Expo Go native runtime lacks RTCPeerConnection; still send call_request via signaling WS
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
        if (Platform.OS !== 'web') {
          await setAudioModeAsync({ playsInSilentMode: true, allowsRecording: true }).catch(() => {});
        }
        const stream = await navigator.mediaDevices.getUserMedia({
          audio:
            Platform.OS === 'web'
              ? { echoCancellation: true, noiseSuppression: true, autoGainControl: true }
              : true,
        });
        localStreamRef.current = stream;

        const ws = new WebSocket(getRtcWsUrl(journeyId, 'staff'));
        wsRef.current = ws;
        const pc = await setupPeerConnection(stream, ws);

        const sendOffer = async () => {
          if (pc.signalingState !== 'stable') return;
          const offer = await pc.createOffer();
          await pc.setLocalDescription(offer);
          if (ws.readyState === WebSocket.OPEN) {
            ws.send(JSON.stringify({ type: 'offer', payload: { sdp: offer, staff_name: staffName } }));
          }
        };

        ws.onopen = () => {
          ws.send(JSON.stringify({ type: 'call_request', payload: { staff_name: staffName } }));
        };

        ws.onmessage = async (ev) => {
          try {
            const msg = JSON.parse(String(ev.data)) as {
              type: string;
              role?: string;
              payload?: { sdp?: RTCSessionDescriptionInit; candidate?: RTCIceCandidateInit };
            };
            if (msg.type === 'peer_joined' && msg.role === 'patient') {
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
    [cleanup, role, setupPeerConnection]
  );

  const answerCall = useCallback(
    async (journeyId: string) => {
      cleanup();
      setErrorMsg(null);
      setActiveJourneyId(journeyId);
      setCallState('connecting');

      if (!hasWebRtcSupport()) {
        // Fallback for Expo Go native runtime: open web portal for live 2-way WebRTC audio
        setCallState('idle');
        setActiveJourneyId(null);
        await WebBrowser.openBrowserAsync('https://cove-arogyacare.vercel.app');
        return;
      }

      try {
        if (Platform.OS !== 'web') {
          await setAudioModeAsync({ playsInSilentMode: true, allowsRecording: true }).catch(() => {});
        }
        const stream = await navigator.mediaDevices.getUserMedia({
          audio:
            Platform.OS === 'web'
              ? { echoCancellation: true, noiseSuppression: true, autoGainControl: true }
              : true,
        });
        localStreamRef.current = stream;

        const ws = new WebSocket(getRtcWsUrl(journeyId, 'patient'));
        wsRef.current = ws;
        const pc = await setupPeerConnection(stream, ws);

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
                ws.send(JSON.stringify({ type: 'answer', payload: { sdp: answer } }));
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
    [cleanup, setupPeerConnection]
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
