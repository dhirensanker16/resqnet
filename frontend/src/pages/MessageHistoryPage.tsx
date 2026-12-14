import React, { useCallback, useEffect, useState } from 'react'
import { Check, CheckCheck, Clock, History, Search, XCircle } from 'lucide-react'
import { api } from '../services/api'
import { formatTimestamp } from '../services/format'
import type { Device, Message } from '../types'

interface MessageHistoryPageProps {
  token: string
  devices: Device[]
  currentDeviceId: string
}

export const MessageHistoryPage: React.FC<MessageHistoryPageProps> = ({
  token,
  devices,
  currentDeviceId,
}) => {
  const [queryText, setQueryText] = useState('')
  const [priorityFilter, setPriorityFilter] = useState('')
  const [statusFilter, setStatusFilter] = useState('')
  const [deviceFilter, setDeviceFilter] = useState('')
  const [messages, setMessages] = useState<Message[]>([])
  const [loading, setLoading] = useState(false)
  const [error, setError] = useState<string | null>(null)

  const runSearch = useCallback(async () => {
    setLoading(true)
    setError(null)
    try {
      const res = await api.getHistory(token, {
        q: queryText.trim() || undefined,
        priority: priorityFilter || undefined,
        status: statusFilter || undefined,
        device_id: deviceFilter || undefined,
      })
      setMessages(res.messages)
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to load message history')
    } finally {
      setLoading(false)
    }
  }, [token, queryText, priorityFilter, statusFilter, deviceFilter])

  useEffect(() => {
    void runSearch()
  }, [runSearch])

  const renderStatusBadge = (msg: Message) => {
    switch (msg.status) {
      case 'delivered':
        return (
          <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded text-[11px] font-medium bg-emerald-500/15 text-emerald-300 border border-emerald-500/30">
            <CheckCheck className="w-3 h-3" /> Delivered
          </span>
        )
      case 'pending':
        return (
          <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded text-[11px] font-medium bg-amber-500/15 text-amber-300 border border-amber-500/30">
            <Clock className="w-3 h-3" /> Pending
          </span>
        )
      case 'sent_to_server':
        return (
          <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded text-[11px] font-medium bg-cyan-500/15 text-cyan-300 border border-cyan-500/30">
            <Check className="w-3 h-3" /> Sent to server
          </span>
        )
      default:
        return (
          <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded text-[11px] font-medium bg-red-500/15 text-red-300 border border-red-500/30">
            <XCircle className="w-3 h-3" /> {msg.status}
          </span>
        )
    }
  }

  return (
    <div className="space-y-5">
      {/* Search & Filters */}
      <div className="p-4 rounded-xl bg-navy-900 border border-slate-800/90 space-y-4">
        <div className="flex items-center gap-2.5">
          <History className="w-4 h-4 text-cyan-400" />
          <div>
            <h2 className="text-sm font-semibold text-white">Persisted Message History</h2>
            <p className="text-xs text-slate-400">
              Search SQLite-stored messages across your devices and emergency broadcasts.
            </p>
          </div>
        </div>

        <form
          onSubmit={(e) => {
            e.preventDefault()
            void runSearch()
          }}
          className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-5 gap-3"
        >
          <div className="sm:col-span-2 relative">
            <Search className="w-3.5 h-3.5 text-slate-500 absolute left-3 top-1/2 -translate-y-1/2" />
            <input
              type="text"
              value={queryText}
              onChange={(e) => setQueryText(e.target.value)}
              placeholder="Search message text..."
              className="w-full pl-8 pr-3 py-2 rounded-lg bg-navy-950 border border-slate-700 text-xs text-white placeholder-slate-500 focus:outline-none focus:border-cyan-500"
            />
          </div>

          <select
            value={priorityFilter}
            onChange={(e) => setPriorityFilter(e.target.value)}
            className="px-3 py-2 rounded-lg bg-navy-950 border border-slate-700 text-xs text-white focus:outline-none focus:border-cyan-500"
          >
            <option value="">All Priorities</option>
            <option value="normal">Normal</option>
            <option value="important">Important</option>
            <option value="emergency">Emergency</option>
          </select>

          <select
            value={statusFilter}
            onChange={(e) => setStatusFilter(e.target.value)}
            className="px-3 py-2 rounded-lg bg-navy-950 border border-slate-700 text-xs text-white focus:outline-none focus:border-cyan-500"
          >
            <option value="">All Statuses</option>
            <option value="delivered">Delivered</option>
            <option value="pending">Pending (Queued)</option>
            <option value="sent_to_server">Sent to server</option>
            <option value="failed">Failed</option>
          </select>

          <select
            value={deviceFilter}
            onChange={(e) => setDeviceFilter(e.target.value)}
            className="px-3 py-2 rounded-lg bg-navy-950 border border-slate-700 text-xs text-white focus:outline-none focus:border-cyan-500"
          >
            <option value="">All Devices</option>
            {devices.map((d) => (
              <option key={d.device_id} value={d.device_id}>
                {d.device_name} ({d.device_id})
              </option>
            ))}
          </select>
        </form>
      </div>

      {error && (
        <div className="p-3 rounded-lg bg-red-500/15 border border-red-500/40 text-xs text-red-200">{error}</div>
      )}

      {/* Results Table */}
      <div className="rounded-xl bg-navy-900 border border-slate-800/90 overflow-hidden">
        <div className="px-4 py-3 border-b border-slate-800 flex items-center justify-between text-xs text-slate-400">
          <span>{loading ? 'Searching database...' : `${messages.length} message record(s)`}</span>
          <span className="font-mono">Active terminal: {currentDeviceId}</span>
        </div>

        {messages.length === 0 && !loading ? (
          <div className="p-8 text-center text-xs text-slate-500">
            No matching messages found in database history.
          </div>
        ) : (
          <div className="divide-y divide-slate-800/80">
            {messages.map((msg) => {
              const isEmergency = msg.is_sos || msg.priority === 'emergency'
              return (
                <div key={msg.message_id} className="p-4 hover:bg-navy-850/60 transition-colors space-y-2">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div className="flex flex-wrap items-center gap-2 text-xs">
                      <span className="font-semibold text-white">
                        {msg.sender_device_name}{' '}
                        <span className="font-mono text-slate-400 text-[11px]">({msg.sender_device_id})</span>
                      </span>
                      <span className="text-slate-500">→</span>
                      <span className="font-semibold text-cyan-300">
                        {msg.is_broadcast ? 'All Connected Devices (Broadcast)' : msg.recipient_device_name}
                      </span>
                      {msg.priority !== 'normal' && (
                        <span
                          className={`px-1.5 py-0.5 rounded text-[10px] font-bold uppercase ${
                            isEmergency
                              ? 'bg-red-500 text-white'
                              : 'bg-amber-500/20 text-amber-300 border border-amber-500/40'
                          }`}
                        >
                          {msg.is_sos ? 'SOS' : msg.priority}
                        </span>
                      )}
                      <span className="px-1.5 py-0.5 rounded text-[10px] font-mono uppercase bg-navy-950 border border-slate-800 text-slate-400">
                        {msg.communication_mode}
                      </span>
                    </div>

                    <div className="flex items-center gap-2">
                      {renderStatusBadge(msg)}
                      <span className="text-[11px] font-mono text-slate-400">
                        {formatTimestamp(msg.created_at)}
                      </span>
                    </div>
                  </div>

                  <p className="text-sm text-slate-100 break-words leading-relaxed">{msg.content}</p>

                  <div className="flex flex-wrap items-center justify-between gap-2 text-[11px] font-mono text-slate-500">
                    <span>ID: {msg.message_id}</span>
                    {msg.delivered_at && <span>Delivered at: {formatTimestamp(msg.delivered_at)}</span>}
                  </div>
                </div>
              )
            })}
          </div>
        )}
      </div>
    </div>
  )
}
