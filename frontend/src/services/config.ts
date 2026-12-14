import type { AuthSession, CommunicationMode } from '../types'

const SERVER_URL_KEY = 'resqnet_server_url'
const CLIENT_MODE_KEY = 'resqnet_client_mode'
const AUTH_SESSION_KEY = 'resqnet_auth_session'

export function normalizeServerUrl(raw: string): string {
  const trimmed = raw.trim().replace(/\/+$/, '')
  if (!trimmed) return ''
  return trimmed
}

export function getCustomServerUrl(): string {
  return normalizeServerUrl(localStorage.getItem(SERVER_URL_KEY) || '')
}

export function setCustomServerUrl(url: string): void {
  const cleaned = normalizeServerUrl(url)
  if (!cleaned) {
    localStorage.removeItem(SERVER_URL_KEY)
  } else {
    localStorage.setItem(SERVER_URL_KEY, cleaned)
  }
}

export function hasStoredClientMode(): boolean {
  const stored = localStorage.getItem(CLIENT_MODE_KEY)
  return stored === 'internet' || stored === 'lan'
}

export function getClientMode(): CommunicationMode {
  const stored = localStorage.getItem(CLIENT_MODE_KEY)
  if (stored === 'internet' || stored === 'lan') {
    return stored
  }
  return window.location.protocol === 'https:' ? 'internet' : 'lan'
}

export function setClientMode(mode: CommunicationMode): void {
  localStorage.setItem(CLIENT_MODE_KEY, mode)
}

export function getApiBaseUrl(): string {
  const custom = getCustomServerUrl()
  if (custom) return custom
  return ''
}

export function getWsBaseUrl(): string {
  const custom = getCustomServerUrl()
  if (custom) {
    if (custom.startsWith('https://')) {
      return 'wss://' + custom.slice('https://'.length)
    }
    if (custom.startsWith('http://')) {
      return 'ws://' + custom.slice('http://'.length)
    }
    return custom
  }
  const proto = window.location.protocol === 'https:' ? 'wss:' : 'ws:'
  return `${proto}//${window.location.host}`
}

export function loadAuthSession(): AuthSession | null {
  try {
    const raw = sessionStorage.getItem(AUTH_SESSION_KEY)
    if (!raw) return null
    const parsed = JSON.parse(raw) as AuthSession
    if (!parsed?.token || !parsed?.device?.device_id || !parsed?.user?.username) {
      return null
    }
    return parsed
  } catch {
    return null
  }
}

export function saveAuthSession(session: AuthSession | null): void {
  if (!session) {
    sessionStorage.removeItem(AUTH_SESSION_KEY)
    return
  }
  sessionStorage.setItem(AUTH_SESSION_KEY, JSON.stringify(session))
}
