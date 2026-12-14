export type CommunicationMode = 'lan' | 'internet';

export type MessagePriority = 'normal' | 'important' | 'emergency';

export type MessageStatus =
  | 'sending'
  | 'sent_to_server'
  | 'pending'
  | 'delivered'
  | 'failed';

export type WsConnectionState =
  | 'connecting'
  | 'connected'
  | 'reconnecting'
  | 'disconnected';

export type NavTab =
  | 'dashboard'
  | 'messages'
  | 'alerts'
  | 'devices'
  | 'monitor'
  | 'history'
  | 'settings';

export interface User {
  id: number;
  username: string;
  display_name: string;
}

export interface Device {
  device_id: string;
  device_name: string;
  owner_username: string;
  owner_display_name: string;
  connection_status: 'online' | 'offline';
  has_active_session: boolean;
  session_id: string | null;
  last_seen: string | null;
  connected_at: string | null;
  communication_mode: CommunicationMode;
  created_at: string;
}

export interface BroadcastTargetReceipt {
  device_id: string;
  status: string;
  delivered_at: string | null;
}

export interface ReceiptSummary {
  total_targets: number;
  delivered_count: number;
  targets: BroadcastTargetReceipt[];
}

export interface AlertAck {
  device_id: string;
  username: string;
  acknowledged_at: string;
}

export interface Message {
  message_id: string;
  sender_device_id: string;
  sender_device_name: string;
  sender_username: string;
  recipient_device_id: string | null;
  recipient_device_name: string;
  is_broadcast: boolean;
  is_sos: boolean;
  priority: MessagePriority;
  content: string;
  status: MessageStatus;
  communication_mode: CommunicationMode;
  created_at: string;
  delivered_at: string | null;
  receipt_summary: ReceiptSummary | null;
  alert_acknowledgements: AlertAck[];
}

export interface NetworkInfo {
  mode: CommunicationMode;
  port: number;
  lan_ips: string[];
  https_enabled: boolean;
  wss_recommended: boolean;
  database?: string;
  server_time: string;
}

export interface NetworkEvent {
  id: number;
  event_type: string;
  device_id: string | null;
  target_device_id: string | null;
  message_id: string | null;
  detail: string;
  created_at: string;
}

export interface MonitorStats {
  mode: CommunicationMode;
  lan_ips: string[];
  port: number;
  https_enabled: boolean;
  total_devices: number;
  online_devices: number;
  offline_devices: number;
  active_ws_connections: number;
  total_messages: number;
  delivered_messages: number;
  pending_messages: number;
  sent_to_server_messages: number;
  failed_messages: number;
  emergency_messages: number;
  unacknowledged_alerts: number;
  last_communication_at: string | null;
  recent_events: NetworkEvent[];
  devices: Device[];
}

export interface AuthSession {
  token: string;
  user: User;
  device: Device;
}

export interface TransmissionPulse {
  message_id: string;
  sender_device_id: string;
  recipient_device_id: string | null;
  target_device_ids: string[];
  priority: MessagePriority;
  is_sos: boolean;
  expires_at: number;
}
