import React from 'react'
import {
  Activity,
  AlertTriangle,
  History,
  LayoutDashboard,
  MessageSquare,
  Radio,
  Settings,
  X,
} from 'lucide-react'
import type { NavTab } from '../types'
import { ResqnetLogo } from './ResqnetLogo'

interface SidebarProps {
  activeTab: NavTab
  onSelectTab: (tab: NavTab) => void
  unackAlertCount: number
  unreadMessageCount: number
  onlineDeviceCount: number
  mobileOpen: boolean
  onCloseMobile: () => void
}

export const Sidebar: React.FC<SidebarProps> = ({
  activeTab,
  onSelectTab,
  unackAlertCount,
  unreadMessageCount,
  onlineDeviceCount,
  mobileOpen,
  onCloseMobile,
}) => {
  const navItems: Array<{
    id: NavTab
    label: string
    icon: React.ReactNode
    badge?: number
    badgeColor?: string
  }> = [
    {
      id: 'dashboard',
      label: 'Dashboard',
      icon: <LayoutDashboard className="w-4 h-4" />,
    },
    {
      id: 'messages',
      label: 'Messages',
      icon: <MessageSquare className="w-4 h-4" />,
      badge: unreadMessageCount > 0 ? unreadMessageCount : undefined,
      badgeColor: 'bg-cyan-500/20 text-cyan-300 border-cyan-500/40',
    },
    {
      id: 'alerts',
      label: 'Emergency Alerts',
      icon: <AlertTriangle className="w-4 h-4" />,
      badge: unackAlertCount > 0 ? unackAlertCount : undefined,
      badgeColor: 'bg-red-500/20 text-red-300 border-red-500/50',
    },
    {
      id: 'devices',
      label: 'Connected Devices',
      icon: <Radio className="w-4 h-4" />,
      badge: onlineDeviceCount,
      badgeColor: 'bg-emerald-500/15 text-emerald-300 border-emerald-500/30',
    },
    {
      id: 'monitor',
      label: 'Network Monitor',
      icon: <Activity className="w-4 h-4" />,
    },
    {
      id: 'history',
      label: 'Message History',
      icon: <History className="w-4 h-4" />,
    },
    {
      id: 'settings',
      label: 'Settings',
      icon: <Settings className="w-4 h-4" />,
    },
  ]

  const content = (
    <div className="flex flex-col h-full bg-navy-900 border-r border-slate-800/90 w-64 select-none">
      <div className="flex items-center justify-between px-4 h-16 border-b border-slate-800/90">
        <div className="flex items-center gap-3">
          <ResqnetLogo size={34} />
          <div>
            <div className="text-sm font-bold tracking-wider text-white">RESQNET</div>
            <div className="text-[11px] text-cyan-400/90 font-medium tracking-wide">EMERGENCY COMMS</div>
          </div>
        </div>
        <button
          onClick={onCloseMobile}
          className="lg:hidden p-1.5 rounded-lg text-slate-400 hover:text-white hover:bg-slate-800"
          aria-label="Close navigation"
        >
          <X className="w-5 h-5" />
        </button>
      </div>

      <nav className="flex-1 px-3 py-4 space-y-1 overflow-y-auto">
        {navItems.map((item) => {
          const active = activeTab === item.id
          return (
            <button
              key={item.id}
              onClick={() => {
                onSelectTab(item.id)
                onCloseMobile()
              }}
              className={`w-full flex items-center justify-between px-3 py-2.5 rounded-lg text-sm font-medium transition-colors ${
                active
                  ? 'bg-cyan-500/15 text-white border border-cyan-500/35 shadow-sm'
                  : 'text-slate-400 hover:text-slate-100 hover:bg-navy-800/80 border border-transparent'
              }`}
            >
              <span className="flex items-center gap-3">
                <span className={active ? 'text-cyan-400' : 'text-slate-400'}>{item.icon}</span>
                <span>{item.label}</span>
              </span>
              {item.badge !== undefined && (
                <span
                  className={`px-2 py-0.5 text-[11px] font-semibold rounded-full border ${
                    item.badgeColor || 'bg-slate-800 text-slate-300 border-slate-700'
                  }`}
                >
                  {item.badge}
                </span>
              )}
            </button>
          )
        })}
      </nav>

      <div className="p-3 m-3 rounded-lg bg-navy-950/90 border border-slate-800/90 text-xs">
        <div className="text-slate-400 font-medium mb-1">System Integrity</div>
        <div className="text-slate-300 leading-relaxed">
          Real WebSocket transport with SQLite persistence & delivery ACKs.
        </div>
      </div>
    </div>
  )

  return (
    <>
      <aside className="hidden lg:block shrink-0">{content}</aside>
      {mobileOpen && (
        <div className="fixed inset-0 z-50 lg:hidden flex">
          <div className="fixed inset-0 bg-black/70 backdrop-blur-xs" onClick={onCloseMobile} />
          <aside className="relative z-10 h-full">{content}</aside>
        </div>
      )}
    </>
  )
}
