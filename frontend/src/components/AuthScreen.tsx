import React, { useEffect, useState } from 'react'
import { Globe, Lock, Radio, ShieldCheck, UserPlus, Wifi } from 'lucide-react'
import { api } from '../services/api'
import {
  getClientMode,
  getCustomServerUrl,
  hasStoredClientMode,
  setClientMode,
  setCustomServerUrl,
} from '../services/config'
import type { AuthSession, CommunicationMode, NetworkInfo } from '../types'
import { ResqnetLogo } from './ResqnetLogo'

interface AuthScreenProps {
  onAuthenticated: (session: AuthSession, mode: CommunicationMode) => void
}

export const AuthScreen: React.FC<AuthScreenProps> = ({ onAuthenticated }) => {
  const [authTab, setAuthTab] = useState<'login' | 'register'>('register')
  const [mode, setMode] = useState<CommunicationMode>(getClientMode())
  const [serverUrl, setServerUrl] = useState<string>(getCustomServerUrl())
  const [networkInfo, setNetworkInfo] = useState<NetworkInfo | null>(null)
  const [serverReachable, setServerReachable] = useState<boolean | null>(null)

  const [username, setUsername] = useState('')
  const [displayName, setDisplayName] = useState('')
  const [password, setPassword] = useState('')
  const [deviceName, setDeviceName] = useState('')
  const [deviceId, setDeviceId] = useState('')
  const [error, setError] = useState<string | null>(null)
  const [loading, setLoading] = useState(false)

  const checkServer = async (urlOverride?: string) => {
    if (urlOverride !== undefined) {
      setCustomServerUrl(urlOverride)
    }
    try {
      const info = await api.getNetworkInfo()
      setNetworkInfo(info)
      setServerReachable(true)
      if (!hasStoredClientMode()) {
        setMode(info.mode)
      }
    } catch {
      setNetworkInfo(null)
      setServerReachable(false)
    }
  }

  useEffect(() => {
    void checkServer()
  }, [])

  const handleModeChange = (nextMode: CommunicationMode) => {
    setMode(nextMode)
    setClientMode(nextMode)
  }

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault()
    setError(null)
    setLoading(true)

    try {
      setClientMode(mode)
      setCustomServerUrl(mode === 'internet' ? serverUrl : '')

      if (authTab === 'register') {
        const res = await api.register({
          username: username.trim(),
          display_name: displayName.trim() || undefined,
          password,
          device_name: deviceName.trim(),
          device_id: deviceId.trim() || undefined,
          communication_mode: mode,
        })
        onAuthenticated({ token: res.access_token, user: res.user, device: res.device }, mode)
      } else {
        const res = await api.login({
          username: username.trim(),
          password,
          device_name: deviceName.trim(),
          device_id: deviceId.trim() || undefined,
          communication_mode: mode,
        })
        onAuthenticated({ token: res.access_token, user: res.user, device: res.device }, mode)
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Authentication failed.')
    } finally {
      setLoading(false)
    }
  }

  return (
    <div className="min-h-screen bg-navy-950 flex items-center justify-center p-4 lg:p-8">
      <div className="w-full max-w-4xl grid grid-cols-1 lg:grid-cols-5 rounded-2xl overflow-hidden border border-slate-800 bg-navy-900 shadow-2xl">
        {/* Left Info Column */}
        <div className="lg:col-span-2 bg-navy-950/80 border-b lg:border-b-0 lg:border-r border-slate-800 p-6 flex flex-col justify-between gap-6">
          <div>
            <div className="flex items-center gap-3">
              <ResqnetLogo size={40} />
              <div>
                <h1 className="text-lg font-bold tracking-wider text-white">RESQNET</h1>
                <p className="text-xs text-cyan-400 font-medium">Real-Time Emergency Communication</p>
              </div>
            </div>

            <p className="text-xs text-slate-400 mt-4 leading-relaxed">
              Connect rescue teams and devices in real time over a deployed Internet server or an offline Local Wi-Fi /
              Hotspot network with persistent SQLite message history and delivery confirmation.
            </p>

            {/* Mode selector */}
            <div className="mt-6">
              <div className="text-xs font-semibold uppercase tracking-wider text-slate-400 mb-2">
                Communication Mode
              </div>
              <div className="grid grid-cols-2 gap-2">
                <button
                  type="button"
                  onClick={() => handleModeChange('lan')}
                  className={`flex flex-col items-start gap-1 p-3 rounded-xl border text-left transition-colors ${
                    mode === 'lan'
                      ? 'bg-cyan-500/15 border-cyan-500/60 text-white'
                      : 'bg-navy-900 border-slate-800 text-slate-400 hover:text-slate-200'
                  }`}
                >
                  <Wifi className={`w-4 h-4 ${mode === 'lan' ? 'text-cyan-400' : 'text-slate-400'}`} />
                  <span className="text-xs font-semibold">Local Wi-Fi</span>
                  <span className="text-[10px] text-slate-400">Same LAN / Hotspot</span>
                </button>

                <button
                  type="button"
                  onClick={() => handleModeChange('internet')}
                  className={`flex flex-col items-start gap-1 p-3 rounded-xl border text-left transition-colors ${
                    mode === 'internet'
                      ? 'bg-blue-500/15 border-blue-500/60 text-white'
                      : 'bg-navy-900 border-slate-800 text-slate-400 hover:text-slate-200'
                  }`}
                >
                  <Globe className={`w-4 h-4 ${mode === 'internet' ? 'text-blue-400' : 'text-slate-400'}`} />
                  <span className="text-xs font-semibold">Internet</span>
                  <span className="text-[10px] text-slate-400">Public HTTPS / WSS</span>
                </button>
              </div>
            </div>

            {mode === 'internet' && (
              <div className="mt-4">
                <label className="block text-xs font-medium text-slate-300 mb-1">
                  Public Backend Server URL (optional)
                </label>
                <div className="flex gap-2">
                  <input
                    type="url"
                    value={serverUrl}
                    onChange={(e) => setServerUrl(e.target.value)}
                    placeholder="https://resqnet.yourdomain.com"
                    className="flex-1 px-3 py-2 rounded-lg bg-navy-900 border border-slate-700 text-xs text-white placeholder-slate-500 focus:outline-none focus:border-blue-500"
                  />
                  <button
                    type="button"
                    onClick={() => void checkServer(serverUrl)}
                    className="px-3 py-2 rounded-lg bg-navy-800 hover:bg-navy-700 border border-slate-700 text-xs text-slate-200"
                  >
                    Test
                  </button>
                </div>
                <p className="text-[11px] text-slate-500 mt-1.5">
                  Leave blank when visiting the deployed Render HTTPS URL directly — API and WSS WebSockets connect
                  automatically to this origin.
                </p>
              </div>
            )}
          </div>

          <div className="rounded-xl bg-navy-900 border border-slate-800 p-3.5 text-xs space-y-2">
            <div className="flex items-center justify-between">
              <span className="text-slate-400 font-medium">Backend Status</span>
              <span
                className={`font-semibold ${
                  serverReachable === true
                    ? 'text-emerald-400'
                    : serverReachable === false
                    ? 'text-red-400'
                    : 'text-slate-400'
                }`}
              >
                {serverReachable === true ? 'Reachable' : serverReachable === false ? 'Unreachable' : 'Checking...'}
              </span>
            </div>

            {networkInfo && networkInfo.lan_ips.length > 0 && (
              <div className="pt-2 border-t border-slate-800">
                <div className="text-[11px] text-slate-400 mb-1">Host LAN Address (Same Wi-Fi):</div>
                <div className="font-mono text-[11px] text-cyan-300 break-all">
                  http://{networkInfo.lan_ips[0]}:{window.location.port || networkInfo.port}
                </div>
              </div>
            )}

            <div className="flex items-center gap-1.5 text-[11px] text-slate-400 pt-1">
              <ShieldCheck className="w-3.5 h-3.5 text-cyan-400 shrink-0" />
              <span>Authenticated JWT + single-use WS tickets</span>
            </div>
          </div>
        </div>

        {/* Right Auth Form Column */}
        <div className="lg:col-span-3 p-6 lg:p-8">
          <div className="flex gap-2 p-1 rounded-xl bg-navy-950 border border-slate-800 mb-6">
            <button
              type="button"
              onClick={() => {
                setAuthTab('register')
                setError(null)
              }}
              className={`flex-1 flex items-center justify-center gap-2 py-2 rounded-lg text-xs font-semibold transition-colors ${
                authTab === 'register'
                  ? 'bg-cyan-500/20 text-cyan-200 border border-cyan-500/40'
                  : 'text-slate-400 hover:text-white'
              }`}
            >
              <UserPlus className="w-3.5 h-3.5" />
              <span>Register Operator & Device</span>
            </button>
            <button
              type="button"
              onClick={() => {
                setAuthTab('login')
                setError(null)
              }}
              className={`flex-1 flex items-center justify-center gap-2 py-2 rounded-lg text-xs font-semibold transition-colors ${
                authTab === 'login'
                  ? 'bg-cyan-500/20 text-cyan-200 border border-cyan-500/40'
                  : 'text-slate-400 hover:text-white'
              }`}
            >
              <Lock className="w-3.5 h-3.5" />
              <span>Sign In</span>
            </button>
          </div>

          <form onSubmit={handleSubmit} className="space-y-4">
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              <div>
                <label className="block text-xs font-medium text-slate-300 mb-1.5">Operator Username *</label>
                <input
                  type="text"
                  required
                  minLength={3}
                  maxLength={32}
                  value={username}
                  onChange={(e) => setUsername(e.target.value)}
                  placeholder="e.g. unit_alpha"
                  className="w-full px-3.5 py-2.5 rounded-lg bg-navy-950 border border-slate-700 text-sm text-white placeholder-slate-500 focus:outline-none focus:border-cyan-500"
                />
              </div>

              {authTab === 'register' ? (
                <div>
                  <label className="block text-xs font-medium text-slate-300 mb-1.5">Display Name</label>
                  <input
                    type="text"
                    maxLength={100}
                    value={displayName}
                    onChange={(e) => setDisplayName(e.target.value)}
                    placeholder="e.g. Rescue Team Alpha"
                    className="w-full px-3.5 py-2.5 rounded-lg bg-navy-950 border border-slate-700 text-sm text-white placeholder-slate-500 focus:outline-none focus:border-cyan-500"
                  />
                </div>
              ) : (
                <div>
                  <label className="block text-xs font-medium text-slate-300 mb-1.5">Password *</label>
                  <input
                    type="password"
                    required
                    minLength={6}
                    value={password}
                    onChange={(e) => setPassword(e.target.value)}
                    placeholder="Minimum 6 characters"
                    className="w-full px-3.5 py-2.5 rounded-lg bg-navy-950 border border-slate-700 text-sm text-white placeholder-slate-500 focus:outline-none focus:border-cyan-500"
                  />
                </div>
              )}
            </div>

            {authTab === 'register' && (
              <div>
                <label className="block text-xs font-medium text-slate-300 mb-1.5">Password *</label>
                <input
                  type="password"
                  required
                  minLength={6}
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  placeholder="Minimum 6 characters (hashed with bcrypt)"
                  className="w-full px-3.5 py-2.5 rounded-lg bg-navy-950 border border-slate-700 text-sm text-white placeholder-slate-500 focus:outline-none focus:border-cyan-500"
                />
              </div>
            )}

            <div className="pt-2 border-t border-slate-800/80">
              <div className="flex items-center gap-2 text-xs font-semibold text-cyan-300 mb-3">
                <Radio className="w-3.5 h-3.5" />
                <span>This Device Identification</span>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <div>
                  <label className="block text-xs font-medium text-slate-300 mb-1.5">Device Name *</label>
                  <input
                    type="text"
                    required
                    minLength={2}
                    maxLength={80}
                    value={deviceName}
                    onChange={(e) => setDeviceName(e.target.value)}
                    placeholder="e.g. Command Laptop"
                    className="w-full px-3.5 py-2.5 rounded-lg bg-navy-950 border border-slate-700 text-sm text-white placeholder-slate-500 focus:outline-none focus:border-cyan-500"
                  />
                </div>

                <div>
                  <label className="block text-xs font-medium text-slate-300 mb-1.5">
                    Custom Device ID (optional)
                  </label>
                  <input
                    type="text"
                    maxLength={64}
                    value={deviceId}
                    onChange={(e) => setDeviceId(e.target.value)}
                    placeholder="Auto-generated if blank"
                    className="w-full px-3.5 py-2.5 rounded-lg bg-navy-950 border border-slate-700 text-sm font-mono text-white placeholder-slate-500 focus:outline-none focus:border-cyan-500"
                  />
                </div>
              </div>
            </div>

            {error && (
              <div className="p-3 rounded-lg bg-red-500/15 border border-red-500/40 text-xs text-red-200">
                {error}
              </div>
            )}

            <button
              type="submit"
              disabled={loading}
              className="w-full py-2.5 px-4 rounded-lg bg-cyan-600 hover:bg-cyan-500 disabled:opacity-50 text-white font-semibold text-sm transition-colors shadow-lg shadow-cyan-950/50"
            >
              {loading
                ? 'Connecting...'
                : authTab === 'register'
                ? 'Create Account & Connect Device'
                : 'Sign In & Connect Device'}
            </button>
          </form>
        </div>
      </div>
    </div>
  )
}
