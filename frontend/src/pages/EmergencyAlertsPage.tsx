import React from 'react'
import { AlertOctagon, CheckCircle2, Clock, Megaphone, ShieldAlert } from 'lucide-react'
import { formatTimestamp } from '../services/format'
import type { Message } from '../types'

interface EmergencyAlertsPageProps {
  alerts: Message[]
  currentDeviceId: string
  onAcknowledge: (messageId: string) => Promise<void>
  onTriggerSosBroadcast: () => Promise<void>
}

export const EmergencyAlertsPage: React.FC<EmergencyAlertsPageProps> = ({
  alerts,
  currentDeviceId,
  onAcknowledge,
  onTriggerSosBroadcast,
}) => {
  const unacked = alerts.filter(
    (a) => !a.alert_acknowledgements.some((ack) => ack.device_id === currentDeviceId)
  )
  const acked = alerts.filter((a) =>
    a.alert_acknowledgements.some((ack) => ack.device_id === currentDeviceId)
  )

  const renderCard = (alert: Message, alreadyAckedByMe: boolean) => (
    <div
      key={alert.message_id}
      className={`p-4 rounded-xl border ${
        alreadyAckedByMe
          ? 'bg-navy-900 border-slate-800/90'
          : 'bg-red-950/30 border-red-500/60 shadow-lg shadow-red-950/30'
      }`}
    >
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="space-y-1.5 min-w-0 flex-1">
          <div className="flex flex-wrap items-center gap-2">
            <span className="px-2 py-0.5 rounded text-[11px] font-bold uppercase tracking-wider bg-red-500 text-white">
              {alert.is_sos ? 'SOS EMERGENCY' : alert.priority.toUpperCase()}
            </span>
            {alert.is_broadcast && (
              <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded text-[11px] font-medium bg-navy-950 border border-slate-700 text-slate-300">
                <Megaphone className="w-3 h-3 text-cyan-400" /> Broadcast
              </span>
            )}
            <span className="text-xs font-mono text-slate-400 flex items-center gap-1">
              <Clock className="w-3 h-3" /> {formatTimestamp(alert.created_at)}
            </span>
          </div>

          <div className="text-sm font-semibold text-white">
            Sender: {alert.sender_device_name}{' '}
            <span className="text-xs font-mono text-slate-400">
              ({alert.sender_device_id} · @{alert.sender_username})
            </span>
          </div>

          <p className="text-sm text-slate-100 leading-relaxed break-words">{alert.content}</p>

          <div className="text-xs text-slate-400 pt-1">
            Target: <span className="text-slate-200">{alert.recipient_device_name}</span> · Delivery:{' '}
            <span className="text-slate-200 font-mono">{alert.status}</span>
          </div>

          {alert.alert_acknowledgements.length > 0 && (
            <div className="flex flex-wrap gap-1.5 pt-2">
              {alert.alert_acknowledgements.map((ack) => (
                <span
                  key={`${alert.message_id}-${ack.device_id}`}
                  className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md bg-emerald-500/10 border border-emerald-500/30 text-[11px] text-emerald-300"
                >
                  <CheckCircle2 className="w-3 h-3" />
                  Acked by @{ack.username} ({ack.device_id})
                </span>
              ))}
            </div>
          )}
        </div>

        <div className="shrink-0">
          {alreadyAckedByMe ? (
            <span className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-emerald-500/15 border border-emerald-500/30 text-xs font-semibold text-emerald-300">
              <CheckCircle2 className="w-4 h-4" />
              Acknowledged
            </span>
          ) : (
            <button
              onClick={() => void onAcknowledge(alert.message_id)}
              className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg bg-emerald-600 hover:bg-emerald-500 text-white text-xs font-semibold transition-colors"
            >
              <CheckCircle2 className="w-4 h-4" />
              Acknowledge Alert
            </button>
          )}
        </div>
      </div>
    </div>
  )

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-3 p-4 rounded-xl bg-navy-900 border border-slate-800/90">
        <div className="flex items-center gap-3">
          <div className="p-2.5 rounded-lg bg-red-500/15 text-red-400">
            <ShieldAlert className="w-5 h-5" />
          </div>
          <div>
            <h2 className="text-sm font-semibold text-white">Emergency Alerts & SOS Dispatch</h2>
            <p className="text-xs text-slate-400">
              Active SOS alerts and emergency-priority messages requiring operator acknowledgement.
            </p>
          </div>
        </div>

        <button
          onClick={() => void onTriggerSosBroadcast()}
          className="flex items-center gap-2 px-4 py-2 rounded-lg bg-red-600 hover:bg-red-500 text-white text-xs font-bold tracking-wide transition-colors"
        >
          <AlertOctagon className="w-4 h-4" />
          <span>TRIGGER SOS BROADCAST</span>
        </button>
      </div>

      <div className="space-y-3">
        <h3 className="text-xs font-semibold uppercase tracking-wider text-red-300">
          Active Unacknowledged Alerts ({unacked.length})
        </h3>
        {unacked.length === 0 ? (
          <div className="p-6 rounded-xl bg-navy-900 border border-slate-800 text-center text-xs text-slate-500">
            No unacknowledged emergency alerts.
          </div>
        ) : (
          unacked.map((a) => renderCard(a, false))
        )}
      </div>

      {acked.length > 0 && (
        <div className="space-y-3">
          <h3 className="text-xs font-semibold uppercase tracking-wider text-slate-400">
            Acknowledged Alerts ({acked.length})
          </h3>
          {acked.map((a) => renderCard(a, true))}
        </div>
      )}
    </div>
  )
}
