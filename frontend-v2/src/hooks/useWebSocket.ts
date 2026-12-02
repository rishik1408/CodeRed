import { useEffect, useRef, useCallback, useState } from 'react'
import { isStaticPagesHost, wsUrl } from '../lib/api'

export function useWebSocket(path: string, onMessage: (data: unknown) => void, enabled = true) {
  const ws = useRef<WebSocket | null>(null)
  const [connected, setConnected] = useState(false)

  const connect = useCallback(() => {
    if (!enabled || isStaticPagesHost() || ws.current?.readyState === WebSocket.OPEN) return
    const socket = new WebSocket(wsUrl(path))
    socket.onopen    = () => setConnected(true)
    socket.onclose   = () => {
      setConnected(false)
      if (!isStaticPagesHost()) setTimeout(connect, 3000)
    }
    socket.onerror   = () => socket.close()
    socket.onmessage = (e) => { try { onMessage(JSON.parse(e.data)) } catch { /* noop */ } }
    ws.current = socket
  }, [path, enabled, onMessage])

  useEffect(() => {
    if (isStaticPagesHost()) return
    connect()
    return () => ws.current?.close()
  }, [connect])

  const send = useCallback((data: unknown) => {
    if (ws.current?.readyState === WebSocket.OPEN) ws.current.send(JSON.stringify(data))
  }, [])

  return { connected, send, ws }
}
