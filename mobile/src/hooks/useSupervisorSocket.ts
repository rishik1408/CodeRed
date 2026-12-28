import { useEffect, useRef, useState } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import * as Haptics from 'expo-haptics';

import { getSupervisorWsUrl } from '@/api/client';

export function useSupervisorSocket(enabled = true) {
  const queryClient = useQueryClient();
  const [isLive, setIsLive] = useState(false);
  const [lastEventLabel, setLastEventLabel] = useState<string | null>(null);
  const wsRef = useRef<WebSocket | null>(null);

  useEffect(() => {
    if (!enabled) return;

    let stopped = false;
    let reconnectTimer: ReturnType<typeof setTimeout> | null = null;

    const connect = () => {
      if (stopped) return;
      const ws = new WebSocket(getSupervisorWsUrl());
      wsRef.current = ws;

      ws.onopen = () => {
        if (!stopped) setIsLive(true);
      };

      ws.onclose = () => {
        if (stopped) return;
        setIsLive(false);
        reconnectTimer = setTimeout(connect, 4000);
      };

      ws.onerror = () => {
        if (!stopped) setIsLive(false);
      };

      ws.onmessage = (event) => {
        try {
          const msg = JSON.parse(String(event.data)) as {
            type: string;
            payload?: Record<string, unknown>;
          };
          setLastEventLabel(msg.type.replace(/_/g, ' '));

          if (msg.type === 'escalation_alert') {
            void Haptics.notificationAsync(Haptics.NotificationFeedbackType.Warning);
          }

          void queryClient.invalidateQueries({ queryKey: ['supervisor-analytics'] });
          void queryClient.invalidateQueries({ queryKey: ['supervisor-escalations'] });
          void queryClient.invalidateQueries({ queryKey: ['supervisor-journeys'] });
          void queryClient.invalidateQueries({ queryKey: ['supervisor-patients'] });
          void queryClient.invalidateQueries({ queryKey: ['hospital-overview'] });
          void queryClient.invalidateQueries({ queryKey: ['audit-logs'] });
          if (msg.payload?.journey_id) {
            void queryClient.invalidateQueries({
              queryKey: ['journey-detail', String(msg.payload.journey_id)],
            });
          }
        } catch {
          // ignore non-json message
        }
      };
    };

    connect();

    return () => {
      stopped = true;
      if (reconnectTimer) clearTimeout(reconnectTimer);
      try {
        wsRef.current?.close();
      } catch {
        // ignore
      }
    };
  }, [enabled, queryClient]);

  return { isLive, lastEventLabel };
}
