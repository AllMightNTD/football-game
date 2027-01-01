/** Real-time eight-client Volta acceptance run, isolated from existing rooms. */
import { createServer } from 'node:http'
import { once } from 'node:events'
import assert from 'node:assert/strict'
import { WebSocket } from 'ws'
import { attachNetwork, lanUrls } from '../server/network.ts'
import { COMPACT_PROTOCOL, readPacket } from '../shared/compact.ts'
import { CAPACITY, type ClientMessage, type RoomState, type ServerMessage } from '../shared/protocol.ts'
import { COUNTDOWN, MATCH_DURATION, RESULTS } from '../shared/rules.ts'

const server = createServer()
const network = attachNetwork(server)
server.listen(0, '0.0.0.0')
await once(server, 'listening')
const addr = server.address()
if (!addr || typeof addr !== 'object') throw Error('No port')
const url = (lanUrls(addr.port)[0] ?? 'http://127.0.0.1:' + addr.port).replace('http:', 'ws:') + '/ws'
const clients: WebSocket[] = []
const pending = new Map<number, { raw: string; count: number }>()
const send = (i: number, m: ClientMessage) => clients[i]!.send(JSON.stringify(m))
let started = 0, returned = 0, phase = '', count = 0
let starting = false
const shoot = (i: number, match: string, tick: number) => send(i, {
  type: 'input', match, seq: tick, tick, dx: 1, dz: 0, sprint: false, shoot: true, charging: false, pass: false,
})
function open(index: number, code?: string) {
  const ws = new WebSocket(url, COMPACT_PROTOCOL)
  clients.push(ws)
  let loaded = false, last = 0
  ws.on('message', data => {
    const raw = data.toString()
    const m: ServerMessage = readPacket(raw)
    if (m.type === 'snapshot') assert.ok(raw.includes('"layout":2'))
    if (m.type === 'error') throw Error(m.reason)
    if (m.type === 'welcome') send(index, code ? { type: 'join', code, name: 'Khách ' + index } : { type: 'create', name: 'Chủ phòng' })
    if (m.type === 'joined') send(index, { type: 'ready', value: true })
    if (m.type === 'room') {
      const room: RoomState = m.room
      if (loaded && !room.match) {
        assert.equal(room.players.length, CAPACITY)
        assert.ok(room.players.every(p => !p.ready))
        assert.ok(last >= COUNTDOWN + MATCH_DURATION + RESULTS - 3)
        returned++
        if (returned === CAPACITY) {
          assert.equal(pending.size, 0)
          console.log('All eight clients back in lobby after', ((performance.now() - started) / 1000).toFixed(2), 's, identical snapshots:', count)
          console.log(network.stats())
          clearTimeout(timeout)
          for (const c of clients) c.close()
          network.close()
          server.close()
        }
      } else if (room.match && !loaded) {
        loaded = true
        send(index, { type: 'loaded', match: room.match.id })
      } else if (!index && !starting && room.players.every(p => p.ready)) {
        if (clients.length < CAPACITY) open(clients.length, room.code)
        else { starting = true; started = performance.now(); send(0, { type: 'start' }) }
      }
    }
    if (m.type !== 'snapshot') return
    assert.equal(m.tick, last + 3)
    last = m.tick
    const sample = pending.get(last) ?? { raw, count: 0 }
    assert.equal(sample.raw, raw)
    if (++sample.count === CAPACITY) { pending.delete(last); count++ }
    else pending.set(last, sample)
    if (index) return
    assert.equal(m.state.players.length, 10)
    assert.equal(m.state.players.filter(p => p.keeper).length, 2)
    if (phase !== m.clock.phase) {
      phase = m.clock.phase
      console.log(phase, 'tick', last, 'seconds', ((performance.now() - started) / 1000).toFixed(2), 'score', m.state.score)
      if (phase === 'live') shoot(0, m.match, last)
    }
  })
}
const timeout = setTimeout(() => { throw Error('Match timed out') }, 420_000)
console.log('LAN', url)
open(0)
