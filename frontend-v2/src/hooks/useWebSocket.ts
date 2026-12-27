import { useEffect, useRef, useCallback, useState } from 'react'
import { isStaticPagesHost, wsUrl } from '../lib/api'

export function useWebSocket(path: string, onMessage: (data: unknown) => void, enabled = true) {
  const ws = useRef<WebSocket | null>(null)
  const [connected, setConnected] = useState(false)
  const onMessageRef = useRef(onMessage)

  useEffect(() => {
    onMessageRef.current = onMessage
  }, [onMessage])

  useEffect(() => {
    if (!enabled || isStaticPagesHost()) return
    let active = true
    let retryTimer: ReturnType<typeof setTimeout> | null = null
    let attempt = 0

    const connect = () => {
      if (!active || ws.current?.readyState === WebSocket.OPEN) return
      const socket = new WebSocket(wsUrl(path))
      socket.onopen = () => {
        attempt = 0
        if (active) setConnected(true)
      }
      socket.onclose = () => {
        if (active) {
          setConnected(false)
          const delay = Math.min(12000, 3000 * Math.pow(1.5, attempt))
          attempt += 1
          retryTimer = setTimeout(connect, delay)
        }
      }
      socket.onerror = () => socket.close()
      socket.onmessage = (e) => {
        try {
          onMessageRef.current(JSON.parse(e.data))
        } catch {
          /* noop */
        }
      }
      ws.current = socket
    }

    connect()
    return () => {
      active = false
      if (retryTimer) clearTimeout(retryTimer)
      ws.current?.close()
      ws.current = null
    }
  }, [path, enabled])

  const send = useCallback((data: unknown) => {
    if (ws.current?.readyState === WebSocket.OPEN) ws.current.send(JSON.stringify(data))
  }, [])

  return { connected, send, ws }
}
