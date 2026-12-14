import React, { useEffect, useMemo, useRef, useState } from 'react'
import {
  AlertOctagon,
  Check,
  CheckCheck,
  Clock,
  Megaphone,
  Radio,
  Search,
  Send,
  XCircle,
} from 'lucide-react'
import { formatRelativeTime, formatTimeOnly } from '../services/format'
import type { Device, Message, MessagePriority } from '../types'

interface MessagesPageProps {
  devices: Device[]
  currentDeviceId: string
  selectedPeerId: string // device_id or 'broadcast'
  onSelectPeer: (peerId: string) => void
  messages: Message[]
  loadingMessages: boolean
  onSendMessage: (content: string, priority: MessagePriority, isBroadcast: boolean, isSos: boolean) => Promise<void>
}

export const MessagesPage: React.FC<MessagesPageProps> = ({
  devices,
  currentDeviceId,
  selectedPeerId,
  onSelectPeer,
  messages,
  loadingMessages,
  onSendMessage,
}) => {
  const [search, setSearch] = useState('')
  const [draft, setDraft] = useState('')
  const [priority, setPriority] = useState<MessagePriority>('normal')
  const [sending, setSending] = useState(false)
  const [sendError, setSendError] = useState<string | null>(null)
  const bottomRef = useRef<HTMLDivElement | null>(null)

  const peerDevices = useMemo(
    () =>
      devices
        .filter((d) => d.device_id !== currentDeviceId)
        .filter(
          (d) =>
            !search.trim() ||
            d.device_name.toLowerCase().includes(search.toLowerCase()) ||
            d.device_id.toLowerCase().includes(search.toLowerCase()) ||
            d.owner_username.toLowerCase().includes(search.toLowerCase())
        ),
    [devices, currentDeviceId, search]
  )

  const selectedDevice = devices.find((d) => d.device_id === selectedPeerId) || null
  const isBroadcast = selectedPeerId === 'broadcast'

  useEffect(() => {
    bottomRef.current?.scrollIntoView({ behavior: 'smooth' })
  }, [messages.length, selectedPeerId])

  const handleSend = async (e: React.FormEvent) => {
    e.preventDefault()
    if (!draft.trim() || sending) return
    setSendError(null)
    setSending(true)
    try {
      await onSendMessage(draft.trim(), priority, isBroadcast, priority === 'emergency')
      setDraft('')
    } catch (err) {
      setSendError(err instanceof Error ? err.message : 'Failed to send message')
    } finally {
      setSending(false)
    }
  }

  const handleImmediateSos = async () => {
    if (sending) return
    setSendError(null)
    setSending(true)
    try {
      const sosContent =
        draft.trim() ||
        (isBroadcast
          ? 'EMERGENCY SOS BROADCAST: Immediate assistance required!'
          : `EMERGENCY SOS: Immediate assistance required by ${currentDeviceId}!`)
      await onSendMessage(sosContent, 'emergency', isBroadcast, true)
      if (draft.trim()) setDraft('')
    } catch (err) {
      setSendError(err instanceof Error ? err.message : 'Failed to send SOS')
    } finally {
      setSending(false)
    }
  }

  const renderStatus = (msg: Message) => {
    if (msg.sender_device_id !== currentDeviceId) return null
    switch (msg.status) {
      case 'sending':
        return (
          <span className="inline-flex items-center gap-1 text-[10px] text-slate-400">
            <Clock className="w-3 h-3" /> Sending...
          </span>
        )
      case 'sent_to_server':
        return (
          <span className="inline-flex items-center gap-1 text-[10px] text-cyan-300">
            <Check className="w-3 h-3" /> Sent to server
          </span>
        )
      case 'pending':
        return (
          <span className="inline-flex items-center gap-1 text-[10px] text-amber-300">
            <Clock className="w-3 h-3" /> Pending (recipient offline)
          </span>
        )
      case 'delivered':
        return (
          <span className="inline-flex items-center gap-1 text-[10px] text-emerald-300">
            <CheckCheck className="w-3 h-3" />
            {msg.is_broadcast && msg.receipt_summary
              ? `Delivered (${msg.receipt_summary.delivered_count}/${msg.receipt_summary.total_targets})`
              : `Delivered${msg.delivered_at ? ` · ${formatTimeOnly(msg.delivered_at)}` : ''}`}
          </span>
        )
      case 'failed':
        return (
          <span className="inline-flex items-center gap-1 text-[10px] text-red-400">
            <XCircle className="w-3 h-3" /> Failed
          </span>
        )
    }
  }

  return (
    <div className="grid grid-cols-1 lg:grid-cols-12 gap-4 h-[calc(100vh-8.5rem)] min-h-[520px]">
      {/* Left Device List */}
      <div className="lg:col-span-4 xl:col-span-3 rounded-xl bg-navy-900 border border-slate-800/90 flex flex-col overflow-hidden">
        <div className="p-3 border-b border-slate-800 space-y-2.5">
          <div className="text-xs font-semibold uppercase tracking-wider text-slate-400">
            Communication Channels
          </div>
          <div className="relative">
            <Search className="w-3.5 h-3.5 text-slate-500 absolute left-3 top-1/2 -translate-y-1/2" />
            <input
              type="text"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Search devices..."
              className="w-full pl-8 pr-3 py-1.5 rounded-lg bg-navy-950 border border-slate-800 text-xs text-white placeholder-slate-500 focus:outline-none focus:border-cyan-500"
            />
          </div>
        </div>

        <div className="flex-1 overflow-y-auto p-2 space-y-1">
          {/* Broadcast Channel */}
          <button
            onClick={() => onSelectPeer('broadcast')}
            className={`w-full flex items-center gap-3 p-2.5 rounded-lg text-left border transition-colors ${
              isBroadcast
                ? 'bg-red-500/15 border-red-500/40 text-white'
                : 'bg-navy-950/50 border-transparent hover:bg-navy-800 text-slate-300'
            }`}
          >
            <div className="p-2 rounded-lg bg-red-500/20 text-red-400 shrink-0">
              <Megaphone className="w-4 h-4" />
            </div>
            <div className="min-w-0">
              <div className="text-xs font-semibold truncate">All Connected Devices</div>
              <div className="text-[11px] text-slate-400 truncate">Emergency Broadcast Channel</div>
            </div>
          </button>

          <div className="px-2 pt-2 pb-1 text-[10px] font-semibold uppercase tracking-wider text-slate-500">
            Registered Devices ({peerDevices.length})
          </div>

          {peerDevices.length === 0 ? (
            <div className="p-4 text-center text-xs text-slate-500">
              No other devices registered yet. Open RESQNET on a second device or browser tab to message it.
            </div>
          ) : (
            peerDevices.map((dev) => {
              const active = selectedPeerId === dev.device_id
              const online = dev.connection_status === 'online'
              return (
                <button
                  key={dev.device_id}
                  onClick={() => onSelectPeer(dev.device_id)}
                  className={`w-full flex items-center justify-between gap-2 p-2.5 rounded-lg text-left border transition-colors ${
                    active
                      ? 'bg-cyan-500/15 border-cyan-500/40 text-white'
                      : 'border-transparent hover:bg-navy-800/80 text-slate-300'
                  }`}
                >
                  <div className="flex items-center gap-2.5 min-w-0">
                    <span
                      className={`w-2.5 h-2.5 rounded-full shrink-0 ${
                        online ? 'bg-emerald-400 animate-pulse' : 'bg-red-500'
                      }`}
                    />
                    <div className="min-w-0">
                      <div className="text-xs font-semibold truncate">{dev.device_name}</div>
                      <div className="text-[10px] font-mono text-slate-400 truncate">
                        @{dev.owner_username} · {dev.device_id}
                      </div>
                    </div>
                  </div>
                  <span
                    className={`text-[10px] shrink-0 font-medium ${
                      online ? 'text-emerald-400' : 'text-slate-500'
                    }`}
                  >
                    {online ? 'Online' : formatRelativeTime(dev.last_seen)}
                  </span>
                </button>
              )
            })
          )}
        </div>
      </div>

      {/* Right Conversation Panel */}
      <div className="lg:col-span-8 xl:col-span-9 rounded-xl bg-navy-900 border border-slate-800/90 flex flex-col overflow-hidden">
        {/* Conversation Header */}
        <div className="px-4 py-3 border-b border-slate-800 flex items-center justify-between gap-3 bg-navy-950/60">
          {isBroadcast ? (
            <div className="flex items-center gap-3">
              <div className="p-2 rounded-lg bg-red-500/15 text-red-400">
                <Megaphone className="w-4 h-4" />
              </div>
              <div>
                <div className="text-sm font-semibold text-white">Broadcast Announcement Channel</div>
                <div className="text-xs text-slate-400">
                  Sends immediately to all currently connected devices
                </div>
              </div>
            </div>
          ) : selectedDevice ? (
            <div className="flex items-center gap-3">
              <span
                className={`w-3 h-3 rounded-full ${
                  selectedDevice.connection_status === 'online' ? 'bg-emerald-400' : 'bg-red-500'
                }`}
              />
              <div>
                <div className="text-sm font-semibold text-white">{selectedDevice.device_name}</div>
                <div className="text-xs text-slate-400 font-mono">
                  {selectedDevice.device_id} · @{selectedDevice.owner_username} ·{' '}
                  {selectedDevice.connection_status === 'online'
                    ? 'Online (Real-time WS)'
                    : `Offline (Last seen ${formatRelativeTime(selectedDevice.last_seen)} — messages will queue)`}
                </div>
              </div>
            </div>
          ) : (
            <div className="flex items-center gap-2 text-xs text-slate-400">
              <Radio className="w-4 h-4" />
              <span>Select a device or the Broadcast channel to begin messaging</span>
            </div>
          )}

          <button
            type="button"
            onClick={() => void handleImmediateSos()}
            disabled={sending || (!isBroadcast && !selectedDevice)}
            className="flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-red-600 hover:bg-red-500 disabled:opacity-40 text-white text-xs font-bold tracking-wide transition-colors shrink-0"
          >
            <AlertOctagon className="w-3.5 h-3.5" />
            <span>Send SOS</span>
          </button>
        </div>

        {/* Message List */}
        <div className="flex-1 overflow-y-auto p-4 space-y-3 bg-navy-950/40">
          {!isBroadcast && !selectedDevice ? (
            <div className="h-full flex items-center justify-center text-xs text-slate-500">
              Choose a recipient device on the left or switch to All Connected Devices.
            </div>
          ) : loadingMessages ? (
            <div className="h-full flex items-center justify-center text-xs text-slate-400">
              Loading persisted message history...
            </div>
          ) : messages.length === 0 ? (
            <div className="h-full flex items-center justify-center text-xs text-slate-500">
              No messages in this channel yet. Send a message below.
            </div>
          ) : (
            messages.map((msg) => {
              const isMine = msg.sender_device_id === currentDeviceId
              const isEmergency = msg.is_sos || msg.priority === 'emergency'
              const isImportant = msg.priority === 'important'

              return (
                <div key={msg.message_id} className={`flex flex-col ${isMine ? 'items-end' : 'items-start'}`}>
                  <div
                    className={`max-w-[85%] sm:max-w-[70%] rounded-xl px-3.5 py-2.5 border ${
                      isEmergency
                        ? 'bg-red-950/60 border-red-500/70 text-red-50'
                        : isImportant
                        ? isMine
                          ? 'bg-amber-950/50 border-amber-500/60 text-amber-50'
                          : 'bg-amber-950/40 border-amber-500/50 text-amber-50'
                        : isMine
                        ? 'bg-cyan-600/20 border-cyan-500/40 text-slate-100'
                        : 'bg-navy-900 border-slate-800 text-slate-100'
                    }`}
                  >
                    <div className="flex items-center justify-between gap-3 mb-1">
                      <span className="text-[11px] font-semibold text-slate-300">
                        {isMine ? 'You' : msg.sender_device_name}{' '}
                        <span className="font-mono text-[10px] text-slate-400">({msg.sender_device_id})</span>
                      </span>
                      {msg.priority !== 'normal' && (
                        <span
                          className={`text-[10px] font-bold uppercase px-1.5 py-0.5 rounded ${
                            isEmergency
                              ? 'bg-red-500 text-white'
                              : 'bg-amber-500/25 text-amber-300 border border-amber-500/40'
                          }`}
                        >
                          {msg.is_sos ? 'SOS' : msg.priority}
                        </span>
                      )}
                    </div>

                    <p className="text-sm whitespace-pre-wrap break-words leading-relaxed">{msg.content}</p>

                    <div className="flex items-center justify-between gap-4 mt-2 pt-1 border-t border-white/10">
                      <span className="text-[10px] font-mono text-slate-400">
                        {formatTimeOnly(msg.created_at)}
                      </span>
                      {renderStatus(msg)}
                    </div>
                  </div>
                </div>
              )
            })
          )}
          <div ref={bottomRef} />
        </div>

        {/* Composer */}
        <form onSubmit={handleSend} className="p-3 border-t border-slate-800 bg-navy-900 space-y-2">
          {sendError && (
            <div className="px-3 py-1.5 rounded-lg bg-red-500/15 border border-red-500/40 text-xs text-red-200">
              {sendError}
            </div>
          )}

          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-1.5">
              <span className="text-[11px] text-slate-400 mr-1">Priority:</span>
              {(['normal', 'important', 'emergency'] as MessagePriority[]).map((p) => (
                <button
                  key={p}
                  type="button"
                  onClick={() => setPriority(p)}
                  className={`px-2.5 py-1 rounded-md text-[11px] font-semibold capitalize border transition-colors ${
                    priority === p
                      ? p === 'emergency'
                        ? 'bg-red-500/25 border-red-500 text-red-200'
                        : p === 'important'
                        ? 'bg-amber-500/20 border-amber-500 text-amber-200'
                        : 'bg-cyan-500/20 border-cyan-500 text-cyan-200'
                      : 'bg-navy-950 border-slate-800 text-slate-400 hover:text-slate-200'
                  }`}
                >
                  {p}
                </button>
              ))}
            </div>
            <span className="text-[11px] text-slate-500 font-mono">
              {draft.length}/4000
            </span>
          </div>

          <div className="flex gap-2">
            <input
              type="text"
              value={draft}
              onChange={(e) => setDraft(e.target.value)}
              disabled={!isBroadcast && !selectedDevice}
              maxLength={4000}
              placeholder={
                isBroadcast
                  ? 'Broadcast announcement to all connected devices...'
                  : selectedDevice
                  ? `Message ${selectedDevice.device_name}...`
                  : 'Select a device first...'
              }
              className="flex-1 px-3.5 py-2.5 rounded-lg bg-navy-950 border border-slate-700 text-sm text-white placeholder-slate-500 focus:outline-none focus:border-cyan-500 disabled:opacity-50"
            />
            <button
              type="submit"
              disabled={sending || !draft.trim() || (!isBroadcast && !selectedDevice)}
              className="flex items-center gap-1.5 px-4 py-2.5 rounded-lg bg-cyan-600 hover:bg-cyan-500 disabled:opacity-40 text-white text-sm font-semibold transition-colors"
            >
              <Send className="w-4 h-4" />
              <span className="hidden sm:inline">Send</span>
            </button>
          </div>
        </form>
      </div>
    </div>
  )
}
