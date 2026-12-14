import React, { useState } from 'react'
import { Check, Copy, Globe, Lock, Server, ShieldAlert, Wifi } from 'lucide-react'
import { getCustomServerUrl, setClientMode, setCustomServerUrl } from '../services/config'
import type { AuthSession, CommunicationMode, NetworkInfo } from '../types'

interface SettingsPageProps {
  session: AuthSession
  mode: CommunicationMode
  networkInfo: NetworkInfo | null
  onChangeMode: (nextMode: CommunicationMode) => void
  onReconnectWs: () => void
  onRefreshNetworkInfo: () => Promise<void>
}

export const SettingsPage: React.FC<SettingsPageProps> = ({
  session,
  mode,
  networkInfo,
  onChangeMode,
  onReconnectWs,
  onRefreshNetworkInfo,
}) => {
  const [serverUrl, setServerUrl] = useState(getCustomServerUrl())
  const [savedNotice, setSavedNotice] = useState<string | null>(null)
  const [copiedIp, setCopiedIp] = useState<string | null>(null)

  const currentPort = window.location.port || String(networkInfo?.port ?? 8000)

  const handleModeSwitch = (next: CommunicationMode) => {
    setClientMode(next)
    onChangeMode(next)
    if (next === 'lan') {
      setCustomServerUrl('')
      setServerUrl('')
    }
    setSavedNotice(`Switched communication mode to ${next === 'lan' ? 'Local Wi-Fi (LAN)' : 'Internet Server'}.`)
  }

  const handleSaveServerUrl = async (e: React.FormEvent) => {
    e.preventDefault()
    setCustomServerUrl(serverUrl)
    await onRefreshNetworkInfo()
    onReconnectWs()
    setSavedNotice('Updated backend server URL and refreshed WebSocket connection.')
  }

  const copyText = async (text: string) => {
    try {
      await navigator.clipboard.writeText(text)
      setCopiedIp(text)
      setTimeout(() => setCopiedIp(null), 2000)
    } catch {
      // ignore clipboard errors
    }
  }

  return (
    <div className="space-y-6 max-w-4xl">
      {/* Device & Operator Identity */}
      <div className="p-5 rounded-xl bg-navy-900 border border-slate-800/90 space-y-4">
        <h2 className="text-sm font-semibold text-white">Operator & Device Profile</h2>
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 text-xs">
          <div className="p-3 rounded-lg bg-navy-950 border border-slate-800">
            <div className="text-slate-400">Operator</div>
            <div className="text-sm font-semibold text-white mt-0.5">
              {session.user.display_name} (@{session.user.username})
            </div>
          </div>
          <div className="p-3 rounded-lg bg-navy-950 border border-slate-800">
            <div className="text-slate-400">Active Device</div>
            <div className="text-sm font-semibold text-white mt-0.5">{session.device.device_name}</div>
            <div className="text-[11px] font-mono text-cyan-300 mt-0.5">{session.device.device_id}</div>
          </div>
        </div>
      </div>

      {/* Mode A vs Mode B Configuration */}
      <div className="p-5 rounded-xl bg-navy-900 border border-slate-800/90 space-y-4">
        <div>
          <h2 className="text-sm font-semibold text-white">Communication Mode Configuration</h2>
          <p className="text-xs text-slate-400 mt-0.5">
            Select how this terminal connects to the RESQNET backend.
          </p>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
          <button
            type="button"
            onClick={() => handleModeSwitch('lan')}
            className={`p-4 rounded-xl border text-left transition-colors ${
              mode === 'lan'
                ? 'bg-cyan-500/15 border-cyan-500/60 text-white'
                : 'bg-navy-950 border-slate-800 text-slate-400 hover:text-slate-200'
            }`}
          >
            <div className="flex items-center gap-2 font-semibold text-sm">
              <Wifi className="w-4 h-4 text-cyan-400" />
              <span>Mode B: Local Wi-Fi / Hotspot (LAN)</span>
            </div>
            <p className="text-xs text-slate-400 mt-1.5 leading-relaxed">
              Communicates directly with the host computer on the same Wi-Fi router or mobile hotspot without internet.
              Requires an active local Wi-Fi/hotspot link.
            </p>
          </button>

          <button
            type="button"
            onClick={() => handleModeSwitch('internet')}
            className={`p-4 rounded-xl border text-left transition-colors ${
              mode === 'internet'
                ? 'bg-blue-500/15 border-blue-500/60 text-white'
                : 'bg-navy-950 border-slate-800 text-slate-400 hover:text-slate-200'
            }`}
          >
            <div className="flex items-center gap-2 font-semibold text-sm">
              <Globe className="w-4 h-4 text-blue-400" />
              <span>Mode A: Internet Server (HTTPS / WSS)</span>
            </div>
            <p className="text-xs text-slate-400 mt-1.5 leading-relaxed">
              Connects devices across different networks through a publicly deployed backend over HTTPS and secure
              WebSockets (WSS).
            </p>
          </button>
        </div>

        {mode === 'lan' ? (
          <div className="p-4 rounded-xl bg-navy-950 border border-slate-800 space-y-3">
            <div className="flex items-center gap-2 text-xs font-semibold text-cyan-300">
              <Server className="w-4 h-4" />
              <span>Host Local Network Addresses (Detected by Backend)</span>
            </div>

            {networkInfo?.lan_ips?.length ? (
              <div className="space-y-2">
                {networkInfo.lan_ips.map((ip) => {
                  const url = `http://${ip}:${currentPort}`
                  return (
                    <div
                      key={ip}
                      className="flex items-center justify-between gap-3 px-3 py-2 rounded-lg bg-navy-900 border border-slate-800"
                    >
                      <code className="text-xs font-mono text-cyan-300">{url}</code>
                      <button
                        type="button"
                        onClick={() => void copyText(url)}
                        className="flex items-center gap-1 px-2.5 py-1 rounded bg-navy-800 hover:bg-navy-700 text-[11px] text-slate-200"
                      >
                        {copiedIp === url ? <Check className="w-3 h-3 text-emerald-400" /> : <Copy className="w-3 h-3" />}
                        <span>{copiedIp === url ? 'Copied' : 'Copy'}</span>
                      </button>
                    </div>
                  )
                })}
                <ol className="list-decimal list-inside text-xs text-slate-400 space-y-1 pt-1">
                  <li>Connect the second laptop or phone to the exact same Wi-Fi network or mobile hotspot.</li>
                  <li>Open the URL above in the second device&apos;s browser.</li>
                  <li>Register a second operator account &amp; device, then send real-time messages.</li>
                </ol>
              </div>
            ) : (
              <p className="text-xs text-amber-300">
                No active LAN IPv4 address was detected. Connect the host computer to Wi-Fi or a hotspot and refresh.
              </p>
            )}
          </div>
        ) : (
          <form onSubmit={handleSaveServerUrl} className="p-4 rounded-xl bg-navy-950 border border-slate-800 space-y-3">
            <label className="block text-xs font-semibold text-blue-300">
              Public Backend URL (HTTPS recommended for production)
            </label>
            <div className="flex flex-wrap gap-2">
              <input
                type="url"
                value={serverUrl}
                onChange={(e) => setServerUrl(e.target.value)}
                placeholder="https://resqnet.yourdomain.com (leave blank for same-origin)"
                className="flex-1 min-w-[220px] px-3 py-2 rounded-lg bg-navy-900 border border-slate-700 text-xs text-white placeholder-slate-500 focus:outline-none focus:border-blue-500"
              />
              <button
                type="submit"
                className="px-4 py-2 rounded-lg bg-blue-600 hover:bg-blue-500 text-white text-xs font-semibold"
              >
                Save & Reconnect
              </button>
            </div>
            <p className="text-[11px] text-slate-400">
              Cross-network Internet communication requires deploying the RESQNET backend to a reachable host with TLS
              (HTTPS / WSS).
            </p>
          </form>
        )}

        {savedNotice && (
          <div className="px-3 py-2 rounded-lg bg-emerald-500/10 border border-emerald-500/30 text-xs text-emerald-300">
            {savedNotice}
          </div>
        )}
      </div>

      {/* Security & Architecture Notes */}
      <div className="p-5 rounded-xl bg-navy-900 border border-slate-800/90 space-y-3">
        <div className="flex items-center gap-2 text-sm font-semibold text-white">
          <Lock className="w-4 h-4 text-cyan-400" />
          <span>Security & Transport Transparency</span>
        </div>
        <ul className="text-xs text-slate-400 space-y-1.5 list-disc list-inside leading-relaxed">
          <li>Passwords are hashed with bcrypt (12 rounds) and never stored or returned in plaintext.</li>
          <li>REST endpoints verify JWT bearer tokens and device ownership on every request.</li>
          <li>WebSocket connections authenticate via single-use, 60-second tickets issued to the device owner.</li>
          <li>
            Transport security: Internet deployments should terminate TLS (HTTPS + WSS) at a reverse proxy (Caddy,
            Nginx, or cloud platform). Messages are stored in SQLite on the server and are not client-side end-to-end
            encrypted.
          </li>
        </ul>
        <div className="flex items-start gap-2 p-3 rounded-lg bg-amber-500/10 border border-amber-500/30 text-xs text-amber-200">
          <ShieldAlert className="w-4 h-4 shrink-0 mt-0.5 text-amber-400" />
          <span>
            Physical network requirement: Local Wi-Fi mode operates without internet, but still requires a working Wi-Fi
            router or hotspot connecting the participating devices.
          </span>
        </div>
      </div>
    </div>
  )
}
