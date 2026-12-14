import React, { useState } from 'react'
import {
  Activity,
  CheckCheck,
  Clock,
  Globe,
  RefreshCw,
  Server,
  Wifi,
  WifiOff,
  XCircle,
} from 'lucide-react'
import { NetworkGraph } from '../components/NetworkGraph'
import { formatRelativeTime, formatTimeOnly, formatTimestamp } from '../services/format'
import type {
  CommunicationMode,
  Device,
  MonitorStats,
  NetworkInfo,
  TransmissionPulse,
  WsConnectionState,
} from '../types'

interface NetworkMonitorPageProps {
  devices: Device[]
  currentDeviceId: string
  mode: CommunicationMode
  wsState: WsConnectionState
  activeSessionId: string | null
  lastHeartbeatAt: string | null
  networkInfo: NetworkInfo | null
  stats: MonitorStats | null
  pulses: TransmissionPulse[]
  onRefresh: () => Promise<void>
  onReconnectWs: () => void
}

export const NetworkMonitorPage: React.FC<NetworkMonitorPageProps> = ({
  devices,
  currentDeviceId,
  mode,
  wsState,
  activeSessionId,
  lastHeartbeatAt,
  networkInfo,
  stats,
  pulses,
  onRefresh,
  onReconnectWs,
}) => {
  const [refreshing, setRefreshing] = useState(false)

  const activeDevices = devices.filter((d) => d.connection_status === 'online')
  const disconnectedDevices = devices.filter((d) => d.connection_status !== 'online')

  const totalMessages = stats?.total_messages ?? 0
  const deliveredMessages = stats?.delivered_messages ?? 0
  const pendingMessages = stats?.pending_messages ?? 0
  const sentToServerMessages = stats?.sent_to_server_messages ?? 0
  const failedMessages = stats?.failed_messages ?? 0
  const deliveryRate = totalMessages > 0 ? Math.round((deliveredMessages / totalMessages) * 100) : 0

  const handleRefresh = async () => {
    setRefreshing(true)
    try {
      await onRefresh()
    } finally {
      setRefreshing(false)
    }
  }

  return (
    <div className="space-y-6">
      {/* Top Status Banner */}
      <div className="p-4 rounded-xl bg-navy-900 border border-slate-800/90 flex flex-wrap items-center justify-between gap-4">
        <div className="flex items-center gap-3">
          <div className="p-2.5 rounded-lg bg-cyan-500/15 text-cyan-400">
            <Activity className="w-5 h-5" />
          </div>
          <div>
            <h2 className="text-sm font-semibold text-white">Real-Time Network Monitor</h2>
            <p className="text-xs text-slate-400">
              Live WebSocket telemetry, device presence, and verified message delivery statistics.
            </p>
          </div>
        </div>

        <div className="flex items-center gap-2">
          <button
            onClick={onReconnectWs}
            className="px-3 py-2 rounded-lg bg-navy-800 hover:bg-navy-700 border border-slate-700 text-xs font-medium text-slate-200"
          >
            Reconnect WS
          </button>
          <button
            onClick={() => void handleRefresh()}
            disabled={refreshing}
            className="flex items-center gap-1.5 px-3 py-2 rounded-lg bg-cyan-600 hover:bg-cyan-500 text-white text-xs font-semibold disabled:opacity-50"
          >
            <RefreshCw className={`w-3.5 h-3.5 ${refreshing ? 'animate-spin' : ''}`} />
            <span>Refresh Telemetry</span>
          </button>
        </div>
      </div>

      {/* Telemetry Summary Cards (Strictly Real Application Data) */}
      <div className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-4 gap-4">
        <div className="p-4 rounded-xl bg-navy-900 border border-slate-800/90 space-y-1.5">
          <div className="flex items-center justify-between text-xs text-slate-400">
            <span>WebSocket Status</span>
            {wsState === 'connected' ? (
              <Wifi className="w-4 h-4 text-emerald-400" />
            ) : (
              <WifiOff className="w-4 h-4 text-red-400" />
            )}
          </div>
          <div
            className={`text-lg font-bold capitalize ${
              wsState === 'connected'
                ? 'text-emerald-400'
                : wsState === 'reconnecting' || wsState === 'connecting'
                ? 'text-amber-300'
                : 'text-red-400'
            }`}
          >
            {wsState}
          </div>
          <div className="text-[11px] font-mono text-slate-400 truncate">
            Session: {activeSessionId || 'Not established'}
          </div>
          <div className="text-[11px] text-slate-500">
            Heartbeat: {lastHeartbeatAt ? formatTimeOnly(lastHeartbeatAt) : '—'}
          </div>
        </div>

        <div className="p-4 rounded-xl bg-navy-900 border border-slate-800/90 space-y-1.5">
          <div className="flex items-center justify-between text-xs text-slate-400">
            <span>Communication Mode</span>
            {mode === 'lan' ? (
              <Server className="w-4 h-4 text-cyan-400" />
            ) : (
              <Globe className="w-4 h-4 text-blue-400" />
            )}
          </div>
          <div className="text-lg font-bold text-white">
            {mode === 'lan' ? 'Local Wi-Fi (LAN)' : 'Internet Server'}
          </div>
          <div className="text-[11px] font-mono text-cyan-300 truncate">
            {mode === 'lan'
              ? networkInfo?.lan_ips?.length
                ? `LAN IP: ${networkInfo.lan_ips[0]}:${networkInfo.port}`
                : 'No LAN IP detected'
              : networkInfo?.https_enabled
              ? 'WSS / HTTPS Active'
              : 'HTTP / WS (Use TLS proxy in prod)'}
          </div>
          <div className="text-[11px] text-slate-500">
            Server mode: {(stats?.mode || mode).toUpperCase()}
          </div>
        </div>

        <div className="p-4 rounded-xl bg-navy-900 border border-slate-800/90 space-y-1.5">
          <div className="flex items-center justify-between text-xs text-slate-400">
            <span>Device Connectivity</span>
            <span className="text-xs font-mono text-emerald-400">
              {stats?.active_ws_connections ?? activeDevices.length} WS
            </span>
          </div>
          <div className="text-lg font-bold text-white">
            {activeDevices.length} Active / {disconnectedDevices.length} Offline
          </div>
          <div className="text-[11px] text-slate-400">
            {devices.length} total registered device(s)
          </div>
          <div className="text-[11px] text-slate-500">
            Last Comm: {stats?.last_communication_at ? formatRelativeTime(stats.last_communication_at) : 'None yet'}
          </div>
        </div>

        <div className="p-4 rounded-xl bg-navy-900 border border-slate-800/90 space-y-1.5">
          <div className="flex items-center justify-between text-xs text-slate-400">
            <span>Delivery Confirmation</span>
            <CheckCheck className="w-4 h-4 text-emerald-400" />
          </div>
          <div className="text-lg font-bold text-emerald-400">
            {deliveredMessages} / {totalMessages} ({deliveryRate}%)
          </div>
          <div className="flex items-center gap-3 text-[11px] text-slate-400">
            <span className="text-amber-300">{pendingMessages} pending</span>
            <span className="text-cyan-300">{sentToServerMessages} in transit</span>
            <span className="text-red-400">{failedMessages} failed</span>
          </div>
          <div className="text-[11px] text-slate-500">
            Counted only after recipient ACK
          </div>
        </div>
      </div>

      {/* Live Topology Graph */}
      <div className="p-4 rounded-xl bg-navy-900 border border-slate-800/90 space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <h3 className="text-sm font-semibold text-white">Live Connection Graph</h3>
            <p className="text-xs text-slate-400">
              Shows active WebSocket links (green), offline devices (red), and live message pulses when real frames transmit.
            </p>
          </div>
          <span className="text-[11px] font-mono text-slate-400">
            Last communication: {formatTimestamp(stats?.last_communication_at)}
          </span>
        </div>

        <NetworkGraph
          devices={devices}
          currentDeviceId={currentDeviceId}
          mode={mode}
          networkInfo={networkInfo}
          pulses={pulses}
          heightClass="h-[360px]"
        />
      </div>

      {/* Active vs Disconnected Devices Tables + Audit Log */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
        <div className="p-4 rounded-xl bg-navy-900 border border-slate-800/90 space-y-3">
          <h3 className="text-xs font-semibold uppercase tracking-wider text-emerald-300">
            Active Connected Devices ({activeDevices.length})
          </h3>
          {activeDevices.length === 0 ? (
            <div className="text-xs text-slate-500 py-6 text-center">No active WebSocket connections.</div>
          ) : (
            <div className="space-y-2">
              {activeDevices.map((d) => (
                <div
                  key={d.device_id}
                  className="p-3 rounded-lg bg-navy-950 border border-emerald-500/25 flex items-center justify-between gap-3 text-xs"
                >
                  <div className="min-w-0">
                    <div className="font-semibold text-white truncate">
                      {d.device_name}{' '}
                      <span className="font-mono text-[11px] text-slate-400">({d.device_id})</span>
                    </div>
                    <div className="text-[11px] text-slate-400 font-mono mt-0.5">
                      @{d.owner_username} · Session {d.session_id || 'active'}
                    </div>
                  </div>
                  <div className="text-right shrink-0">
                    <div className="text-emerald-400 font-semibold">WS Connected</div>
                    <div className="text-[10px] text-slate-500">
                      Since {formatTimeOnly(d.connected_at)}
                    </div>
                  </div>
                </div>
              ))}
            </div>
          )}

          <h3 className="text-xs font-semibold uppercase tracking-wider text-red-300 pt-3">
            Disconnected Devices ({disconnectedDevices.length})
          </h3>
          {disconnectedDevices.length === 0 ? (
            <div className="text-xs text-slate-500 py-4 text-center">All registered devices are currently online.</div>
          ) : (
            <div className="space-y-2">
              {disconnectedDevices.map((d) => (
                <div
                  key={d.device_id}
                  className="p-3 rounded-lg bg-navy-950 border border-slate-800 flex items-center justify-between gap-3 text-xs"
                >
                  <div className="min-w-0">
                    <div className="font-semibold text-slate-200 truncate">
                      {d.device_name}{' '}
                      <span className="font-mono text-[11px] text-slate-500">({d.device_id})</span>
                    </div>
                    <div className="text-[11px] text-slate-500 font-mono mt-0.5">@{d.owner_username}</div>
                  </div>
                  <div className="text-right shrink-0">
                    <div className="text-red-400 font-medium flex items-center justify-end gap-1">
                      <XCircle className="w-3 h-3" /> Offline
                    </div>
                    <div className="text-[10px] text-slate-500">
                      Last seen {formatRelativeTime(d.last_seen)}
                    </div>
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>

        <div className="p-4 rounded-xl bg-navy-900 border border-slate-800/90 flex flex-col">
          <div className="flex items-center justify-between mb-3">
            <h3 className="text-xs font-semibold uppercase tracking-wider text-slate-300">
              Recorded Network Events
            </h3>
            <span className="text-[11px] font-mono text-slate-500">
              {(stats?.recent_events || []).length} recent
            </span>
          </div>

          <div className="space-y-2 overflow-y-auto max-h-[380px] pr-1">
            {!stats?.recent_events?.length ? (
              <div className="text-xs text-slate-500 py-8 text-center">No backend events recorded yet.</div>
            ) : (
              stats.recent_events.map((ev) => (
                <div
                  key={ev.id}
                  className="p-2.5 rounded-lg bg-navy-950 border border-slate-800 text-xs flex items-start justify-between gap-3"
                >
                  <div className="min-w-0">
                    <div className="text-[10px] font-semibold uppercase tracking-wider text-cyan-400">
                      {ev.event_type.replace('_', ' ')}
                    </div>
                    <div className="text-slate-200 mt-0.5 leading-snug">{ev.detail}</div>
                  </div>
                  <span className="text-[10px] font-mono text-slate-500 shrink-0 flex items-center gap-1">
                    <Clock className="w-3 h-3" />
                    {formatTimeOnly(ev.created_at)}
                  </span>
                </div>
              ))
            )}
          </div>
        </div>
      </div>
    </div>
  )
}
