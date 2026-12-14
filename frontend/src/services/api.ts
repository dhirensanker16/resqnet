import { getApiBaseUrl } from './config'
import type {
  AuthSession,
  CommunicationMode,
  Device,
  Message,
  MessagePriority,
  MonitorStats,
  NetworkInfo,
} from '../types'

async function request<T>(
  path: string,
  options: RequestInit = {},
  token?: string
): Promise<T> {
  const base = getApiBaseUrl()
  const headers: Record<string, string> = {
    'Content-Type': 'application/json',
    ...((options.headers as Record<string, string>) || {}),
  }
  if (token) {
    headers['Authorization'] = `Bearer ${token}`
  }

  const res = await fetch(`${base}${path}`, {
    ...options,
    headers,
  })

  if (!res.ok) {
    let detail = `Request failed (${res.status})`
    try {
      const body = await res.json()
      if (typeof body?.detail === 'string') {
        detail = body.detail
      }
    } catch {
      // ignore non-json error bodies
    }
    throw new Error(detail)
  }

  return (await res.json()) as T
}

export const api = {
  getNetworkInfo(): Promise<NetworkInfo> {
    return request<NetworkInfo>('/api/network/info')
  },

  register(payload: {
    username: string
    display_name?: string
    password: string
    device_name: string
    device_id?: string
    communication_mode: CommunicationMode
  }): Promise<{ access_token: string; user: AuthSession['user']; device: Device }> {
    return request('/api/auth/register', {
      method: 'POST',
      body: JSON.stringify(payload),
    })
  },

  login(payload: {
    username: string
    password: string
    device_name: string
    device_id?: string
    communication_mode: CommunicationMode
  }): Promise<{ access_token: string; user: AuthSession['user']; device: Device }> {
    return request('/api/auth/login', {
      method: 'POST',
      body: JSON.stringify(payload),
    })
  },

  issueWsTicket(token: string, deviceId: string): Promise<{ ticket: string; device_id: string }> {
    return request(
      '/api/auth/ws-ticket',
      {
        method: 'POST',
        body: JSON.stringify({ device_id: deviceId }),
      },
      token
    )
  },

  getDevices(token: string): Promise<{ devices: Device[] }> {
    return request('/api/devices', {}, token)
  },

  registerDevice(
    token: string,
    payload: { device_name: string; device_id?: string; communication_mode: CommunicationMode }
  ): Promise<{ device: Device }> {
    return request(
      '/api/devices/register',
      {
        method: 'POST',
        body: JSON.stringify(payload),
      },
      token
    )
  },

  getConversation(token: string, myDeviceId: string, peerDeviceId: string): Promise<{ messages: Message[] }> {
    const params = new URLSearchParams({ device_id: myDeviceId })
    return request(`/api/messages/conversation/${encodeURIComponent(peerDeviceId)}?${params.toString()}`, {}, token)
  },

  sendMessageHttp(
    token: string,
    payload: {
      sender_device_id: string
      recipient_device_id?: string | null
      content: string
      priority: MessagePriority
      is_broadcast: boolean
      is_sos: boolean
      message_id: string
      communication_mode: CommunicationMode
    }
  ): Promise<{ message: Message; duplicate: boolean }> {
    return request(
      '/api/messages/send',
      {
        method: 'POST',
        body: JSON.stringify(payload),
      },
      token
    )
  },

  getHistory(
    token: string,
    filters: { q?: string; priority?: string; status?: string; device_id?: string }
  ): Promise<{ messages: Message[] }> {
    const params = new URLSearchParams()
    if (filters.q) params.set('q', filters.q)
    if (filters.priority) params.set('priority', filters.priority)
    if (filters.status) params.set('status', filters.status)
    if (filters.device_id) params.set('device_id', filters.device_id)
    const qs = params.toString()
    return request(`/api/messages/history${qs ? `?${qs}` : ''}`, {}, token)
  },

  getAlerts(token: string): Promise<{ alerts: Message[] }> {
    return request('/api/alerts', {}, token)
  },

  acknowledgeAlert(token: string, messageId: string, deviceId: string): Promise<{ alert: Message }> {
    return request(
      `/api/alerts/${encodeURIComponent(messageId)}/acknowledge`,
      {
        method: 'POST',
        body: JSON.stringify({ device_id: deviceId }),
      },
      token
    )
  },

  getMonitorStats(token: string, deviceId?: string): Promise<MonitorStats> {
    const qs = deviceId ? `?device_id=${encodeURIComponent(deviceId)}` : ''
    return request(`/api/monitor/stats${qs}`, {}, token)
  },
}
