import { createServer } from 'node:http'
import { once } from 'node:events'
import { WebSocket } from 'ws'
import { expect, it, vi } from 'vitest'
import { attachNetwork, lanUrls, ticker } from '../server/network.ts'
import { Rooms } from '../server/rooms.ts'
import { COMPACT_PROTOCOL, compactSnapshot, readPacket } from '../shared/compact.ts'
import { CAPACITY, RECONNECT_MS, SLOT_ORDER, clientMessage, type ServerMessage, type Snapshot } from '../shared/protocol.ts'
import { matchClock } from '../shared/rules.ts'
import { practice } from '../shared/training.ts'

it('catches up after host stalls without dropping match time or monopolizing one callback', () => {
  let frames = 0
  const advance = ticker(0, () => frames++)
  advance(1050)
  expect(frames).toBe(12)
  for (let ms = 1051; ms <= 180001; ms += 17) advance(ms)
  advance(180001)
  expect(frames).toBe(180 * 60)
})

function connect(url: string, protocol?: string) {
  const ws = protocol ? new WebSocket(url, protocol) : new WebSocket(url)
  const buffer: ServerMessage[] = []
  const waiting: Array<(message: ServerMessage) => void> = []
  const failure = new Promise<never>((_, reject) => ws.on('error', reject))
  void failure.catch(() => {})
  ws.on('message', data => {
    const message = readPacket(data.toString())
    const receive = waiting.shift()
    if (receive) receive(message)
    else buffer.push(message)
  })
  async function next<T extends ServerMessage['type']>(type: T) {
    const result = buffer.shift() ?? await Promise.race([
      failure, new Promise<ServerMessage>(resolve => waiting.push(resolve)),
    ])
    expect(result.type).toBe(type)
    return result as Extract<ServerMessage, { type: T }>
  }
  return { ws, next, send: (message: object) => ws.send(JSON.stringify(message)) }
}

it('rejects removed skill and difficulty messages and preserves teamwork & goldenGoal in compact snapshots', () => {
  expect(clientMessage.safeParse({ type: 'skill', value: 'speedBurst' }).success).toBe(false)
  expect(clientMessage.safeParse({ type: 'difficulty', value: 'hard' }).success).toBe(false)
  const state = practice('striker', true)
  state.teamwork = [88, 42]
  state.teamworkActive = [300, 0]
  const snap: Snapshot = {
    type: 'snapshot', match: crypto.randomUUID(), tick: 120,
    ack: Array(CAPACITY).fill(0),
    state,
    clock: { ...matchClock(), phase: 'goldenGoal', remaining: 0, overtimeTicks: 95 },
  }
  const decoded = readPacket(compactSnapshot(snap))
  expect(decoded.type).toBe('snapshot')
  if (decoded.type === 'snapshot') {
    expect(decoded.state.players).toHaveLength(10)
    expect(decoded.state.teamwork).toEqual([88, 42])
    expect(decoded.state.teamworkActive).toEqual([300, 0])
    expect(decoded.clock.phase).toBe('goldenGoal')
    expect(decoded.clock.overtimeTicks).toBe(95)
  }
})

it('connects eight sockets, rejects a ninth, resumes the same slot and synchronizes ready/leave', async () => {
  const http = createServer()
  const wss = attachNetwork(http)
  http.listen(0, '0.0.0.0')
  await once(http, 'listening')
  const addr = http.address()
  if (typeof addr !== 'object' || !addr) throw Error('No port')
  const url = (process.env.TEST_LAN === '1' ? lanUrls(addr.port)[0] : undefined) ?? 'http://127.0.0.1:' + addr.port
  const clients = Array.from({ length: CAPACITY + 1 }, () => connect(url.replace('http:', 'ws:') + '/ws'))
  try {
    const first = clients[0]!
    const welcome = await Promise.all(clients.map(c => c.next('welcome')))
    expect(welcome[0]?.local).toBe(url.startsWith('http://127.'))
    first.ws.send('{')
    expect(await first.next('error')).toMatchObject({ reason: 'invalid' })
    first.send({ type: 'create', name: 'Dũng' })
    const seat = await first.next('joined')
    const { room } = await first.next('room')
    expect(room.code).toMatch(/^\d{4}$/)
    for (let i = 1; i < CAPACITY; i++) {
      const incoming = clients[i]!
      incoming.send({ type: 'join', name: 'Khách ' + i, code: room.code })
      await incoming.next('joined')
      const rooms = await Promise.all(clients.slice(0, i + 1).map(c => c.next('room')))
      expect(rooms[0]!.room.players).toHaveLength(i + 1)
      for (const state of rooms) expect(state).toEqual(rooms[0])
      expect(JSON.stringify(rooms[0])).not.toContain(seat.token)
    }
    const ninth = clients[CAPACITY]!
    ninth.send({ type: 'join', code: room.code, name: 'Dư 9' })
    expect(await ninth.next('error')).toMatchObject({ reason: 'full' })
    first.ws.terminate()
    const rest = clients.slice(1, CAPACITY)
    for (const c of rest) expect((await c.next('room')).room.players[0]?.online).toBe(false)
    ninth.send({ type: 'resume', token: seat.token })
    expect((await ninth.next('joined')).id).toBe(seat.id)
    for (const c of [...rest, ninth]) expect((await c.next('room')).room.players[0]?.online).toBe(true)
    ninth.send({ type: 'ready', value: true })
    for (const c of [...rest, ninth]) expect((await c.next('room')).room.players[0]?.ready).toBe(true)
    ninth.send({ type: 'leave' })
    await ninth.next('left')
    for (const c of rest) expect((await c.next('room')).room.players).toHaveLength(CAPACITY - 1)
    ninth.send({ type: 'ping', at: 42 })
    expect(await ninth.next('pong')).toMatchObject({ at: 42 })
  } finally {
    for (const client of clients) client.ws.terminate()
    wss.close()
    http.close()
  }
})

