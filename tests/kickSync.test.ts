import { expect, it } from 'vitest'
import { LanSession } from '../client/src/sync.ts'
import { keyboard } from '../client/src/controls.ts'
import { Match } from '../server/match.ts'
import { compactSnapshot, readPacket } from '../shared/compact.ts'
import { DT, HZ, distance, speed, stepBall } from '../shared/physics.ts'
import { CAPACITY, clientMessage, INPUT_WINDOW, type InputFrame, type Snapshot } from '../shared/protocol.ts'
import { COUNTDOWN } from '../shared/rules.ts'
import { neutral, practice, stepPractice } from '../shared/training.ts'

function live() {
  const slots = Array.from({ length: CAPACITY }, (_, i) => i)
  const host = new Match(slots)
  slots.forEach(slot => host.loaded(slot))
  for (let i = 0; i < COUNTDOWN; i++) host.step()
  Object.assign(host.state, { kickoffLocked: false, kickoffTakerId: -1, seed: 97 })
  for (const slot of [4, 5, 6, 7]) Object.assign(host.state.players[slot]!, { x: -18, z: (slot - 5.5) * 4 })
  host.state.players[3]!.x = 10
  host.state.ball.x = 10.84
  const send = (seq: number, fields: Partial<InputFrame> = {}) => host.submit(3, {
    type: 'input', seq, tick: seq, match: host.id, dx: 0, dz: 0, charging: false, shoot: false, pass: false, sprint: false, ...fields,
  })
  return { host, send }
}
const kick = { shoot: true, action: 'curl', aim: { x: 1, z: .15 } } as const
function flight(delay: number) {
  const { host, send } = live()
  for (let i = 1; i <= 38; i++) { send(i, { charging: true, action: 'curl' }); host.step() }
  for (let i = 0; i < delay; i++) host.step()
  send(39, kick)
  const track = [], frames: Snapshot[] = []
  for (let i = 0; i < 35; i++) {
    const f = host.step()
    if (f) frames.push(f)
    if (host.state.release) track.push({ ...host.state.ball })
  }
  return { track, frames, release: host.state.release! }
}
it('TC-C-01 same seed and input reproduce the LAN shot and contact record', () => {
  const a = flight(0), b = flight(0)
  expect(a.track.length).toBeGreaterThan(20)
  expect(a.track).toEqual(b.track)
  const packet = readPacket(compactSnapshot(a.frames.find(f => f.state.release)!)) as Snapshot
  const release = packet.state.release!
  expect(release.stamp).toMatchObject({ seq: 39, tick: 39, seed: 97, aim: { x: 1, z: .15 } })
  expect(release.side).toBe(1)
  expect(release.assist?.weight).toBe(.12)
  const ball = { ...release }
  for (const sample of a.track) {
    expect(distance(ball, sample)).toBeLessThan(1e-9)
    expect(ball.y).toBeCloseTo(sample.y!, 9)
    stepBall(ball)
  }
})
it('TC-C-02 a 150 ms delayed release adds no charge or displacement at equal flight age', () => {
  const a = flight(0), b = flight(Math.round(.15 * HZ))
  expect(b.release.tick - a.release.tick).toBe(9)
  expect(b.release.power).toBeCloseTo(a.release.power!, 9)
  expect(b.release.gauge).toBeCloseTo(a.release.gauge!, 9)
  expect(Math.max(...b.track.map((p, i) => distance(p, a.track[i]!)))).toBeLessThan(.001)
})
it('TC-C-03 duplicate, stale and missing packets never replay a kick or teleport a ball', () => {
  const { host, send } = live()
  send(1, { charging: true })
  host.step()
  for (let i = 0; i < INPUT_WINDOW + 1; i++) host.step()
  expect(host.state.players[3]!.charge).toBe(0)
  expect(host.state.release).toBeUndefined()
  send(4, kick)
  send(4, { ...kick, aim: { x: 0, z: -1 } })
  send(3, { pass: true })
  let contacts = 0
  for (let i = 0; i < 32; i++) {
    const from = { ...host.state.ball }
    host.step()
    if (host.state.release?.tick === host.state.ticks) contacts++
    else if (contacts) expect(distance(from, host.state.ball)).toBeLessThanOrEqual(speed(from) * DT + 1e-8)
  }
  expect(contacts).toBe(1)
  expect(host.state.release?.side).toBe(1)
})
it('TC-C-04 changing player or losing possession cancels the entire held action', () => {
  for (const change of [true, false]) {
    const s = practice('striker')
    s.kickoffLocked = false
    s.kickoffTakerId = -1
    const hold = { ...neutral(), charging: true }
    for (let i = 0; i < 20; i++) stepPractice(s, hold)
    expect(s.players[3]!.charge).toBeGreaterThan(.3)
    if (!change) s.ball.x = 6
    stepPractice(s, { ...hold, change })
    for (let i = 0; i < 8; i++) stepPractice(s, hold)
    const next = s.players[s.selected]!
    s.ball.x = next.x + .84
    s.ball.z = next.z
    for (let i = 0; i < 6; i++) stepPractice(s, hold)
    stepPractice(s, { ...neutral(), ...kick })
    expect(next.swing).toBeUndefined()
    expect(next.barValue).toBe(0)
    expect(s.players[3]!.charge).toBe(0)
    expect(s.release).toBeUndefined()
  }
})
it('LAN uses the receiver at server receipt, not the stale client formation', () => {
  const { host } = live()
  const room = { code: '0123', players: [{ id: 'a', slot: 3, ready: true, name: 'Volta', online: true }], match: { id: host.id, playing: true } }
  const client = new LanSession(room, 'a', msg => {
    if (msg.type !== 'input') return false
    const frame = clientMessage.parse(msg) as InputFrame
    expect(frame.aim).toEqual({ x: 1, z: 0 })
    expect(clientMessage.safeParse({ ...frame, power: 100, passPlan: { slot: 1 } }).success).toBe(false)
    host.submit(3, frame)
    return true
  })
  host.step(); host.step(); client.receive(host.step()!)
  const pad = keyboard(client.state, true, false)
  client.sample(.01)
  const mate = host.state.players[0]!
  Object.assign(mate, { x: 18, z: 0 })
  Object.assign(host.state.players[1]!, { x: -12, z: -8 })
  Object.assign(host.state.players[2]!, { x: -12, z: 8 })
  pad.down('ArrowRight')
  pad.down('KeyS')
  pad.up('KeyS')
  pad.up('ArrowRight')
  client.command(pad.sample())
  Object.assign(mate, { x: -2, z: -3 })
  Object.assign(host.state.players[1]!, { x: 18, z: 0 })
  host.step()
  expect(host.state.effect?.receiver?.slot).toBe(0)
  expect(host.state.effect?.stamp?.seq).toBe(1)
})
