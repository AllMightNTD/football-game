import { COMPACT_PROTOCOL, readPacket } from '../../shared/compact.ts'
import { HEARTBEAT_MS, RECONNECT_MS, type ClientMessage, type ServerMessage } from '../../shared/protocol.ts'

export const cloud=import.meta.env.MODE==='cloudflare'
export const networkLabel=cloud?'Online':'LAN'
type Entry=Extract<ClientMessage,{type:'create'|'join'}>
export type LinkState = 'connecting' | 'connected' | 'retrying' | 'offline'

export class LobbyLink {
  private socket?: WebSocket
  private entry?:Entry
  private code?:string
  private collisions=0

  // Cloud lobbies are local. Only open a socket when we know which room owns it.
  private enter(message:Entry) {
    this.entry=message
    this.code=message.type==='join'?message.code:String(crypto.getRandomValues(new Uint32Array(1))[0]!%10000).padStart(4,'0')
    this.connect()
  }
  private idle() {
    const ws=this.socket
    this.code=this.token=this.entry=this.socket=undefined
    this.deadline=0
    this.collisions=0
    window.clearInterval(this.heartbeat)
    window.clearTimeout(this.retryTimer)
    ws?.close()
    this.onState('connected')
    this.onMessage({type:'welcome',urls:[location.origin],local:false})
  }
  private deadline = 0
  private retryTimer?: number
  private token?: string
  private heartbeat?: number
  onState: (state: LinkState, ping?: number) => void = () => {}
  onMessage: (message: ServerMessage) => void = () => {}

  send(message: ClientMessage) {
    if (cloud && (message.type==='create'||message.type==='join')) {
      if (this.code) return false
      this.enter(message)
      return true
    }
    if (this.socket?.readyState !== WebSocket.OPEN) return false
    if (message.type === 'input' && this.socket.bufferedAmount > 16384) return false
    this.socket.send(JSON.stringify(message))
    return true
  }

  connect() {
    if (cloud && !this.code) return this.idle()
    window.clearTimeout(this.retryTimer)
    window.clearInterval(this.heartbeat)
    this.socket?.close()
    this.onState(this.deadline ? 'retrying' : 'connecting')
    const url=new URL('/ws',location.href)
    url.protocol=location.protocol==='https:'?'wss:':'ws:'
    if (cloud) url.searchParams.set('room',this.code!)
    const ws = new WebSocket(url,COMPACT_PROTOCOL)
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
        if (cloud) this.code=this.entry=undefined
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
          else if (this.entry) ws.send(JSON.stringify(this.entry))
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
          this.entry=undefined
          this.collisions=0
          this.token = message.token
          break
        case 'left':
          if (cloud) this.idle()
          this.token = undefined
          break
        case 'error':
          if (message.reason === 'expired') this.token = undefined
          if (cloud && message.reason==='busy' && this.entry?.type==='create' && ++this.collisions<5) {
            this.enter(this.entry)
            return
          }
          if (cloud && !this.token) this.idle()
      }
      this.onMessage(message)
    }
    ws.onclose = lost
  }
}
