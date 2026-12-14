import React, { useMemo } from 'react'
import {
  Background,
  Controls,
  Handle,
  MarkerType,
  Position,
  ReactFlow,
  type Edge,
  type Node,
  type NodeProps,
} from '@xyflow/react'
import { Globe, Radio, Server, Wifi } from 'lucide-react'
import type { CommunicationMode, Device, NetworkInfo, TransmissionPulse } from '../types'
import { formatRelativeTime } from '../services/format'

interface NetworkGraphProps {
  devices: Device[]
  currentDeviceId: string
  mode: CommunicationMode
  networkInfo: NetworkInfo | null
  pulses: TransmissionPulse[]
  heightClass?: string
  onSelectDevice?: (deviceId: string) => void
}

type HubData = {
  mode: CommunicationMode
  lanIp: string | null
  onlineCount: number
  totalCount: number
}

type DeviceNodeData = {
  device: Device
  isSelf: boolean
  isTransmitting: boolean
  isEmergencyPulse: boolean
  onSelect?: (deviceId: string) => void
}

const HubNode: React.FC<NodeProps<Node<HubData>>> = ({ data }) => {
  const isLan = data.mode === 'lan'
  return (
    <div className="px-4 py-3 rounded-xl bg-navy-900 border-2 border-cyan-500/70 shadow-lg shadow-cyan-950/50 min-w-[200px] text-center">
      <Handle type="target" position={Position.Top} className="!bg-cyan-400 !w-2.5 !h-2.5" />
      <Handle type="source" position={Position.Bottom} className="!bg-cyan-400 !w-2.5 !h-2.5" />
      <Handle type="source" position={Position.Left} className="!bg-cyan-400 !w-2.5 !h-2.5" />
      <Handle type="source" position={Position.Right} className="!bg-cyan-400 !w-2.5 !h-2.5" />

      <div className="flex items-center justify-center gap-2 text-cyan-300 text-xs font-bold uppercase tracking-wider">
        {isLan ? <Wifi className="w-4 h-4" /> : <Globe className="w-4 h-4" />}
        <span>{isLan ? 'LAN Relay Hub' : 'Internet Server'}</span>
      </div>
      <div className="flex items-center justify-center gap-1.5 mt-1 text-white font-semibold text-sm">
        <Server className="w-3.5 h-3.5 text-slate-400" />
        <span>RESQNET Core</span>
      </div>
      <div className="text-[11px] font-mono text-slate-400 mt-1">
        {isLan && data.lanIp ? `${data.lanIp}` : 'WebSocket Router'}
      </div>
      <div className="text-[11px] text-cyan-400/90 mt-1 font-medium">
        {data.onlineCount}/{data.totalCount} Devices Online
      </div>
    </div>
  )
}

const DeviceNodeComponent: React.FC<NodeProps<Node<DeviceNodeData>>> = ({ data }) => {
  const { device, isSelf, isTransmitting, isEmergencyPulse, onSelect } = data
  const online = device.connection_status === 'online'

  const borderClass = isEmergencyPulse
    ? 'border-red-400 shadow-lg shadow-red-900/50'
    : isTransmitting
    ? 'border-cyan-400 shadow-lg shadow-cyan-900/50'
    : online
    ? 'border-emerald-500/70 shadow-md shadow-emerald-950/30'
    : 'border-red-500/50 opacity-85'

  return (
    <div
      onClick={() => onSelect && onSelect(device.device_id)}
      className={`px-3.5 py-2.5 rounded-xl bg-navy-900/95 border-2 min-w-[185px] cursor-pointer transition-colors hover:bg-navy-850 ${borderClass}`}
    >
      <Handle type="target" position={Position.Top} className="!bg-slate-400 !w-2 !h-2" />
      <Handle type="source" position={Position.Bottom} className="!bg-slate-400 !w-2 !h-2" />

      <div className="flex items-center justify-between gap-2">
        <div className="flex items-center gap-1.5 min-w-0">
          <span
            className={`w-2.5 h-2.5 rounded-full shrink-0 ${
              online ? 'bg-emerald-400 animate-pulse' : 'bg-red-500'
            }`}
          />
          <span className="text-xs font-semibold text-white truncate">{device.device_name}</span>
        </div>
        {isSelf && (
          <span className="text-[10px] font-bold px-1.5 py-0.5 rounded bg-cyan-500/20 text-cyan-300 border border-cyan-500/30">
            THIS
          </span>
        )}
      </div>

      <div className="flex items-center gap-1.5 mt-1 text-[11px] font-mono text-slate-400">
        <Radio className="w-3 h-3 shrink-0" />
        <span className="truncate">{device.device_id}</span>
      </div>

      <div className="flex items-center justify-between gap-2 mt-1.5 text-[10px]">
        <span className={online ? 'text-emerald-300 font-medium' : 'text-red-300 font-medium'}>
          {online ? 'Connected' : 'Offline'}
        </span>
        <span className="text-slate-400">
          {online ? `@${device.owner_username}` : `Seen ${formatRelativeTime(device.last_seen)}`}
        </span>
      </div>
    </div>
  )
}

