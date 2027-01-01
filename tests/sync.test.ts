import { describe, expect, it, vi } from 'vitest'
import { LanSession } from '../client/src/sync.ts'
import { Match } from '../server/match.ts'
import { Rooms } from '../server/rooms.ts'
import { HZ } from '../shared/physics.ts'
import { COUNTDOWN, matchClock } from '../shared/rules.ts'
import { CAPACITY, clientMessage, type InputFrame, type ServerMessage, type Snapshot } from '../shared/protocol.ts'
import { neutral, practice } from '../shared/training.ts'

const setup = () => {
  const host = new Match([3, 7])
  const packet = (seq: number): InputFrame => ({
    type: 'input', seq, tick: seq, match: host.id, dx: 1, dz: 0, sprint: false, charging: false, shoot: false, pass: false,
  })
  const frames: InputFrame[] = []
  const client = new LanSession({
    code: '0123', players: [{ id: 'p', name: 'Dũng', online: true, ready: true, slot: 3 }],
    match: { id: host.id, playing: true },
  }, 'p', m => { if (m.type === 'input') frames.push(m); return true })
  const snap = (tick: number): Snapshot => ({
    type: 'snapshot', match: host.id, tick, ack: Array(CAPACITY).fill(0), state: practice('striker'),
    clock: { ...matchClock(), phase: 'live' },
  })
  return { host, packet, client, frames, snap }
}

