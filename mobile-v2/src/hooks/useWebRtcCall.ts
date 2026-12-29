import { useCallback, useEffect, useRef, useState } from 'react';
import { Platform } from 'react-native';
import Constants from 'expo-constants';
import { fetchIceServers, wsUrl } from '../api/client';

export type RtcCallState = 'idle' | 'calling' | 'connecting' | 'connected' | 'error';

interface IceServerConfig {
  urls: string | string[];
  username?: string;
  credential?: string;
}

const DEFAULT_ICE_SERVERS: IceServerConfig[] = [
  {
    urls: [
      'stun:stun.l.google.com:19302',
      'stun:stun1.l.google.com:19302',
      'stun:stun.cloudflare.com:3478',
    ],
  },
];

interface RtcApi {
  RTCPeerConnection: typeof RTCPeerConnection;
  RTCSessionDescription: typeof RTCSessionDescription;
  RTCIceCandidate: typeof RTCIceCandidate;
  mediaDevices: MediaDevices;
}

async function loadRtcApi(): Promise<RtcApi> {
  if (Platform.OS === 'web') {
    return {
      RTCPeerConnection: window.RTCPeerConnection,
      RTCSessionDescription: window.RTCSessionDescription,
      RTCIceCandidate: window.RTCIceCandidate,
      mediaDevices: navigator.mediaDevices,
    };
  }
  if (Constants.executionEnvironment === 'storeClient') {
    throw new Error('WebRTC native calls require the Android APK or Dev Build (not Expo Go).');
  }
  const mod = await import('react-native-webrtc');
  return {
    RTCPeerConnection: mod.RTCPeerConnection as unknown as typeof RTCPeerConnection,
    RTCSessionDescription: mod.RTCSessionDescription as unknown as typeof RTCSessionDescription,
    RTCIceCandidate: mod.RTCIceCandidate as unknown as typeof RTCIceCandidate,
    mediaDevices: mod.mediaDevices as unknown as MediaDevices,
  };
}

function int16ToBase64(buf: ArrayBuffer): string {
  const bytes = new Uint8Array(buf);
  let bin = '';
  for (let i = 0; i < bytes.length; i++) {
    bin += String.fromCharCode(bytes[i]);
  }
  return btoa(bin);
}

function base64ToFloat32(b64: string): Float32Array {
  const bin = atob(b64);
  const bytes = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) {
    bytes[i] = bin.charCodeAt(i);
  }
  const int16 = new Int16Array(bytes.buffer);
  const out = new Float32Array(int16.length);
  for (let i = 0; i < int16.length; i++) {
    out[i] = int16[i] / 32768;
  }
  return out;
}