const nodeTypes = {
  hubNode: HubNode,
  deviceNode: DeviceNodeComponent,
}

export const NetworkGraph: React.FC<NetworkGraphProps> = ({
  devices,
  currentDeviceId,
  mode,
  networkInfo,
  pulses,
  heightClass = 'h-[380px]',
  onSelectDevice,
}) => {
  const { nodes, edges } = useMemo(() => {
    const centerX = 340
    const centerY = 175
    const onlineCount = devices.filter((d) => d.connection_status === 'online').length

    const hubNode: Node<HubData> = {
      id: 'resqnet-hub',
      type: 'hubNode',
      position: { x: centerX - 100, y: centerY - 52 },
      data: {
        mode,
        lanIp: networkInfo?.lan_ips?.[0] || null,
        onlineCount,
        totalCount: devices.length,
      },
      draggable: true,
    }

    const activeDeviceIds = new Set<string>()
    const emergencyDeviceIds = new Set<string>()
    const now = Date.now()
    for (const p of pulses) {
      if (p.expires_at > now) {
        activeDeviceIds.add(p.sender_device_id)
        if (p.recipient_device_id) activeDeviceIds.add(p.recipient_device_id)
        for (const tid of p.target_device_ids) activeDeviceIds.add(tid)
        if (p.is_sos || p.priority === 'emergency') {
          emergencyDeviceIds.add(p.sender_device_id)
          if (p.recipient_device_id) emergencyDeviceIds.add(p.recipient_device_id)
          for (const tid of p.target_device_ids) emergencyDeviceIds.add(tid)
        }
      }
    }

    const radiusX = Math.max(240, devices.length * 35)
    const radiusY = 155

    const deviceNodes: Node<DeviceNodeData>[] = devices.map((dev, index) => {
      const angle = (2 * Math.PI * index) / Math.max(1, devices.length) - Math.PI / 2
      const x = centerX + Math.cos(angle) * radiusX - 92
      const y = centerY + Math.sin(angle) * radiusY - 38
      return {
        id: dev.device_id,
        type: 'deviceNode',
        position: { x, y },
        data: {
          device: dev,
          isSelf: dev.device_id === currentDeviceId,
          isTransmitting: activeDeviceIds.has(dev.device_id),
          isEmergencyPulse: emergencyDeviceIds.has(dev.device_id),
          onSelect: onSelectDevice,
        },
      }
    })

    const computedEdges: Edge[] = devices.map((dev) => {
      const online = dev.connection_status === 'online'
      const transmitting = activeDeviceIds.has(dev.device_id)
      const emergency = emergencyDeviceIds.has(dev.device_id)

      const strokeColor = emergency
        ? '#ef4444'
        : transmitting
        ? '#22d3ee'
        : online
        ? '#10b981'
        : '#7f1d1d'

      return {
        id: `edge-${dev.device_id}`,
        source: 'resqnet-hub',
        target: dev.device_id,
        animated: online && transmitting,
        style: {
          stroke: strokeColor,
          strokeWidth: transmitting ? 2.8 : online ? 1.8 : 1.2,
          strokeDasharray: online ? undefined : '5 5',
        },
        markerEnd: online
          ? {
              type: MarkerType.ArrowClosed,
              color: strokeColor,
              width: 14,
              height: 14,
            }
          : undefined,
        label: transmitting ? (emergency ? 'SOS TX' : 'TX') : undefined,
        labelStyle: { fill: emergency ? '#fca5a5' : '#67e8f9', fontSize: 10, fontWeight: 700 },
        labelBgStyle: { fill: '#0a101f', fillOpacity: 0.9 },
      }
    })

    return {
      nodes: [hubNode, ...deviceNodes] as Node[],
      edges: computedEdges,
    }
  }, [devices, currentDeviceId, mode, networkInfo, pulses, onSelectDevice])

  return (
    <div className={`w-full ${heightClass} rounded-xl bg-navy-950 border border-slate-800/90 overflow-hidden relative`}>
      <ReactFlow
        nodes={nodes}
        edges={edges}
        nodeTypes={nodeTypes}
        fitView
        fitViewOptions={{ padding: 0.22 }}
        minZoom={0.45}
        maxZoom={1.5}
        proOptions={{ hideAttribution: true }}
      >
        <Background color="#1e293b" gap={22} size={1} />
        <Controls showInteractive={false} />
      </ReactFlow>

      <div className="absolute bottom-3 left-14 hidden sm:flex items-center gap-4 px-3 py-1.5 rounded-lg bg-navy-900/90 border border-slate-800 text-[11px] text-slate-300">
        <span className="flex items-center gap-1.5">
          <span className="w-2.5 h-2.5 rounded-full bg-emerald-400" />
          Connected
        </span>
        <span className="flex items-center gap-1.5">
          <span className="w-2.5 h-2.5 rounded-full bg-red-500" />
          Offline
        </span>
        <span className="flex items-center gap-1.5">
          <span className="w-3 h-0.5 bg-cyan-400 inline-block" />
          Active Transmission
        </span>
      </div>
    </div>
  )
}
