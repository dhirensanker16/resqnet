import React from 'react'
import {
  Activity,
  AlertOctagon,
  Clock,
  Globe,
  MessageSquare,
  Radio,
  Send,
  Wifi,
} from 'lucide-react'
import { NetworkGraph } from '../components/NetworkGraph'
import { formatRelativeTime, formatTimeOnly } from '../services/format'
import type { CommunicationMode, Device, MonitorStats, NavTab, NetworkInfo, TransmissionPulse } from '../types'

interface DashboardPageProps {
  devices: Device[]
  currentDeviceId: string
  mode: CommunicationMode
  networkInfo: NetworkInfo | null
  stats: MonitorStats | null
  pulses: TransmissionPulse[]
  onNavigate: (tab: NavTab) => void
  onSelectDeviceForChat: (deviceId: string) => void
  onTriggerSos: () => void
}

export const DashboardPage: React.FC<DashboardPageProps> = ({
  devices,
  currentDeviceId,
  mode,
  networkInfo,
  stats,
  pulses,
  onNavigate,
  onSelectDeviceForChat,
  onTriggerSos,
}) => {
  const onlineCount = devices.filter((d) => d.connection_status === 'online').length
  const connectedCount = stats?.active_ws_connections ?? onlineCount
  const pendingCount = stats?.pending_messages ?? 0
  const unackAlerts = stats?.unacknowledged_alerts ?? 0
  const recentEvents = stats?.recent_events ?? []

  return (
    <div className="space-y-6">
      {/* Top KPI Cards */}
      <div className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-4 gap-4">
        <div className="p-4 rounded-xl bg-navy-900 border border-slate-800/90">
          <div className="flex items-center justify-between">
            <span className="text-xs font-medium text-slate-400">Connected Devices</span>
            <Radio className="w-4 h-4 text-cyan-400" />
          </div>
          <div className="text-2xl font-bold text-white mt-2">{connectedCount}</div>
          <div className="text-xs text-slate-400 mt-1">
            {devices.length} total registered in database
          </div>
        </div>

        <div className="p-4 rounded-xl bg-navy-900 border border-slate-800/90">
          <div className="flex items-center justify-between">
            <span className="text-xs font-medium text-slate-400">Online Devices</span>
            <span className="w-2.5 h-2.5 rounded-full bg-emerald-400 animate-pulse" />
          </div>
          <div className="text-2xl font-bold text-emerald-400 mt-2">{onlineCount}</div>
          <div className="text-xs text-slate-400 mt-1">
            {Math.max(0, devices.length - onlineCount)} currently offline
          </div>
        </div>

        <div className="p-4 rounded-xl bg-navy-900 border border-slate-800/90">
          <div className="flex items-center justify-between">
            <span className="text-xs font-medium text-slate-400">Pending Messages</span>
            <Clock className="w-4 h-4 text-amber-400" />
          </div>
          <div className="text-2xl font-bold text-amber-300 mt-2">{pendingCount}</div>
          <div className="text-xs text-slate-400 mt-1">
            Queued for offline recipients until reconnect
          </div>
        </div>

        <div className="p-4 rounded-xl bg-navy-900 border border-slate-800/90">
          <div className="flex items-center justify-between">
            <span className="text-xs font-medium text-slate-400">Emergency Alerts</span>
            <AlertOctagon className="w-4 h-4 text-red-400" />
          </div>
          <div className="text-2xl font-bold text-red-400 mt-2">{unackAlerts}</div>
          <div className="text-xs text-slate-400 mt-1">
            {stats?.emergency_messages ?? 0} total SOS / emergency records
          </div>
        </div>
      </div>

      {/* Main Grid: Network Topology + Live Activity */}
      <div className="grid grid-cols-1 xl:grid-cols-3 gap-6">
        <div className="xl:col-span-2 rounded-xl bg-navy-900 border border-slate-800/90 p-4 flex flex-col gap-3">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div>
              <h2 className="text-sm font-semibold text-white">Live Network Topology</h2>
              <p className="text-xs text-slate-400">
                Real registered devices and active WebSocket connections. Click any device to message it.
              </p>
            </div>
            <button
              onClick={() => onNavigate('monitor')}
              className="text-xs font-medium text-cyan-400 hover:text-cyan-300"
            >
              Open Network Monitor →
            </button>
          </div>

          <NetworkGraph
            devices={devices}
            currentDeviceId={currentDeviceId}
            mode={mode}
            networkInfo={networkInfo}
            pulses={pulses}
            heightClass="h-[360px]"
            onSelectDevice={(devId) => {
              if (devId !== currentDeviceId) {
                onSelectDeviceForChat(devId)
              }
            }}
          />
        </div>

        <div className="rounded-xl bg-navy-900 border border-slate-800/90 p-4 flex flex-col justify-between gap-4">
          <div className="flex flex-col min-h-0 flex-1">
            <div className="flex items-center justify-between mb-3">
              <div className="flex items-center gap-2">
                <Activity className="w-4 h-4 text-cyan-400" />
                <h2 className="text-sm font-semibold text-white">Live Communication Activity</h2>
              </div>
              <span className="text-[11px] text-slate-400 font-mono">
                {recentEvents.length} events
              </span>
            </div>

            <div className="space-y-2 overflow-y-auto max-h-[260px] pr-1">
              {recentEvents.length === 0 ? (
                <div className="text-xs text-slate-500 py-8 text-center">
                  No communication activity recorded yet. Send a message or connect a second device.
                </div>
              ) : (
                recentEvents.slice(0, 12).map((ev) => {
                  const isSos = ev.event_type === 'sos_triggered'
                  const isDelivered = ev.event_type === 'message_delivered'
                  const isDisconnect = ev.event_type === 'device_disconnected'
                  return (
                    <div
                      key={ev.id}
                      className={`p-2.5 rounded-lg border text-xs ${
                        isSos
                          ? 'bg-red-500/10 border-red-500/40 text-red-200'
                          : isDelivered
                          ? 'bg-emerald-500/10 border-emerald-500/30 text-emerald-100'
                          : isDisconnect
                          ? 'bg-slate-800/70 border-slate-700 text-slate-300'
                          : 'bg-navy-950/90 border-slate-800 text-slate-200'
                      }`}
                    >
                      <div className="flex items-center justify-between gap-2 text-[10px] text-slate-400 mb-0.5">
                        <span className="uppercase font-semibold tracking-wider">{ev.event_type.replace('_', ' ')}</span>
                        <span className="font-mono">{formatTimeOnly(ev.created_at)}</span>
                      </div>
                      <div className="leading-snug">{ev.detail}</div>
                    </div>
                  )
                })
              )}
            </div>
          </div>

          <div className="pt-3 border-t border-slate-800 space-y-2.5">
            <div className="p-3 rounded-lg bg-navy-950 border border-slate-800 text-xs">
              <div className="flex items-center gap-2 font-semibold text-slate-200 mb-1">
                {mode === 'lan' ? (
                  <Wifi className="w-3.5 h-3.5 text-cyan-400" />
                ) : (
                  <Globe className="w-3.5 h-3.5 text-blue-400" />
                )}
                <span>{mode === 'lan' ? 'Local Wi-Fi Host Access' : 'Internet Server Mode'}</span>
              </div>
              {mode === 'lan' ? (
                <div className="text-[11px] text-slate-400">
                  {networkInfo?.lan_ips?.length ? (
                    <span>
                      Other devices on the same Wi-Fi can open{' '}
                      <code className="text-cyan-300">
                        http://{networkInfo.lan_ips[0]}:{window.location.port || networkInfo.port}
                      </code>
                    </span>
                  ) : (
                    <span>No non-loopback LAN IPv4 detected. Connect host to Wi-Fi or hotspot.</span>
                  )}
                </div>
              ) : (
                <div className="text-[11px] text-slate-400">
                  Server-relayed communication. Last message:{' '}
                  {stats?.last_communication_at ? formatRelativeTime(stats.last_communication_at) : 'None yet'}.
                </div>
              )}
            </div>

            <div className="grid grid-cols-2 gap-2">
              <button
                onClick={() => onNavigate('messages')}
                className="flex items-center justify-center gap-1.5 px-3 py-2 rounded-lg bg-cyan-600 hover:bg-cyan-500 text-white text-xs font-semibold transition-colors"
              >
                <MessageSquare className="w-3.5 h-3.5" />
                <span>Open Messages</span>
              </button>
              <button
                onClick={onTriggerSos}
                className="flex items-center justify-center gap-1.5 px-3 py-2 rounded-lg bg-red-600 hover:bg-red-500 text-white text-xs font-semibold transition-colors"
              >
                <Send className="w-3.5 h-3.5" />
                <span>SOS Broadcast</span>
              </button>
            </div>
          </div>
        </div>
      </div>
    </div>
  )
}