it('expires disconnected seats and drops empty rooms', () => {
  vi.useFakeTimers()
  try {
    const rooms = new Rooms()
    const send = vi.fn<(msg: ServerMessage) => void>()
    const peer = { send, close: vi.fn() }
    rooms.receive(peer, { type: 'create', name: 'Long' })
    const joined = send.mock.calls[0]?.[0]
    const update = send.mock.calls[1]?.[0]
    if (joined?.type !== 'joined' || update?.type !== 'room') throw Error('Expected room')
    rooms.disconnect(peer)
    vi.advanceTimersByTime(RECONNECT_MS + 1)
    rooms.receive(peer, { type: 'resume', token: joined.token })
    expect(send).toHaveBeenLastCalledWith({ type: 'error', reason: 'expired' })
    rooms.receive(peer, { type: 'join', name: 'Long', code: update.room.code })
    expect(send).toHaveBeenLastCalledWith({ type: 'error', reason: 'missing' })
  } finally {
    vi.useRealTimers()
  }
})

it('shares one authoritative timeline and slot-7 compact reconnect across eight WebSockets', async () => {
  const http = createServer()
  const wss = attachNetwork(http)
  http.listen(0, '0.0.0.0')
  await once(http, 'listening')
  const addr = http.address()
  if (typeof addr !== 'object' || !addr) throw Error('No port')
  const ip = process.env.TEST_LAN === '1' ? lanUrls(addr.port)[0] : undefined
  const url = (ip ?? 'http://127.0.0.1:' + addr.port).replace('http:', 'ws:') + '/ws'
  const users = Array.from({ length: CAPACITY }, () => connect(url, COMPACT_PROTOCOL))
  try {
    await Promise.all(users.map(c => c.next('welcome')))
    let code = ''
    const seats: Array<{ type: 'joined'; token: string; id: string }> = []
    for (const [i, user] of users.entries()) {
      user.send(i ? { type: 'join', code, name: 'PC' + i } : { type: 'create', name: 'Chủ phòng' })
      seats.push(await user.next('joined'))
      const states = await Promise.all(users.slice(0, i + 1).map(c => c.next('room')))
      code = states[0]!.room.code
      user.send({ type: 'ready', value: true })
      await Promise.all(users.slice(0, i + 1).map(c => c.next('room')))
    }
    const host = users[0]!
    host.send({ type: 'start' })
    const loading = await Promise.all(users.map(c => c.next('room')))
    const match = loading[0]!.room.match!.id
    expect(loading[0]!.room.players.map(p => p.slot)).toEqual([...SLOT_ORDER])
    for (const c of users) c.send({ type: 'loaded', match })
    const game = await Promise.all(users.map(c => c.next('room')))
    expect(game.every(m => m.room.match?.playing)).toBe(true)
    const read = async () => {
      const messages = await Promise.all(users.map(c => c.next('snapshot')))
      const first = messages[0]!
      const canonical = JSON.stringify(first)
      for (const msg of messages.slice(1)) expect(JSON.stringify(msg)).toBe(canonical)
      return first
    }
    let initial = await read()
    expect(initial.clock.phase).toBe('countdown')
    host.send({ type: 'input', match, seq: 1, tick: 4, dx: 1, dz: 0, sprint: true, shoot: true, charging: false, pass: false })
    while (initial.clock.phase === 'countdown') initial = await read()
    expect(initial.clock.phase).toBe('live')
    expect(initial.ack[3]).toBe(0)
    expect(initial.state.ball.x).toBe(0)

    const cmd = { type: 'input', match, seq: 1, tick: initial.tick + 1, dx: 0, dz: 0, sprint: false, shoot: true, charging: false, pass: false }
    host.send(cmd)
    users[1]!.send({ ...cmd, shoot: false, dz: 1, sprint: true })
    let next = initial
    for (let i = 0; i < 16; i++) {
      next = await read()
      expect(next.tick).toBe(initial.tick + 3 * (i + 1))
    }
    expect(next.ack[3]).toBe(1)
    expect(next.ack[7]).toBe(1)
    expect(next.state.players[7]!.z).toBeGreaterThan(initial.state.players[7]!.z)
    expect(next.state.ball.x).toBeGreaterThan(6)
    expect(next.state.players).toHaveLength(10)

    // Disconnect slot 7 (users[1]) and reconnect over compact protocol
    const slotSevenOld = users.splice(1, 1)[0]!
    slotSevenOld.ws.terminate()
    const resumed = connect(url, COMPACT_PROTOCOL)
    users.push(resumed)
    await resumed.next('welcome')
    resumed.send({ type: 'resume', token: seats[1]!.token })
    expect(await resumed.next('joined')).toEqual(seats[1])
    const back = await resumed.next('room')
    expect(back.room.match?.id).toBe(match)
    expect(back.room.players.find(p => p.id === seats[1]!.id)?.slot).toBe(7)
    const frame = await resumed.next('snapshot')
    expect(frame.state.score).toEqual(next.state.score)
    expect(frame.state.players).toHaveLength(10)
    expect(frame.tick).toBeGreaterThan(next.tick)
  } finally {
    users.forEach(c => c.ws.terminate())
    wss.close()
    http.close()
  }
}, 15000)
