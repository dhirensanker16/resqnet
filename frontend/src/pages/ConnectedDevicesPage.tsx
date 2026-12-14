import React, { useState } from 'react'
import { Clock, MessageSquare, Plus, Radio, RefreshCw, ShieldCheck, Wifi } from 'lucide-react'
import { formatRelativeTime, formatTimestamp } from '../services/format'
import type { CommunicationMode, Device } from '../types'

interface ConnectedDevicesPageProps {
  devices: Device[]
  currentDeviceId: string
  mode: CommunicationMode
  onRefresh: () => Promise<void>
  onMessageDevice: (deviceId: string) => void
  onRegisterDevice: (deviceName: string, deviceId?: string) => Promise<void>
}

export const ConnectedDevicesPage: React.FC<ConnectedDevicesPageProps> = ({
  devices,
  currentDeviceId,
  mode,
  onRefresh,
  onMessageDevice,
  onRegisterDevice,
}) => {
  const [filter, setFilter] = useState<'all' | 'online' | 'offline'>('all')
  const [refreshing, setRefreshing] = useState(false)
  const [newDeviceName, setNewDeviceName] = useState('')
  const [newDeviceId, setNewDeviceId] = useState('')
  const [creating, setCreating] = useState(false)
  const [createError, setCreateError] = useState<string | null>(null)
  const [createSuccess, setCreateSuccess] = useState<string | null>(null)

  const onlineDevices = devices.filter((d) => d.connection_status === 'online')
  const offlineDevices = devices.filter((d) => d.connection_status !== 'online')

  const filteredDevices = devices.filter((d) => {
    if (filter === 'online') return d.connection_status === 'online'
    if (filter === 'offline') return d.connection_status !== 'online'
    return true
  })

  const handleRefresh = async () => {
    setRefreshing(true)
    try {
      await onRefresh()
    } finally {
      setRefreshing(false)
    }
  }

  const handleCreate = async (e: React.FormEvent) => {
    e.preventDefault()
    if (!newDeviceName.trim() || creating) return
    setCreateError(null)
    setCreateSuccess(null)
    setCreating(true)
    try {
      await onRegisterDevice(newDeviceName.trim(), newDeviceId.trim() || undefined)
      setCreateSuccess(`Registered "${newDeviceName.trim()}". You can sign in with that Device ID from another terminal.`)
      setNewDeviceName('')
      setNewDeviceId('')
    } catch (err) {
      setCreateError(err instanceof Error ? err.message : 'Failed to register device')
    } finally {
      setCreating(false)
    }
  }

  return (
    <div className="space-y-6">
      {/* Header & Summary */}
      <div className="flex flex-wrap items-center justify-between gap-4 p-4 rounded-xl bg-navy-900 border border-slate-800/90">
        <div>
          <h2 className="text-sm font-semibold text-white">Connected & Registered Devices</h2>
          <p className="text-xs text-slate-400">
            Live WebSocket sessions, unique device identifiers, and last-seen timestamps from the backend registry.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <div className="flex rounded-lg bg-navy-950 border border-slate-800 p-0.5 text-xs">
            {(
              [
                { id: 'all', label: `All (${devices.length})` },
                { id: 'online', label: `Online (${onlineDevices.length})` },
                { id: 'offline', label: `Offline (${offlineDevices.length})` },
              ] as const
            ).map((tab) => (
              <button
                key={tab.id}
                onClick={() => setFilter(tab.id)}
                className={`px-3 py-1.5 rounded-md font-medium transition-colors ${
                  filter === tab.id
                    ? 'bg-cyan-500/20 text-cyan-200 border border-cyan-500/40'
                    : 'text-slate-400 hover:text-white border border-transparent'
                }`}
              >
                {tab.label}
              </button>
            ))}
          </div>

          <button
            onClick={() => void handleRefresh()}
            disabled={refreshing}
            className="flex items-center gap-1.5 px-3 py-2 rounded-lg bg-navy-800 hover:bg-navy-700 border border-slate-700 text-xs font-medium text-slate-200 disabled:opacity-50"
          >
            <RefreshCw className={`w-3.5 h-3.5 ${refreshing ? 'animate-spin' : ''}`} />
            <span>Refresh</span>
          </button>
        </div>
      </div>

      {/* Device Cards */}
      {filteredDevices.length === 0 ? (
        <div className="p-8 rounded-xl bg-navy-900 border border-slate-800 text-center text-xs text-slate-500">
          No devices match the selected filter.
        </div>
      ) : (
        <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-4">
          {filteredDevices.map((dev) => {
            const isOnline = dev.connection_status === 'online'
            const isSelf = dev.device_id === currentDeviceId
            return (
              <div
                key={dev.device_id}
                className={`p-4 rounded-xl bg-navy-900 border transition-colors ${
                  isSelf
                    ? 'border-cyan-500/60'
                    : isOnline
                    ? 'border-emerald-500/35'
                    : 'border-slate-800/90 opacity-90'
                }`}
              >
                <div className="flex items-start justify-between gap-3">
                  <div className="flex items-center gap-2.5 min-w-0">
                    <span
                      className={`w-3 h-3 rounded-full shrink-0 ${
                        isOnline ? 'bg-emerald-400 animate-pulse' : 'bg-red-500'
                      }`}
                    />
                    <div className="min-w-0">
                      <div className="flex items-center gap-2">
                        <span className="text-sm font-semibold text-white truncate">{dev.device_name}</span>
                        {isSelf && (
                          <span className="px-1.5 py-0.5 rounded text-[10px] font-bold bg-cyan-500/20 text-cyan-300 border border-cyan-500/30">
                            THIS DEVICE
                          </span>
                        )}
                      </div>
                      <div className="text-xs font-mono text-slate-400 truncate mt-0.5">{dev.device_id}</div>
                    </div>
                  </div>

                  <span
                    className={`px-2 py-0.5 rounded-full text-[11px] font-semibold border shrink-0 ${
                      isOnline
                        ? 'bg-emerald-500/15 text-emerald-300 border-emerald-500/30'
                        : 'bg-red-500/10 text-red-300 border-red-500/30'
                    }`}
                  >
                    {isOnline ? 'Online' : 'Offline'}
                  </span>
                </div>

                <div className="mt-4 pt-3 border-t border-slate-800/80 space-y-1.5 text-xs">
                  <div className="flex items-center justify-between text-slate-400">
                    <span>Operator</span>
                    <span className="text-slate-200 font-medium">
                      {dev.owner_display_name} (@{dev.owner_username})
                    </span>
                  </div>
                  <div className="flex items-center justify-between text-slate-400">
                    <span>Mode</span>
                    <span className="inline-flex items-center gap-1 text-slate-200 uppercase font-mono text-[11px]">
                      <Wifi className="w-3 h-3 text-cyan-400" />
                      {dev.communication_mode}
                    </span>
                  </div>
                  <div className="flex items-center justify-between text-slate-400">
                    <span>Active Session</span>
                    <span className="font-mono text-[11px] text-slate-300">
                      {dev.has_active_session && dev.session_id ? dev.session_id : 'None'}
                    </span>
                  </div>
                  <div className="flex items-center justify-between text-slate-400">
                    <span className="inline-flex items-center gap-1">
                      <Clock className="w-3 h-3" /> Last Seen
                    </span>
                    <span className="text-slate-300" title={formatTimestamp(dev.last_seen)}>
                      {isOnline ? 'Active now' : formatRelativeTime(dev.last_seen)}
                    </span>
                  </div>
                </div>

                <div className="mt-4">
                  {isSelf ? (
                    <div className="w-full py-2 px-3 rounded-lg bg-navy-950 border border-slate-800 text-center text-xs text-slate-400 flex items-center justify-center gap-1.5">
                      <ShieldCheck className="w-3.5 h-3.5 text-cyan-400" />
                      <span>Active local terminal ({mode.toUpperCase()})</span>
                    </div>
                  ) : (
                    <button
                      onClick={() => onMessageDevice(dev.device_id)}
                      className="w-full py-2 px-3 rounded-lg bg-cyan-600 hover:bg-cyan-500 text-white text-xs font-semibold flex items-center justify-center gap-1.5 transition-colors"
                    >
                      <MessageSquare className="w-3.5 h-3.5" />
                      <span>{isOnline ? 'Message Device' : 'Queue Offline Message'}</span>
                    </button>
                  )}
                </div>
              </div>
            )
          })}
        </div>
      )}

      {/* Pre-register additional device under current operator */}
      <form
        onSubmit={handleCreate}
        className="p-4 rounded-xl bg-navy-900 border border-slate-800/90 space-y-3"
      >
        <div className="flex items-center gap-2 text-xs font-semibold text-white">
          <Radio className="w-4 h-4 text-cyan-400" />
          <span>Register Additional Device for Your Operator Account</span>
        </div>
        <p className="text-xs text-slate-400">
          Pre-register another responder terminal (e.g., field tablet or second laptop) under your account so it can sign in
          with a known Device ID.
        </p>

        <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
          <input
            type="text"
            required
            minLength={2}
            maxLength={80}
            value={newDeviceName}
            onChange={(e) => setNewDeviceName(e.target.value)}
            placeholder="Device Name (e.g. Field Tablet 2)"
            className="px-3 py-2 rounded-lg bg-navy-950 border border-slate-700 text-xs text-white placeholder-slate-500 focus:outline-none focus:border-cyan-500"
          />
          <input
            type="text"
            maxLength={64}
            value={newDeviceId}
            onChange={(e) => setNewDeviceId(e.target.value)}
            placeholder="Custom Device ID (optional)"
            className="px-3 py-2 rounded-lg bg-navy-950 border border-slate-700 text-xs font-mono text-white placeholder-slate-500 focus:outline-none focus:border-cyan-500"
          />
          <button
            type="submit"
            disabled={creating || !newDeviceName.trim()}
            className="flex items-center justify-center gap-1.5 px-4 py-2 rounded-lg bg-navy-800 hover:bg-navy-700 border border-cyan-500/40 text-cyan-200 text-xs font-semibold disabled:opacity-50"
          >
            <Plus className="w-3.5 h-3.5" />
            <span>{creating ? 'Registering...' : 'Register Device'}</span>
          </button>
        </div>

        {createError && (
          <div className="text-xs text-red-300 bg-red-500/10 border border-red-500/30 rounded-lg px-3 py-2">
            {createError}
          </div>
        )}
        {createSuccess && (
          <div className="text-xs text-emerald-300 bg-emerald-500/10 border border-emerald-500/30 rounded-lg px-3 py-2">
            {createSuccess}
          </div>
        )}
      </form>
    </div>
  )
}
