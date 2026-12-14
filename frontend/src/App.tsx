import React, { useCallback, useEffect, useRef, useState } from 'react'
import { AuthScreen } from './components/AuthScreen'
import { EmergencyToast } from './components/EmergencyToast'
import { Sidebar } from './components/Sidebar'
import { TopHeader } from './components/TopHeader'
import { useResqnetSocket } from './hooks/useResqnetSocket'
import { ConnectedDevicesPage } from './pages/ConnectedDevicesPage'
import { DashboardPage } from './pages/DashboardPage'
import { EmergencyAlertsPage } from './pages/EmergencyAlertsPage'
import { MessageHistoryPage } from './pages/MessageHistoryPage'
import { MessagesPage } from './pages/MessagesPage'
import { NetworkMonitorPage } from './pages/NetworkMonitorPage'
import { SettingsPage } from './pages/SettingsPage'
import { api } from './services/api'
import {
  getClientMode,
  hasStoredClientMode,
  loadAuthSession,
  saveAuthSession,
  setClientMode,
} from './services/config'
import { createClientMessageId, playEmergencyAlertTone } from './services/format'
import type {
  AuthSession,
  CommunicationMode,
  Device,
  Message,
  MessagePriority,
  MonitorStats,
  NavTab,
  NetworkInfo,
  ReceiptSummary,
  TransmissionPulse,
} from './types'