export function useWebRtcCall(role: 'staff' | 'patient') {
  const [callState, setCallState] = useState<RtcCallState>('idle');
  const [activeJourneyId, setActiveJourneyId] = useState<string | null>(null);
  const [isMuted, setIsMuted] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [usingRelay, setUsingRelay] = useState(false);

  const pcRef = useRef<RTCPeerConnection | null>(null);
  const wsRef = useRef<WebSocket | null>(null);
  const localStreamRef = useRef<MediaStream | null>(null);
  const webAudioElRef = useRef<HTMLAudioElement | null>(null);
  const pendingCandidatesRef = useRef<RTCIceCandidateInit[]>([]);
  const keepaliveRef = useRef<ReturnType<typeof setInterval> | null>(null);
  const epochRef = useRef(0);
  const isMutedRef = useRef(false);

  // Web PCM fallback relay refs
  const relayActiveRef = useRef(false);
  const relayCtxRef = useRef<AudioContext | null>(null);
  const relayProcRef = useRef<ScriptProcessorNode | null>(null);
  const relayNextPlayRef = useRef(0);

  const stopRelay = useCallback(() => {
    relayActiveRef.current = false;
    setUsingRelay(false);
    if (relayProcRef.current) {
      try {
        relayProcRef.current.disconnect();
      } catch {}
      relayProcRef.current = null;
    }
    if (relayCtxRef.current) {
      relayCtxRef.current.close().catch(() => {});
      relayCtxRef.current = null;
    }
    relayNextPlayRef.current = 0;
  }, []);

  const startWebRelay = useCallback((stream: MediaStream, ws: WebSocket) => {
    if (Platform.OS !== 'web' || relayActiveRef.current || ws.readyState !== WebSocket.OPEN) return;
    try {
      const AudioCtx =
        window.AudioContext ||
        (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
      const ctx = new AudioCtx({ sampleRate: 16000 });
      const src = ctx.createMediaStreamSource(stream);
      const proc = ctx.createScriptProcessor(2048, 1, 1);
      const silent = ctx.createGain();
      silent.gain.value = 0;

      proc.onaudioprocess = (ev) => {
        if (!relayActiveRef.current || isMutedRef.current || ws.readyState !== WebSocket.OPEN) return;
        const ch = ev.inputBuffer.getChannelData(0);
        const pcm = new Int16Array(ch.length);
        for (let i = 0; i < ch.length; i++) {
          const s = Math.max(-1, Math.min(1, ch[i]));
          pcm[i] = s < 0 ? s * 0x8000 : s * 0x7fff;
        }
        ws.send(JSON.stringify({ type: 'pcm_audio', payload: { b64: int16ToBase64(pcm.buffer) } }));
      };

      src.connect(proc);
      proc.connect(silent);
      silent.connect(ctx.destination);
      relayCtxRef.current = ctx;
      relayProcRef.current = proc;
      relayActiveRef.current = true;
      relayNextPlayRef.current = ctx.currentTime;
      setUsingRelay(true);
      setCallState('connected');
    } catch {}
  }, []);

  const playRelayChunk = useCallback((b64: string) => {
    if (Platform.OS !== 'web') return;
    const ctx = relayCtxRef.current;
    if (!ctx || ctx.state === 'closed') return;
    const floats = base64ToFloat32(b64);
    const buf = ctx.createBuffer(1, floats.length, 16000);
    buf.getChannelData(0).set(floats);
    const src = ctx.createBufferSource();
    src.buffer = buf;
    src.connect(ctx.destination);
    const startAt = Math.max(ctx.currentTime, relayNextPlayRef.current);
    src.start(startAt);
    relayNextPlayRef.current = startAt + buf.duration;
  }, []);

  const cleanup = useCallback(() => {
    epochRef.current += 1;
    if (keepaliveRef.current) {
      clearInterval(keepaliveRef.current);
      keepaliveRef.current = null;
    }
    stopRelay();
    if (wsRef.current) {
      const old = wsRef.current;
      wsRef.current = null;
      try {
        old.onopen = null;
        old.onmessage = null;
        old.onerror = null;
        old.onclose = null;
        old.close();
      } catch {}
    }
    if (pcRef.current) {
      try {
        pcRef.current.onicecandidate = null;
        pcRef.current.ontrack = null;
        pcRef.current.onconnectionstatechange = null;
        pcRef.current.oniceconnectionstatechange = null;
        pcRef.current.close();
      } catch {}
      pcRef.current = null;
    }
    if (localStreamRef.current) {
      localStreamRef.current.getTracks().forEach((t) => t.stop());
      localStreamRef.current = null;
    }
    if (Platform.OS === 'web' && webAudioElRef.current) {
      try {
        webAudioElRef.current.pause();
        webAudioElRef.current.srcObject = null;
        webAudioElRef.current.remove();
      } catch {}
      webAudioElRef.current = null;
    }
    pendingCandidatesRef.current = [];
    isMutedRef.current = false;
    setIsMuted(false);
    setActiveJourneyId(null);
    setCallState('idle');
  }, [stopRelay]);

  useEffect(() => {
    return () => cleanup();
  }, [cleanup]);

  const getIceServers = useCallback(async (): Promise<RTCConfiguration['iceServers']> => {
    try {
      const res = await fetchIceServers();
      return res.iceServers?.length ? res.iceServers : DEFAULT_ICE_SERVERS;
    } catch {
      return DEFAULT_ICE_SERVERS;
    }
  }, []);

  const bindPcEvents = useCallback(
    (pc: RTCPeerConnection, stream: MediaStream, ws: WebSocket, myEpoch: number) => {
      pc.ontrack = (ev) => {
        if (epochRef.current !== myEpoch) return;
        if (Platform.OS === 'web') {
          if (!webAudioElRef.current) {
            const el = document.createElement('audio');
            el.autoplay = true;
            el.style.display = 'none';
            document.body.appendChild(el);
            webAudioElRef.current = el;
          }
          webAudioElRef.current.srcObject = ev.streams?.[0] ?? new MediaStream([ev.track]);
          webAudioElRef.current.play().catch(() => {});
        }
        // On react-native-webrtc, remote audio tracks play automatically through device audio routing
        setCallState('connected');
      };

      pc.onicecandidate = (ev) => {
        if (epochRef.current !== myEpoch) return;
        if (ev.candidate && ws.readyState === WebSocket.OPEN) {
          const cand =
            typeof ev.candidate.toJSON === 'function' ? ev.candidate.toJSON() : ev.candidate;
          ws.send(JSON.stringify({ type: 'ice', payload: { candidate: cand } }));
        }
      };

      pc.oniceconnectionstatechange = () => {
        if (epochRef.current !== myEpoch) return;
        const st = pc.iceConnectionState;
        if (st === 'connected' || st === 'completed') {
          setCallState('connected');
        } else if (st === 'failed') {
          startWebRelay(stream, ws);
        }
      };

      pc.onconnectionstatechange = () => {
        if (epochRef.current !== myEpoch) return;
        if (pc.connectionState === 'connected') {
          setCallState('connected');
        } else if (pc.connectionState === 'failed') {
          startWebRelay(stream, ws);
        }
      };
    },
    [startWebRelay]
  );

  const flushCandidates = useCallback(
    async (pc: RTCPeerConnection, rtc: RtcApi) => {
      const queued = [...pendingCandidatesRef.current];
      pendingCandidatesRef.current = [];
      for (const c of queued) {
        try {
          await pc.addIceCandidate(new rtc.RTCIceCandidate(c));
        } catch {}
      }
    },
    []
  );

  const startCall = useCallback(
    async (journeyId: string, staffName = 'Front-Desk Staff') => {
      cleanup();
      const myEpoch = epochRef.current;
      setErrorMsg(null);
      setActiveJourneyId(journeyId);
      setCallState('calling');

      try {
        const rtc = await loadRtcApi();
        const stream = await rtc.mediaDevices.getUserMedia({ audio: true, video: false });
        if (epochRef.current !== myEpoch) {
          stream.getTracks().forEach((t) => t.stop());
          return;
        }
        localStreamRef.current = stream;

        const iceServers = await getIceServers();
        const pc = new rtc.RTCPeerConnection({ iceServers });
        pcRef.current = pc;
        stream.getTracks().forEach((track) => pc.addTrack(track, stream));

        const ws = new WebSocket(wsUrl(`/ws/rtc/${encodeURIComponent(journeyId)}?role=${role}`));
        wsRef.current = ws;
        bindPcEvents(pc, stream, ws, myEpoch);

        ws.onopen = () => {
          if (epochRef.current !== myEpoch) return;
          keepaliveRef.current = setInterval(() => {
            if (ws.readyState === WebSocket.OPEN) ws.send(JSON.stringify({ type: 'ping' }));
          }, 15000);
          ws.send(JSON.stringify({ type: 'call_request', payload: { staff_name: staffName } }));
        };

        ws.onmessage = async (ev) => {
          if (epochRef.current !== myEpoch || typeof ev.data !== 'string') return;
          try {
            const msg = JSON.parse(ev.data) as { type: string; payload?: Record<string, unknown> };
            if (msg.type === 'ready') {
              setCallState('connecting');
              const offer = await pc.createOffer({ offerToReceiveAudio: true });
              await pc.setLocalDescription(offer);
              ws.send(JSON.stringify({ type: 'offer', payload: { sdp: offer } }));
            } else if (msg.type === 'answer' && msg.payload?.sdp) {
              await pc.setRemoteDescription(
                new rtc.RTCSessionDescription(msg.payload.sdp as RTCSessionDescriptionInit)
              );
              await flushCandidates(pc, rtc);
            } else if (msg.type === 'ice' && msg.payload?.candidate) {
              const cand = msg.payload.candidate as RTCIceCandidateInit;
              if (pc.remoteDescription) {
                await pc.addIceCandidate(new rtc.RTCIceCandidate(cand));
              } else {
                pendingCandidatesRef.current.push(cand);
              }
            } else if (msg.type === 'pcm_audio' && msg.payload?.b64) {
              startWebRelay(stream, ws);
              playRelayChunk(String(msg.payload.b64));
            } else if (msg.type === 'hangup') {
              cleanup();
            }
          } catch {}
        };

        ws.onerror = () => {
          if (epochRef.current === myEpoch) {
            setErrorMsg('WebRTC signaling connection failed');
            setCallState('error');
          }
        };
      } catch (err) {
        setErrorMsg(err instanceof Error ? err.message : 'Unable to start call');
        setCallState('error');
      }
    },
    [bindPcEvents, cleanup, flushCandidates, getIceServers, playRelayChunk, role, startWebRelay]
  );

  const answerCall = useCallback(
    async (journeyId: string) => {
      cleanup();
      const myEpoch = epochRef.current;
      setErrorMsg(null);
      setActiveJourneyId(journeyId);
      setCallState('connecting');

      try {
        const rtc = await loadRtcApi();
        const stream = await rtc.mediaDevices.getUserMedia({ audio: true, video: false });
        if (epochRef.current !== myEpoch) {
          stream.getTracks().forEach((t) => t.stop());
          return;
        }
        localStreamRef.current = stream;

        const iceServers = await getIceServers();
        const pc = new rtc.RTCPeerConnection({ iceServers });
        pcRef.current = pc;
        stream.getTracks().forEach((track) => pc.addTrack(track, stream));

        const ws = new WebSocket(wsUrl(`/ws/rtc/${encodeURIComponent(journeyId)}?role=${role}`));
        wsRef.current = ws;
        bindPcEvents(pc, stream, ws, myEpoch);

        ws.onopen = () => {
          if (epochRef.current !== myEpoch) return;
          keepaliveRef.current = setInterval(() => {
            if (ws.readyState === WebSocket.OPEN) ws.send(JSON.stringify({ type: 'ping' }));
          }, 15000);
          ws.send(JSON.stringify({ type: 'ready', payload: {} }));
        };

        ws.onmessage = async (ev) => {
          if (epochRef.current !== myEpoch || typeof ev.data !== 'string') return;
          try {
            const msg = JSON.parse(ev.data) as { type: string; payload?: Record<string, unknown> };
            if (msg.type === 'offer' && msg.payload?.sdp) {
              await pc.setRemoteDescription(
                new rtc.RTCSessionDescription(msg.payload.sdp as RTCSessionDescriptionInit)
              );
              await flushCandidates(pc, rtc);
              const answer = await pc.createAnswer();
              await pc.setLocalDescription(answer);
              ws.send(JSON.stringify({ type: 'answer', payload: { sdp: answer } }));
            } else if (msg.type === 'ice' && msg.payload?.candidate) {
              const cand = msg.payload.candidate as RTCIceCandidateInit;
              if (pc.remoteDescription) {
                await pc.addIceCandidate(new rtc.RTCIceCandidate(cand));
              } else {
                pendingCandidatesRef.current.push(cand);
              }
            } else if (msg.type === 'pcm_audio' && msg.payload?.b64) {
              startWebRelay(stream, ws);
              playRelayChunk(String(msg.payload.b64));
            } else if (msg.type === 'hangup') {
              cleanup();
            }
          } catch {}
        };

        ws.onerror = () => {
          if (epochRef.current === myEpoch) {
            setErrorMsg('WebRTC signaling connection failed');
            setCallState('error');
          }
        };
      } catch (err) {
        setErrorMsg(err instanceof Error ? err.message : 'Unable to answer call');
        setCallState('error');
      }
    },
    [bindPcEvents, cleanup, flushCandidates, getIceServers, playRelayChunk, role, startWebRelay]
  );

  const endCall = useCallback(() => {
    if (wsRef.current && wsRef.current.readyState === WebSocket.OPEN) {
      try {
        wsRef.current.send(JSON.stringify({ type: 'hangup', payload: {} }));
      } catch {}
    }
    cleanup();
  }, [cleanup]);

  const toggleMute = useCallback(() => {
    const next = !isMutedRef.current;
    isMutedRef.current = next;
    setIsMuted(next);
    if (localStreamRef.current) {
      localStreamRef.current.getAudioTracks().forEach((t) => {
        t.enabled = !next;
      });
    }
  }, []);

  return {
    callState,
    activeJourneyId,
    isMuted,
    errorMsg,
    usingRelay,
    startCall,
    answerCall,
    endCall,
    toggleMute,
  };
}
