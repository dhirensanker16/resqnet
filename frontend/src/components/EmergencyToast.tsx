import React from 'react'
import { AlertOctagon, Check, X } from 'lucide-react'
import type { Message } from '../types'
import { formatTimeOnly } from '../services/format'

interface EmergencyToastProps {
  alert: Message | null
  onAcknowledge: (messageId: string) => void
  onOpenAlerts: () => void
  onDismiss: () => void
}

export const EmergencyToast: React.FC<EmergencyToastProps> = ({
  alert,
  onAcknowledge,
  onOpenAlerts,
  onDismiss,
}) => {
  if (!alert) return null

  return (
    <div className="fixed bottom-5 right-5 z-50 w-full max-w-md px-4 sm:px-0">
      <div className="rounded-xl bg-navy-900 border-2 border-red-500 shadow-2xl shadow-red-950/60 p-4">
        <div className="flex items-start justify-between gap-3">
          <div className="flex items-start gap-3">
            <div className="p-2 rounded-lg bg-red-500/20 text-red-400 shrink-0 mt-0.5">
              <AlertOctagon className="w-5 h-5 animate-pulse" />
            </div>
            <div className="min-w-0">
              <div className="flex items-center gap-2 flex-wrap">
                <span className="text-xs font-bold uppercase tracking-wider px-2 py-0.5 rounded bg-red-500 text-white">
                  {alert.is_sos ? 'SOS EMERGENCY' : 'EMERGENCY ALERT'}
                </span>
                <span className="text-xs text-slate-400 font-mono">{formatTimeOnly(alert.created_at)}</span>
              </div>
              <div className="text-sm font-semibold text-white mt-1.5">
                From: {alert.sender_device_name}{' '}
                <span className="text-xs font-mono text-slate-400">({alert.sender_device_id})</span>
              </div>
              <p className="text-sm text-slate-200 mt-1 break-words">{alert.content}</p>
            </div>
          </div>
          <button
            onClick={onDismiss}
            className="p-1 rounded text-slate-400 hover:text-white hover:bg-slate-800"
            aria-label="Dismiss alert banner"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="flex items-center justify-end gap-2 mt-3 pt-3 border-t border-slate-800">
          <button
            onClick={onOpenAlerts}
            className="px-3 py-1.5 rounded-lg text-xs font-medium text-slate-300 hover:text-white bg-navy-800 hover:bg-navy-700 border border-slate-700"
          >
            View Emergency Panel
          </button>
          <button
            onClick={() => onAcknowledge(alert.message_id)}
            className="flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-semibold bg-emerald-600 hover:bg-emerald-500 text-white"
          >
            <Check className="w-3.5 h-3.5" />
            <span>Acknowledge</span>
          </button>
        </div>
      </div>
    </div>
  )
}