export const App: React.FC = () => {
  const [session, setSession] = useState<AuthSession | null>(() => loadAuthSession())
  const [mode, setMode] = useState<CommunicationMode>(() => getClientMode())
  const [activeTab, setActiveTab] = useState<NavTab>('dashboard')
  const [mobileNavOpen, setMobileNavOpen] = useState(false)
  const [soundMuted, setSoundMuted] = useState(false)

  const [devices, setDevices] = useState<Device[]>([])
  const [networkInfo, setNetworkInfo] = useState<NetworkInfo | null>(null)
  const [stats, setStats] = useState<MonitorStats | null>(null)
  const [alerts, setAlerts] = useState<Message[]>([])
  const [pulses, setPulses] = useState<TransmissionPulse[]>([])

  const [selectedPeerId, setSelectedPeerId] = useState<string>('broadcast')
  const [conversationMessages, setConversationMessages] = useState<Message[]>([])
  const [loadingMessages, setLoadingMessages] = useState(false)
  const [unreadMessageCount, setUnreadMessageCount] = useState(0)
  const [toastAlert, setToastAlert] = useState<Message | null>(null)

  const activeTabRef = useRef(activeTab)
  activeTabRef.current = activeTab
  const selectedPeerRef = useRef(selectedPeerId)
  selectedPeerRef.current = selectedPeerId
  const soundMutedRef = useRef(soundMuted)
  soundMutedRef.current = soundMuted

  const handleLogout = useCallback(() => {
    saveAuthSession(null)
    setSession(null)
    setDevices([])
    setStats(null)
    setAlerts([])
    setConversationMessages([])
    setToastAlert(null)
    setUnreadMessageCount(0)
    setActiveTab('dashboard')
  }, [])

  const refreshNetworkInfo = useCallback(async () => {
    try {
      const info = await api.getNetworkInfo()
      setNetworkInfo(info)
      if (!hasStoredClientMode()) {
        setMode(info.mode)
      }
    } catch {
      // ignore transient info fetch error
    }
  }, [])

  const refreshTelemetry = useCallback(async () => {
    if (!session) return
    try {
      const [statsRes, alertsRes] = await Promise.all([
        api.getMonitorStats(session.token, session.device.device_id),
        api.getAlerts(session.token),
      ])
      setStats(statsRes)
      setDevices(statsRes.devices)
      setAlerts(alertsRes.alerts)
    } catch (err) {
      if (err instanceof Error && /401|expired|invalid authentication|no longer exists/i.test(err.message)) {
        handleLogout()
      }
    }
  }, [session, handleLogout])

  const loadConversation = useCallback(
    async (peerId: string) => {
      if (!session || !peerId) return
      setLoadingMessages(true)
      try {
        const res = await api.getConversation(session.token, session.device.device_id, peerId)
        setConversationMessages(res.messages)
      } catch {
        setConversationMessages([])
      } finally {
        setLoadingMessages(false)
      }
    },
    [session]
  )

  const upsertMessageInList = useCallback((list: Message[], incoming: Message): Message[] => {
    const idx = list.findIndex((m) => m.message_id === incoming.message_id)
    if (idx >= 0) {
      const next = [...list]
      next[idx] = incoming
      return next
    }
    return [...list, incoming]
  }, [])

  const isMessageForCurrentConversation = useCallback(
    (msg: Message): boolean => {
      if (!session) return false
      const myId = session.device.device_id
      const peer = selectedPeerRef.current
      if (peer === 'broadcast') {
        return msg.is_broadcast
      }
      if (msg.is_broadcast) return false
      return (
        (msg.sender_device_id === myId && msg.recipient_device_id === peer) ||
        (msg.sender_device_id === peer && msg.recipient_device_id === myId)
      )
    },
    [session]
  )

  const onIncomingMessage = useCallback(
    (msg: Message) => {
      if (isMessageForCurrentConversation(msg)) {
        setConversationMessages((prev) => upsertMessageInList(prev, msg))
      }
      if (activeTabRef.current !== 'messages' || !isMessageForCurrentConversation(msg)) {
        setUnreadMessageCount((c) => c + 1)
      }

      if (msg.is_sos || msg.priority === 'emergency') {
        setAlerts((prev) => {
          const exists = prev.some((a) => a.message_id === msg.message_id)
          if (exists) {
            return prev.map((a) => (a.message_id === msg.message_id ? msg : a))
          }
          return [msg, ...prev]
        })
        setToastAlert(msg)
        if (!soundMutedRef.current) {
          playEmergencyAlertTone()
        }
      }
      void refreshTelemetry()
    },
    [isMessageForCurrentConversation, upsertMessageInList, refreshTelemetry]
  )

  const onMessageAck = useCallback(
    (msg: Message) => {
      if (isMessageForCurrentConversation(msg)) {
        setConversationMessages((prev) => upsertMessageInList(prev, msg))
      }
      if (msg.is_sos || msg.priority === 'emergency') {
        setAlerts((prev) => {
          const exists = prev.some((a) => a.message_id === msg.message_id)
          return exists ? prev.map((a) => (a.message_id === msg.message_id ? msg : a)) : [msg, ...prev]
        })
      }
      void refreshTelemetry()
    },
    [isMessageForCurrentConversation, upsertMessageInList, refreshTelemetry]
  )

  const onDeliveryStatusUpdate = useCallback(
    (
      messageId: string,
      status: Message['status'],
      deliveredAt: string | null,
      receiptSummary: ReceiptSummary | null
    ) => {
      const applyUpdate = (list: Message[]) =>
        list.map((m) =>
          m.message_id === messageId
            ? {
                ...m,
                status,
                delivered_at: deliveredAt ?? m.delivered_at,
                receipt_summary: receiptSummary ?? m.receipt_summary,
              }
            : m
        )
      setConversationMessages(applyUpdate)
      setAlerts(applyUpdate)
      void refreshTelemetry()
    },
    [refreshTelemetry]
  )

  const onDevicePresence = useCallback(
    (device: Device) => {
      setDevices((prev) => {
        const idx = prev.findIndex((d) => d.device_id === device.device_id)
        if (idx >= 0) {
          const next = [...prev]
          next[idx] = device
          return next
        }
        return [device, ...prev]
      })
      void refreshTelemetry()
    },
    [refreshTelemetry]
  )

  const onTransmissionPulse = useCallback((pulse: TransmissionPulse) => {
    setPulses((prev) => [...prev.filter((p) => p.expires_at > Date.now()), pulse])
    window.setTimeout(() => {
      setPulses((prev) => prev.filter((p) => p.expires_at > Date.now()))
    }, 2700)
  }, [])

  const onAlertAcknowledged = useCallback(
    (updatedAlert: Message) => {
      setAlerts((prev) => {
        const exists = prev.some((a) => a.message_id === updatedAlert.message_id)
        return exists
          ? prev.map((a) => (a.message_id === updatedAlert.message_id ? updatedAlert : a))
          : [updatedAlert, ...prev]
      })
      setConversationMessages((prev) =>
        prev.map((m) => (m.message_id === updatedAlert.message_id ? updatedAlert : m))
      )
      if (
        session &&
        updatedAlert.alert_acknowledgements.some((a) => a.device_id === session.device.device_id)
      ) {
        setToastAlert((cur) => (cur?.message_id === updatedAlert.message_id ? null : cur))
      }
      void refreshTelemetry()
    },
    [session, refreshTelemetry]
  )

  const onWsError = useCallback((_detail: string, clientMessageId?: string) => {
    if (clientMessageId) {
      setConversationMessages((prev) =>
        prev.map((m) => (m.message_id === clientMessageId ? { ...m, status: 'failed' } : m))
      )
    }
  }, [])

  const { wsState, activeSessionId, lastHeartbeatAt, sendMessage, reconnectNow } = useResqnetSocket({
    session,
    onIncomingMessage,
    onMessageAck,
    onDeliveryStatusUpdate,
    onDevicePresence,
    onTransmissionPulse,
    onAlertAcknowledged,
    onWsError,
  })

  // Initial load & periodic sync
  useEffect(() => {
    if (!session) return
    void refreshNetworkInfo()
    void refreshTelemetry()
    const timer = window.setInterval(() => {
      void refreshTelemetry()
    }, 15000)
    return () => window.clearInterval(timer)
  }, [session, refreshNetworkInfo, refreshTelemetry])

  // Load conversation when peer changes or user enters Messages
  useEffect(() => {
    if (!session) return
    if (activeTab === 'messages') {
      setUnreadMessageCount(0)
      void loadConversation(selectedPeerId)
    }
  }, [session, activeTab, selectedPeerId, loadConversation])

  const handleAuthenticated = (nextSession: AuthSession, selectedMode: CommunicationMode) => {
    saveAuthSession(nextSession)
    setClientMode(selectedMode)
    setMode(selectedMode)
    setSession(nextSession)
    setActiveTab('dashboard')
  }

  const handleSendMessage = async (
    content: string,
    priority: MessagePriority,
    isBroadcast: boolean,
    isSos: boolean
  ) => {
    if (!session) return
    const clientMsgId = createClientMessageId()
    const peerDevice = devices.find((d) => d.device_id === selectedPeerId)

    const optimistic: Message = {
      message_id: clientMsgId,
      sender_device_id: session.device.device_id,
      sender_device_name: session.device.device_name,
      sender_username: session.user.username,
      recipient_device_id: isBroadcast ? null : selectedPeerId,
      recipient_device_name: isBroadcast
        ? 'All Connected Devices'
        : peerDevice?.device_name || selectedPeerId,
      is_broadcast: isBroadcast,
      is_sos: isSos,
      priority: isSos ? 'emergency' : priority,
      content,
      status: 'sending',
      communication_mode: mode,
      created_at: new Date().toISOString(),
      delivered_at: null,
      receipt_summary: null,
      alert_acknowledgements: [],
    }

    if (isMessageForCurrentConversation(optimistic)) {
      setConversationMessages((prev) => upsertMessageInList(prev, optimistic))
    }

    try {
      const httpMessage = await sendMessage({
        message_id: clientMsgId,
        recipient_device_id: isBroadcast ? null : selectedPeerId,
        content,
        priority: isSos ? 'emergency' : priority,
        is_broadcast: isBroadcast,
        is_sos: isSos,
        communication_mode: mode,
      })

      if (httpMessage) {
        if (isMessageForCurrentConversation(httpMessage)) {
          setConversationMessages((prev) => upsertMessageInList(prev, httpMessage))
        }
        void refreshTelemetry()
      }
    } catch (err) {
      setConversationMessages((prev) =>
        prev.map((m) => (m.message_id === clientMsgId ? { ...m, status: 'failed' } : m))
      )
      throw err
    }
  }

  const handleTriggerSosBroadcast = async () => {
    if (!session) return
    const content = `SOS EMERGENCY ALERT from ${session.device.device_name} (${session.device.device_id}) — Immediate assistance requested!`
    const clientMsgId = createClientMessageId()
    const httpMessage = await sendMessage({
      message_id: clientMsgId,
      recipient_device_id: null,
      content,
      priority: 'emergency',
      is_broadcast: true,
      is_sos: true,
      communication_mode: mode,
    })
    if (httpMessage) {
      setAlerts((prev) => [httpMessage, ...prev.filter((a) => a.message_id !== httpMessage.message_id)])
      if (selectedPeerRef.current === 'broadcast') {
        setConversationMessages((prev) => upsertMessageInList(prev, httpMessage))
      }
    }
    void refreshTelemetry()
  }

  const handleAcknowledgeAlert = async (messageId: string) => {
    if (!session) return
    const res = await api.acknowledgeAlert(session.token, messageId, session.device.device_id)
    onAlertAcknowledged(res.alert)
  }

  const handleSelectDeviceForChat = (deviceId: string) => {
    setSelectedPeerId(deviceId)
    setActiveTab('messages')
    setUnreadMessageCount(0)
  }

  const handleRegisterExtraDevice = async (deviceName: string, deviceId?: string) => {
    if (!session) return
    await api.registerDevice(session.token, {
      device_name: deviceName,
      device_id: deviceId,
      communication_mode: mode,
    })
    await refreshTelemetry()
  }

  if (!session) {
    return <AuthScreen onAuthenticated={handleAuthenticated} />
  }

  const onlineDeviceCount = devices.filter((d) => d.connection_status === 'online').length
  const unackAlertCount = alerts.filter(
    (a) => !a.alert_acknowledgements.some((ack) => ack.device_id === session.device.device_id)
  ).length

  return (
    <div className="h-screen flex bg-navy-950 text-slate-100 overflow-hidden">
      <Sidebar
        activeTab={activeTab}
        onSelectTab={(tab) => {
          setActiveTab(tab)
          if (tab === 'messages') setUnreadMessageCount(0)
        }}
        unackAlertCount={unackAlertCount}
        unreadMessageCount={unreadMessageCount}
        onlineDeviceCount={onlineDeviceCount}
        mobileOpen={mobileNavOpen}
        onCloseMobile={() => setMobileNavOpen(false)}
      />

      <div className="flex-1 flex flex-col min-w-0 overflow-hidden">
        <TopHeader
          session={session}
          mode={mode}
          networkInfo={networkInfo}
          wsState={wsState}
          soundMuted={soundMuted}
          onToggleSound={() => setSoundMuted((m) => !m)}
          onOpenMobileNav={() => setMobileNavOpen(true)}
          onQuickSos={() => void handleTriggerSosBroadcast()}
          onLogout={handleLogout}
        />

        <main className="flex-1 overflow-y-auto p-4 lg:p-6">
          {activeTab === 'dashboard' && (
            <DashboardPage
              devices={devices}
              currentDeviceId={session.device.device_id}
              mode={mode}
              networkInfo={networkInfo}
              stats={stats}
              pulses={pulses}
              onNavigate={setActiveTab}
              onSelectDeviceForChat={handleSelectDeviceForChat}
              onTriggerSos={() => void handleTriggerSosBroadcast()}
            />
          )}

          {activeTab === 'messages' && (
            <MessagesPage
              devices={devices}
              currentDeviceId={session.device.device_id}
              selectedPeerId={selectedPeerId}
              onSelectPeer={(peerId) => {
                setSelectedPeerId(peerId)
                setUnreadMessageCount(0)
              }}
              messages={conversationMessages}
              loadingMessages={loadingMessages}
              onSendMessage={handleSendMessage}
            />
          )}

          {activeTab === 'alerts' && (
            <EmergencyAlertsPage
              alerts={alerts}
              currentDeviceId={session.device.device_id}
              onAcknowledge={handleAcknowledgeAlert}
              onTriggerSosBroadcast={handleTriggerSosBroadcast}
            />
          )}

          {activeTab === 'devices' && (
            <ConnectedDevicesPage
              devices={devices}
              currentDeviceId={session.device.device_id}
              mode={mode}
              onRefresh={refreshTelemetry}
              onMessageDevice={handleSelectDeviceForChat}
              onRegisterDevice={handleRegisterExtraDevice}
            />
          )}

          {activeTab === 'monitor' && (
            <NetworkMonitorPage
              devices={devices}
              currentDeviceId={session.device.device_id}
              mode={mode}
              wsState={wsState}
              activeSessionId={activeSessionId}
              lastHeartbeatAt={lastHeartbeatAt}
              networkInfo={networkInfo}
              stats={stats}
              pulses={pulses}
              onRefresh={refreshTelemetry}
              onReconnectWs={reconnectNow}
            />
          )}

          {activeTab === 'history' && (
            <MessageHistoryPage
              token={session.token}
              devices={devices}
              currentDeviceId={session.device.device_id}
            />
          )}

          {activeTab === 'settings' && (
            <SettingsPage
              session={session}
              mode={mode}
              networkInfo={networkInfo}
              onChangeMode={setMode}
              onReconnectWs={reconnectNow}
              onRefreshNetworkInfo={refreshNetworkInfo}
            />
          )}
        </main>
      </div>

      <EmergencyToast
        alert={toastAlert}
        onAcknowledge={(msgId) => void handleAcknowledgeAlert(msgId)}
        onOpenAlerts={() => {
          setActiveTab('alerts')
          setToastAlert(null)
        }}
        onDismiss={() => setToastAlert(null)}
      />
    </div>
  )
}

export default App
