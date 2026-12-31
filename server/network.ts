import { COMPACT_PROTOCOL, compactSnapshot } from '../shared/compact.ts'
import { networkInterfaces } from 'node:os'
import type { IncomingMessage, Server } from 'node:http'
import { WebSocket, WebSocketServer } from 'ws'
import { HEARTBEAT_MS, clientMessage, type Snapshot } from '../shared/protocol.ts'
import { HZ } from '../shared/physics.ts'
import { Rooms, type Peer } from './rooms.ts'

export function lanUrls(port: number, preferredIP?: string): string[] {
  const ips = Object.values(networkInterfaces()).flat()
    .filter(ip => ip?.family === 'IPv4' && !ip.internal && !ip.address.startsWith('169.254.'))
    .map(ip => ip!.address)
  const order = (ip: string) => ip === preferredIP ? 0 : ip.startsWith('192.168.') ? 1 : 2
  return [...new Set(ips)].sort((a, b) => order(a) - order(b)).map(ip => `http://${ip}:${port}`)
}

export function isHost(req: IncomingMessage): boolean {
  const addr = req.socket.remoteAddress
  return (addr === '127.0.0.1' || addr === '::1' || addr === '::ffff:127.0.0.1')
    && /^(localhost|127\.0\.0\.1|\[::1\])(:\d+)?$/i.test(req.headers.host ?? '')
}

/** Yield between catch-up batches, retaining elapsed time even on a busy host. */
export function ticker(start: number, tick: () => void) {
  const step = 1000 / HZ
  let deadline = start + step
  return (now: number) => {
    // Bound recovery after a suspended laptop. Ordinary slow frames keep their entire debt.
    deadline = Math.max(deadline, now - 30_000)
    for (let i=0; i<12 && deadline<=now; i++) {
      tick()
      deadline += step
    }
    return deadline
  }
}

export function attachNetwork(server: Server) {
  const rooms = new Rooms()
  const wss = new WebSocketServer({ noServer: true, maxPayload: 2048, perMessageDeflate: false })
  server.on('upgrade', (req, socket, head) => {
    if (req.url !== '/ws') {
      if (req.headers['sec-websocket-protocol'] !== 'vite-hmr') socket.destroy()
      return
    }
    if (req.headers.origin && req.headers.origin !== 'http://' + req.headers.host) return socket.destroy()
    wss.handleUpgrade(req, socket, head, ws => wss.emit('connection', ws, req))
  })

  const pending = new Map<WebSocket,number>()
  // Every seat receives the same immutable snapshot. Serialize it just once per room.
  const encoded = new WeakMap<Snapshot,string>()
  const compact = new WeakMap<Snapshot,string>()
  let skipped=0, sent=0, bytes=0, steps=0
  const stats=()=>({ ...rooms.counts(),clients:wss.clients.size,skipped,sent,bytes,steps,
    now:performance.now(),simulationHz:HZ })
  // Schedule against a monotonic deadline. A constant 16 ms timer would run at 62.5 Hz.
  const advance = ticker(performance.now(),()=>{ rooms.tick(); steps++ })
  function simulate() {
    const deadline = advance(performance.now())
    const delay = deadline-performance.now()
    if (delay<=0) immediate = setImmediate(simulate).unref()
    else loop = setTimeout(simulate,Math.max(1,delay)).unref()
  }
  let immediate: NodeJS.Immediate | undefined
  let loop = setTimeout(simulate,1000/HZ)
  loop.unref()
  const timer = setInterval(() => {
    for (const ws of wss.clients) {
      const sent = pending.get(ws)
      if (sent !== undefined && performance.now()-sent >= 2*HEARTBEAT_MS) ws.terminate()
      else if (ws.readyState === WebSocket.OPEN) {
        if (sent===undefined) pending.set(ws,performance.now())
        ws.ping()
      }
    }
  }, HEARTBEAT_MS)
  timer.unref()
  server.on('close', () => { clearInterval(timer); clearTimeout(loop); clearImmediate(immediate) })

  wss.on('connection', (ws, req) => {
    const short=ws.protocol===COMPACT_PROTOCOL
    const cache=short ? compact : encoded
    const peer: Peer = {
      send: message => {
        if (ws.readyState !== WebSocket.OPEN) return
        if (message.type !== 'snapshot') return ws.send(JSON.stringify(message))
        if (ws.bufferedAmount > (short ? 8192 : 32768)) { skipped++; return }
        let packet = cache.get(message)
        if (!packet) {
          packet = short ? compactSnapshot(message) : JSON.stringify(message)
          cache.set(message,packet)
        }
        ws.send(packet)
        sent++
        bytes+=Buffer.byteLength(packet)
      },
      close: () => ws.terminate(),
    }
    ws.on('pong', () => pending.delete(ws))
    ws.on('error', () => ws.terminate())
    ws.on('close', () => {
      pending.delete(ws)
      rooms.disconnect(peer)
    })
    let allowance = 120, updated = performance.now()
    ws.on('message', (data, binary) => {
      pending.delete(ws)
      const now = performance.now()
      allowance = Math.min(120,allowance+(now-updated)*.1)
      updated = now
      if (allowance < 1) return
      allowance--
      let raw: unknown
      try {
        if (!binary) raw = JSON.parse(data.toString())
      } catch { /* Report an invalid frame without dropping the room. */ }
      const parsed = clientMessage.safeParse(raw)
      if (parsed.success) rooms.receive(peer, parsed.data)
      else peer.send({ type: 'error', reason: 'invalid' })
    })
    const { localPort, localAddress } = req.socket
    peer.send({ type: 'welcome', urls: lanUrls(localPort!, localAddress), local: isHost(req) })
  })
  return Object.assign(wss,{stats})
}
