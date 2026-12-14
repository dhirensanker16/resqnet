import React from 'react'
import {
  AlertOctagon,
  Globe,
  LogOut,
  Menu,
  Volume2,
  VolumeX,
  Wifi,
  WifiOff,
} from 'lucide-react'
import type { AuthSession, CommunicationMode, NetworkInfo, WsConnectionState } from '../types'

interface TopHeaderProps {
  session: AuthSession
  mode: CommunicationMode
  networkInfo: NetworkInfo | null
  wsState: WsConnectionState
  soundMuted: boolean
  onToggleSound: () => void
  onOpenMobileNav: () => void
  onQuickSos: () => void
  onLogout: () => void
}

export const TopHeader: React.FC<TopHeaderProps> = ({
  session,
  mode,
  networkInfo,
  wsState,
  soundMuted,
  onToggleSound,
  onOpenMobileNav,
  onQuickSos,
  onLogout,
}) => {
  const isLan = mode === 'lan'
  const primaryLanIp = networkInfo?.lan_ips?.[0]

  const statusConfig: Record<WsConnectionState, { label: string; dot: string; pill: string }> = {
    connected: {
      label: 'Connected (WS Live)',
      dot: 'bg-emerald-400 animate-pulse',
      pill: 'bg-emerald-500/10 text-emerald-300 border-emerald-500/30',
    },
    connecting: {
      label: 'Connecting...',
      dot: 'bg-cyan-400 animate-pulse',
      pill: 'bg-cyan-500/10 text-cyan-300 border-cyan-500/30',
    },
    reconnecting: {
      label: 'Reconnecting...',
      dot: 'bg-amber-400 animate-pulse',
      pill: 'bg-amber-500/10 text-amber-300 border-amber-500/30',
    },
    disconnected: {
      label: 'Disconnected',
      dot: 'bg-red-400',
      pill: 'bg-red-500/10 text-red-300 border-red-500/30',
    },
  }

  const st = statusConfig[wsState]

  return (
    <header className="h-16 bg-navy-900/95 border-b border-slate-800/90 px-4 lg:px-6 flex items-center justify-between gap-3 shrink-0">
      <div className="flex items-center gap-3 min-w-0">
        <button
          onClick={onOpenMobileNav}
          className="lg:hidden p-2 rounded-lg text-slate-300 hover:text-white hover:bg-navy-800"
          aria-label="Open menu"
        >
          <Menu className="w-5 h-5" />
        </button>

        <div className="hidden sm:flex items-center gap-2">
          <span className="text-sm font-bold tracking-wider text-white">RESQNET</span>
          <span className="text-slate-600">/</span>
        </div>

        {/* Mode badge */}
        <div
          className={`flex items-center gap-2 px-2.5 py-1 rounded-md border text-xs font-medium truncate ${
            isLan
              ? 'bg-cyan-500/10 text-cyan-300 border-cyan-500/30'
              : 'bg-blue-500/10 text-blue-300 border-blue-500/30'
          }`}
          title={
            isLan
              ? 'Local Wi-Fi / Hotspot mode (no internet required)'
              : 'Internet Server mode (requires reachable backend)'
          }
        >
          {isLan ? <Wifi className="w-3.5 h-3.5 shrink-0" /> : <Globe className="w-3.5 h-3.5 shrink-0" />}
          <span className="truncate">
            {isLan
              ? `LOCAL WI-FI${primaryLanIp ? ` · ${primaryLanIp}` : ''}`
              : 'INTERNET MODE'}
          </span>
        </div>

        {/* Live WS status */}
        <div className={`hidden md:flex items-center gap-2 px-2.5 py-1 rounded-md border text-xs font-medium ${st.pill}`}>
          {wsState === 'disconnected' ? (
            <WifiOff className="w-3.5 h-3.5" />
          ) : (
            <span className={`w-2 h-2 rounded-full ${st.dot}`} />
          )}
          <span>{st.label}</span>
        </div>
      </div>

      <div className="flex items-center gap-2.5">
        <button
          onClick={onQuickSos}
          className="flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-red-600 hover:bg-red-500 text-white text-xs font-bold tracking-wide shadow-sm transition-colors"
          title="Broadcast immediate SOS alert to all connected devices"
        >
          <AlertOctagon className="w-3.5 h-3.5" />
          <span>SOS</span>
        </button>

        <button
          onClick={onToggleSound}
          className="p-2 rounded-lg text-slate-400 hover:text-white hover:bg-navy-800 border border-slate-800"
          title={soundMuted ? 'Unmute emergency alert sound' : 'Mute emergency alert sound'}
        >
          {soundMuted ? <VolumeX className="w-4 h-4" /> : <Volume2 className="w-4 h-4 text-cyan-400" />}
        </button>

        <div className="hidden sm:flex items-center gap-2.5 pl-2.5 pr-3 py-1.5 rounded-lg bg-navy-950 border border-slate-800">
          <div className="w-2 h-2 rounded-full bg-emerald-400" />
          <div className="text-left leading-tight">
            <div className="text-xs font-semibold text-white truncate max-w-[140px]">
              {session.device.device_name}
            </div>
            <div className="text-[10px] font-mono text-slate-400">
              {session.user.username} · {session.device.device_id}
            </div>
          </div>
        </div>

        <button
          onClick={onLogout}
          className="p-2 rounded-lg text-slate-400 hover:text-red-300 hover:bg-red-500/10 border border-slate-800 transition-colors"
          title="Sign out"
        >
          <LogOut className="w-4 h-4" />
        </button>
      </div>
    </header>
  )
}
