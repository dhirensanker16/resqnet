import { useCallback, useEffect, useRef, useState } from 'react'
import { api } from '../services/api'
import { getWsBaseUrl } from '../services/config'
import type {
  AuthSession,
  CommunicationMode,
  Device,
  Message,
  MessagePriority,
  ReceiptSummary,
  TransmissionPulse,
  WsConnectionState,
} from '../types'

interface UseResqnetSocketOptions {
  session: AuthSession | null
  onIncomingMessage: (msg: Message, isQueuedDelivery: boolean) => void
  onMessageAck: (msg: Message) => void
  onDeliveryStatusUpdate: (
    messageId: string,
    status: Message['status'],
    deliveredAt: string | null,
    receiptSummary: ReceiptSummary | null
  ) => void
  onDevicePresence: (device: Device) => void
  onTransmissionPulse: (pulse: TransmissionPulse) => void
  onAlertAcknowledged: (msg: Message) => void
  onWsError: (detail: string, clientMessageId?: string) => void
}

export function useResqnetSocket({
  session,
  onIncomingMessage,
  onMessageAck,
  onDeliveryStatusUpdate,
  onDevicePresence,
  onTransmissionPulse,
  onAlertAcknowledged,
  onWsError,
}: UseResqnetSocketOptions) {
  const [wsState, setWsState] = useState<WsConnectionState>('disconnected')
  const [activeSessionId, setActiveSessionId] = useState<string | null>(null)
  const [reconnectAttempt, setReconnectAttempt] = useState(0)
  const [lastHeartbeatAt, setLastHeartbeatAt] = useState<string | null>(null)

  const wsRef = useRef<WebSocket | null>(null)
  const reconnectTimerRef = useRef<number | null>(null)
  const pingTimerRef = useRef<number | null>(null)
  const manualCloseRef = useRef(false)

  // Keep latest callbacks in refs so socket doesn't reconnect on handler re-renders
  const handlersRef = useRef({
    onIncomingMessage,
    onMessageAck,
    onDeliveryStatusUpdate,
    onDevicePresence,
    onTransmissionPulse,
    onAlertAcknowledged,
    onWsError,
  })
  handlersRef.current = {
    onIncomingMessage,
    onMessageAck,
    onDeliveryStatusUpdate,
    onDevicePresence,
    onTransmissionPulse,
    onAlertAcknowledged,
    onWsError,
  }

  const cleanupTimers = useCallback(() => {
    if (reconnectTimerRef.current !== null) {
      window.clearTimeout(reconnectTimerRef.current)
      reconnectTimerRef.current = null
    }
    if (pingTimerRef.current !== null) {
      window.clearInterval(pingTimerRef.current)
      pingTimerRef.current = null
    }
  }, [])

  const connect = useCallback(
    async (attempt = 0) => {
      if (!session) return
      cleanupTimers()
      manualCloseRef.current = false
      setWsState(attempt === 0 ? 'connecting' : 'reconnecting')

      try {
        const { ticket } = await api.issueWsTicket(session.token, session.device.device_id)
        if (manualCloseRef.current) return

        const wsUrl = `${getWsBaseUrl()}/ws/${encodeURIComponent(session.device.device_id)}?ticket=${encodeURIComponent(ticket)}`
        const socket = new WebSocket(wsUrl)
        wsRef.current = socket

        socket.onopen = () => {
          setWsState('connected')
          setReconnectAttempt(0)
          pingTimerRef.current = window.setInterval(() => {
            if (socket.readyState === WebSocket.OPEN) {
              socket.send(JSON.stringify({ type: 'ping' }))
            }
          }, 25000)
        }

        socket.onmessage = (event) => {
          try {
            const frame = JSON.parse(event.data)
            const h = handlersRef.current
            switch (frame.type) {
              case 'ws_ready':
                setActiveSessionId(frame.session_id || null)
                setLastHeartbeatAt(frame.server_time || new Date().toISOString())
                break
              case 'pong':
                setLastHeartbeatAt(frame.server_time || new Date().toISOString())
                break
              case 'incoming_message':
                if (frame.message?.message_id) {
                  // Automatically confirm actual receipt back to server
                  if (socket.readyState === WebSocket.OPEN) {
                    socket.send(
                      JSON.stringify({
                        type: 'delivery_ack',
                        message_id: frame.message.message_id,
                      })
                    )
                  }
                  h.onIncomingMessage(frame.message as Message, Boolean(frame.is_queued_delivery))
                }
                break
              case 'message_ack':
                if (frame.message) {
                  h.onMessageAck(frame.message as Message)
                }
                break
              case 'delivery_status_update':
                h.onDeliveryStatusUpdate(
                  frame.message_id,
                  frame.status,
                  frame.delivered_at || null,
                  frame.receipt_summary || null
                )
                break
              case 'device_presence':
                if (frame.device) {
                  h.onDevicePresence(frame.device as Device)
                }
                break
              case 'transmission_activity':
                h.onTransmissionPulse({
                  message_id: frame.message_id,
                  sender_device_id: frame.sender_device_id,
                  recipient_device_id: frame.recipient_device_id ?? null,
                  target_device_ids: frame.target_device_ids || [],
                  priority: frame.priority || 'normal',
                  is_sos: Boolean(frame.is_sos),
                  expires_at: Date.now() + 2600,
                })
                break
              case 'alert_acknowledged':
                if (frame.message) {
                  h.onAlertAcknowledged(frame.message as Message)
                }
                break
              case 'error':
                h.onWsError(frame.detail || 'WebSocket error', frame.client_message_id)
                break
              default:
                break
            }
          } catch {
            // ignore malformed frame
          }
        }

        socket.onclose = (ev) => {
          cleanupTimers()
          wsRef.current = null
          setActiveSessionId(null)
          if (manualCloseRef.current || ev.code === 4000 || ev.code === 4001) {
            setWsState('disconnected')
            return
          }
          const nextAttempt = attempt + 1
          setReconnectAttempt(nextAttempt)
          setWsState('reconnecting')
          const delayMs = Math.min(10000, 1000 * Math.pow(2, Math.min(attempt, 3)))
          reconnectTimerRef.current = window.setTimeout(() => {
            void connect(nextAttempt)
          }, delayMs)
        }

        socket.onerror = () => {
          // onclose handles reconnection
        }
      } catch {
        const nextAttempt = attempt + 1
        setReconnectAttempt(nextAttempt)
        setWsState('reconnecting')
        const delayMs = Math.min(10000, 1500 * Math.pow(2, Math.min(attempt, 3)))
        reconnectTimerRef.current = window.setTimeout(() => {
          void connect(nextAttempt)
        }, delayMs)
      }
    },
    [session, cleanupTimers]
  )

  useEffect(() => {
    if (!session) {
      manualCloseRef.current = true
      cleanupTimers()
      if (wsRef.current) {
        wsRef.current.close()
        wsRef.current = null
      }
      setWsState('disconnected')
      setActiveSessionId(null)
      return
    }

    void connect(0)

    return () => {
      manualCloseRef.current = true
      cleanupTimers()
      if (wsRef.current) {
        wsRef.current.close()
        wsRef.current = null
      }
    }
  }, [session, connect, cleanupTimers])

  const sendMessage = useCallback(
    async (payload: {
      message_id: string
      recipient_device_id?: string | null
      content: string
      priority: MessagePriority
      is_broadcast: boolean
      is_sos: boolean
      communication_mode: CommunicationMode
    }): Promise<Message | null> => {
      const socket = wsRef.current
      if (socket && socket.readyState === WebSocket.OPEN) {
        socket.send(
          JSON.stringify({
            type: 'send_message',
            ...payload,
          })
        )
        return null
      }

      if (!session) {
        throw new Error('Not authenticated')
      }

      const res = await api.sendMessageHttp(session.token, {
        sender_device_id: session.device.device_id,
        ...payload,
      })
      return res.message
    },
    [session]
  )

  const reconnectNow = useCallback(() => {
    if (!session) return
    if (wsRef.current) {
      manualCloseRef.current = true
      wsRef.current.close()
      wsRef.current = null
    }
    void connect(0)
  }, [session, connect])

  return {
    wsState,
    activeSessionId,
    reconnectAttempt,
    lastHeartbeatAt,
    sendMessage,
    reconnectNow,
  }
}
