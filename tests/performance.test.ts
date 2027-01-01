import { describe, expect, it } from 'vitest'
import { keyboard } from '../client/src/controls.ts'
import { KICKOFF, TEAMWORK } from '../shared/tuning.ts'
import { ArrivalClock } from '../client/src/timing.ts'
import { LanSession } from '../client/src/sync.ts'
import { Match } from '../server/match.ts'
import { compactSnapshot, readPacket } from '../shared/compact.ts'
import { COUNTDOWN, matchClock } from '../shared/rules.ts'
import { practice, neutral } from '../shared/training.ts'
import { CAPACITY, type InputFrame, type Snapshot } from '../shared/protocol.ts'

function snapshot(tick: number): Snapshot {
  return { type: 'snapshot', match: 'game', tick, ack: Array(CAPACITY).fill(0), clock: { ...matchClock(), phase: 'live' }, state: practice('striker') }
}

function live() {
  const slots = Array.from({ length: CAPACITY }, (_, i) => i)
  const match = new Match(slots)
  for (const slot of slots) match.loaded(slot)
  for (let i = 0; i < COUNTDOWN; i++) match.step()
  const send = (seq: number, extra: Partial<InputFrame> = {}) => match.submit(3, {
    type: 'input', match: match.id, seq, tick: seq, dx: 1, dz: 0, sprint: false, charging: false, shoot: false, pass: false, ...extra,
  })
  return { match, send }
}

describe('LAN performance', () => {
  it('decodes each snapshot independently, including a shot windup and a release', () => {
    const { match, send } = live()
    send(1, { shoot: true, action: 'curl', dx: 0 })
    let swing = false, released = false
    for (let i = 0; i < 30; i++) {
      const s = match.step()
      if (!s) continue
      const legacy = JSON.stringify(s), packed = compactSnapshot(s)
      expect(packed.length).toBeLessThan(legacy.length * .8)
      expect(JSON.parse(JSON.stringify(readPacket(packed)))).toEqual(JSON.parse(legacy))
      expect(readPacket(legacy)).toEqual(JSON.parse(legacy))
      swing ||= !!s.state.players[3]!.windup
      released ||= !!s.state.release
    }
    expect(swing && released).toBe(true)
    const room = { type: 'room', room: { code: '0001', players: [] } }
    expect(readPacket(JSON.stringify(room))).toEqual(room)
  })

  it('applies a release within three steps of a steering burst, and preserves Teamwork activation', () => {
    const { match, send } = live()
    match.state.teamwork[0] = TEAMWORK.max
    for (let seq = 1; seq <= 17; seq++) send(seq, { dx: seq === 17 ? 0 : 1, action: seq === 8 ? 'teamwork' : undefined })
    match.step()
    match.step()
    const frame = match.step()!
    expect(frame.ack[3]).toBe(17)
    expect(frame.state.teamworkActive[0]).toBeGreaterThan(0)
    for (let seq = 18; seq <= 35; seq++) send(seq, { dx: 0, shoot: seq === 22 })
    match.step()
    match.step()
    const kick = match.step()!
    expect(kick.ack[3]).toBe(35)
    expect(kick.state.players[3]!.swing?.kind).toBe('tap')
  })

  it('does not turn a held shot into a tap when input packets arrive together', () => {
    const { match, send } = live()
    match.state.kickoffLocked = false; match.state.kickoffTakerId = -1
    for (let i = 1; i <= 10; i++) send(i, { dx: 0, charging: true })
    send(11, { dx: 0, shoot: true })
    for (let i = 0; i < 11; i++) match.step()
    expect(match.state.players[3]!.swing?.kind).toBe('long')
  })

  it('adapts the playout delay, tracks gaps and resets on a new timeline', () => {
    const clock = new ArrivalClock()
    for (let n = 1; n <= 24; n++) clock.arrive(n * 3, n * 50, false)
    expect(clock.delay).toBe(55)
    for (let n = 25; n <= 40; n++) clock.arrive(n * 3, n * 50 + (n % 2) * 47, false)
    expect(clock.delay).toBeGreaterThan(85)
    expect(clock.delay).toBeLessThanOrEqual(120)
    clock.arrive(129, 2150, false)
    expect(clock.gaps).toBe(2)
    clock.arrive(400, 4600, true)
    expect(clock.delay).toBe(75)
    expect(clock.gaps + clock.jitter).toBe(0)
  })

  it('keeps the displayed ball close while dribbling, with no change to authoritative state', () => {
    const lan = new LanSession({
      code: '1234', match: { id: 'game', playing: true }, players: [
        { id: 'me', slot: 3, online: true, name: 'Volta', ready: true },
      ],
    }, 'me', () => true)
    const a = snapshot(3)
    a.state.dribbler = 3
    lan.receive(a, 0)
    for (let i = 0; i < 8; i++) lan.command({ ...neutral(), x: 1 })
    lan.sample(.02, 50)
    expect(lan.state.ball.x).toBeGreaterThan(0)
    expect(lan.state.ball.x - lan.state.players[3]!.x).toBeCloseTo(KICKOFF.takerOffset)
    expect(a.state.ball.x).toBe(0)
    lan.receive(snapshot(6), 50)
    lan.sample(.02, 125)
    expect(lan.state.ball.x).toBe(0)
  })
})

describe('PC fixed FO4 and WASD presets', () => {
  it('maps Teamwork to R in classic FO4 and Y in WASD without PowerShot', () => {
    const classic = keyboard(practice('striker'), false, false)
    classic.down('KeyR'); classic.up('KeyR')
    expect(classic.sample().action).toBe('teamwork')
    expect(classic.codes.has('KeyF')).toBe(false)

    const wasd = keyboard(practice('striker'), false, true)
    wasd.down('KeyY'); wasd.up('KeyY')
    expect(wasd.sample().action).toBe('teamwork')
    expect(wasd.codes.has('KeyP')).toBe(false)
  })
})