describe('authoritative match', () => {
  it('replicates a charged lob and interpolates ball height from server snapshots', () => {
    const { client, host, packet } = setup()
    host.loaded(3)
    host.loaded(7)
    for (let i = 0; i < COUNTDOWN; i++) host.step()
    host.step()
    expect(clientMessage.safeParse({ ...packet(1), action: 'teleport' }).success).toBe(false)
    host.submit(3, { ...packet(1), dx: 0, charging: true })
    host.submit(3, { ...packet(2), dx: 0, shoot: true, action: 'chip' })
    host.step()
    const wind = host.step()!
    expect(wind.state.effect).toBeUndefined()
    expect(wind.state.players[3]!.windup).toBeGreaterThan(0)
    let a = wind
    for (let t = 0; t < 15 && !a.state.effect; t++) a = host.step() ?? a
    expect(a.state.effect?.kind).toBe('chip')
    host.step()
    host.step()
    const b = host.step()!
    client.receive(a, 0)
    client.receive(b, 50)
    client.sample(.1, 100)
    expect(client.state.ball.y).toBeCloseTo((a.state.ball.y! + b.state.ball.y!) / 2)
    expect(client.state.effect).toEqual(b.state.effect)
    expect(client.state.lastTouch).toBe(3)
  })

  it('rejects positions, seat claims, invalid axes, duplicate sequences and stale matches', () => {
    const { host, packet } = setup()
    for (const extra of [{ x: 12 }, { z: 5 }, { slot: 5 }, { position: [3, 0] }, { dx: -2 }, { seq: 0 }, { tick: 1.4 }]) {
      expect(clientMessage.safeParse({ ...packet(1), ...extra }).success).toBe(false)
    }
    host.loaded(3)
    expect(host.step()).toBeUndefined()
    expect(host.playing).toBe(false)
    host.loaded(7)
    for (let i = 0; i < COUNTDOWN; i++) host.step()
    host.step()
    host.submit(3, packet(1))
    host.submit(3, { ...packet(1), dx: -1 })
    host.submit(3, { ...packet(2), tick: 1, dx: -1 })
    host.submit(3, { ...packet(3), match: crypto.randomUUID() })
    host.step()
    const frame = host.step()!
    expect(frame.ack[3]).toBe(1)
    expect(frame.state.players[3]!.vx).toBeGreaterThan(0)
    expect(frame.state.players[7]!.vx).toBe(0)
    for (let i = 0; i < HZ; i++) host.step()
    expect(host.state.players[3]!.vx).toBe(0)
    expect(frame.state.players[3]!.vx).toBeGreaterThan(0)
  })

  it('predicts immediately, replays only unacknowledged frames and smooths corrections', () => {
    const { client, snap, frames } = setup()
    const first = snap(3)
    client.receive(first, 0)
    for (let i = 0; i < 6; i++) client.command({ ...neutral(), x: 1 })
    client.sample(.1, 100)
    const before = client.state.players[3]!.x
    expect(before).toBeGreaterThan(first.state.players[3]!.x)
    expect(frames.map(f => f.seq)).toEqual([1, 2, 3, 4, 5, 6])
    expect(frames[5]!.tick).toBe(9)
    const correction = snap(9)
    correction.ack[3] = 4
    correction.state.players[3]!.x = -1.2
    client.receive(correction, 100)
    client.sample(0, 100)
    expect(client.state.players[3]!.x).toBeCloseTo(before)
    client.sample(.5, 600)
    const settled = client.state.players[3]!.x
    expect(settled).toBeGreaterThan(-1.2)
    expect(settled).toBeLessThan(-1.14)
    client.receive(first, 610)
    client.sample(.05, 650)
    expect(client.state.players[3]!.x).toBeCloseTo(settled, 3)
  })

  it('interpolates other players and the ball, without blending across restarts', () => {
    const { client, snap } = setup()
    for (const tick of [3, 6, 9]) {
      const frame = snap(tick)
      frame.state.ball.x = frame.state.players[7]!.x = tick
      client.receive(frame, (tick - 3) * 1000 / HZ)
    }
    client.sample(.01, 100)
    expect(client.state.ball.x).toBeCloseTo(4.5)
    expect(client.state.players[7]!.x).toBeCloseTo(4.5)
    const goal = snap(12)
    goal.state.pause = 120
    goal.state.score[0] = 1
    goal.state.ball.x = 20.23
    client.receive(goal, 150)
    client.sample(.05, 150)
    expect(client.state.ball.x).toBe(20.23)
    expect(client.state.score[0]).toBe(1)
    client.disconnect()
    expect(client.running).toBe(false)
    client.receive(snap(15))
    expect(client.state.score[0]).toBe(1)
  })

  it('isolates simultaneous rooms and permits only their hosts to start and stop', () => {
    const rooms = new Rooms()
    function join(code?: string) {
      const log: ServerMessage[] = []
      const peer = { send: (message: ServerMessage) => log.push(structuredClone(message)), close: vi.fn() }
      rooms.receive(peer, code ? { type: 'join', code, name: 'A' } : { type: 'create', name: 'B' })
      const room = () => log.findLast(m => m.type === 'room')!.room
      rooms.receive(peer, { type: 'ready', value: true })
      return { peer, log, room }
    }
    const a = join(), b = join(), c = join(a.room().code)
    rooms.receive(c.peer, { type: 'start' })
    expect(c.log.at(-1)).toMatchObject({ type: 'error', reason: 'notReady' })
    for (const h of [a, b]) rooms.receive(h.peer, { type: 'start' })
    for (const h of [a, b, c]) rooms.receive(h.peer, { type: 'loaded', match: h.room().match!.id })
    const id = a.room().match!.id
    expect(b.room().match!.id).not.toBe(id)
    rooms.receive(c.peer, { type: 'stop', match: id })
    expect(c.log.at(-1)).toMatchObject({ type: 'error', reason: 'invalid' })
    for (let tick = 0; tick < 60; tick++) rooms.tick()
    for (const h of [a, b, c]) {
      const snapshots = h.log.filter(m => m.type === 'snapshot')
      expect(snapshots).toHaveLength(20)
      expect(snapshots.every(s => s.match === h.room().match!.id)).toBe(true)
    }
    rooms.receive(a.peer, { type: 'stop', match: id })
    expect(c.room().match).toBeUndefined()
    expect(b.room().match?.playing).toBe(true)
    expect(a.room().players.every(p => !p.ready)).toBe(true)
  })
})
