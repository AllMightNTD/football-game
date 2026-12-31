import { COMPACT_PROTOCOL, readPacket } from '../../shared/compact.ts'
import { HEARTBEAT_MS, RECONNECT_MS, type ClientMessage, type ServerMessage } from '../../shared/protocol.ts'

export type LinkState = 'connecting' | 'connected' | 'retrying' | 'offline'

export class LobbyLink {
  private socket?: WebSocket
  private deadline = 0
  private retryTimer?: number
  private token?: string
  private heartbeat?: number
  onState: (state: LinkState, ping?: number) => void = () => {}
  onMessage: (message: ServerMessage) => void = () => {}

  send(message: ClientMessage) {
    if (this.socket?.readyState !== WebSocket.OPEN) return false
    if (message.type === 'input' && this.socket.bufferedAmount > 16384) return false
    this.socket.send(JSON.stringify(message))
    return true
  }

  connect() {
    window.clearTimeout(this.retryTimer)
    window.clearInterval(this.heartbeat)
    this.socket?.close()
    this.onState(this.deadline ? 'retrying' : 'connecting')
    const ws = new WebSocket('ws://' + location.host + '/ws',COMPACT_PROTOCOL)
    this.socket = ws
    let received = performance.now()
    let checked = received
    const timeout = window.setTimeout(() => lost(), Math.min(3000, this.deadline ? this.deadline - Date.now() : 3000))
    const lost = () => {
      window.clearTimeout(timeout)
      if (ws !== this.socket) return
      this.socket = undefined
      window.clearInterval(this.heartbeat)
      // Don't wait for a close handshake on a half-open network connection.
      if (ws.readyState !== WebSocket.CLOSED) ws.close()
      if (!this.deadline) this.deadline = Date.now() + RECONNECT_MS
      const remaining = this.deadline - Date.now()
      if (remaining <= 0) {
        this.deadline = 0
        this.token = undefined
        this.onState('offline')
      } else {
        this.onState('retrying')
        this.retryTimer = window.setTimeout(() => this.connect(), Math.min(800, remaining))
      }
    }
    ws.onmessage = ({ data }) => {
      if (ws !== this.socket) return
      received = performance.now()
      const message = readPacket(data)
      switch (message.type) {
        case 'welcome': {
          window.clearTimeout(timeout)
          this.deadline = 0
          if (this.token) this.send({ type: 'resume', token: this.token })
          this.onState('connected')
          const ping = () => {
            const at = performance.now()
            // Give queued messages a turn after a suspended tab or a slow WebGL upload.
            const delayed = at-checked > HEARTBEAT_MS*1.5
            checked = at
            if (!delayed && at-received > HEARTBEAT_MS * 2.5) lost()
            else this.send({ type: 'ping', at })
          }
          ping()
          this.heartbeat = window.setInterval(ping, HEARTBEAT_MS)
          break
        }
        case 'pong':
          this.onState('connected', Math.round(received - message.at))
          return
        case 'joined':
          this.token = message.token
          break
        case 'left':
          this.token = undefined
          break
        case 'error':
          if (message.reason === 'expired') this.token = undefined
      }
      this.onMessage(message)
    }
    ws.onclose = lost
  }
}
