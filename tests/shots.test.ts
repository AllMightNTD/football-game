import { readFileSync } from 'node:fs'
import { Bone, Vector3 } from 'three'
import { poseLayer } from '../client/src/poseLayer.ts'
import { describe, expect, it } from 'vitest'
import { CAMERA, chaseAxis } from '../client/src/camera.ts'
import { keyboard } from '../client/src/controls.ts'
import { neutral, practice, restart, stepPractice, stepSquads, type Controls } from '../shared/training.ts'
import { BALL, END, HZ, MOUTH, distance, keeperIndex, origin, pitch, speed, stepBall } from '../shared/physics.ts'
import { contactPoint, phase, powerBarEval, timings, type Style } from '../shared/shots.ts'
import { ASSIST, KICKOFF, POWER_BAR } from '../shared/tuning.ts'
import { anchorAt, poseAt } from '../shared/shotPose.ts'
import { LanSession } from '../client/src/sync.ts'
import { matchClock, stepMatch } from '../shared/rules.ts'
import { CAPACITY } from '../shared/protocol.ts'

const idle = neutral()
const shot = { ...idle, shoot: true }
function start(kind: Style, extra: Partial<Controls> = {}) {
  const s = practice('striker'), p = s.players[3]!
  s.kickoffLocked = false; s.kickoffTakerId = -1
  for (const slot of [4, 5, 6, 7]) Object.assign(s.players[slot]!, { x: -18, z: (slot - 5.5) * 4 })
  p.x = kind === 'long' ? -.84 : END - 12
  s.ball.x = p.x + .84
  if (kind === 'volley') Object.assign(s.ball, { y: .97, vy: 1 })
  if (kind === 'running' || kind === 'instep') p.vx = kind === 'running' ? 5 : 2
  if (kind !== 'tap') p.charge = .55
  const action = kind === 'curl' || kind === 'chip' ? kind : undefined
  stepPractice(s, { ...shot, action, ...extra })
  return s
}
const releases = ['tap', 'stationary', 'instep', 'running', 'curl', 'chip', 'long', 'volley'] as const

describe('four-phase shot timeline', () => {
  it.each(releases)('%s applies one impulse on the contact frame and holds the aim', kind => {
    const s = start(kind), p = s.players[3]!, t = timings[kind]
    expect(p.swing?.kind).toBe(kind)
    expect(phase(p.swing!)).toBe('windup')
    const startX = p.x
    const keepsRun = kind === 'running' || kind === 'instep' || kind === 'curl'
    for (let i = 1; i < t.contact; i++) {
      expect(s.release).toBeUndefined()
      expect(speed(s.ball)).toBe(0)
      stepPractice(s, { ...idle, x: -1 })
    }
    if (!keepsRun) expect(p.x).toBe(startX)
    else expect(p.x).toBeGreaterThanOrEqual(startX)
    expect(s.release).toMatchObject({ kind, slot: 3, tick: t.contact })
    expect(phase(p.swing!)).toBe('contact')
    const foot = anchorAt(p.role, p.swing!)
    expect(distance(contactPoint(p, foot), s.ball)).toBeLessThan(.001)
    expect(s.ball.vx).toBeGreaterThan(10)
    expect(Math.abs(foot.y - BALL - (s.ball.y ?? 0))).toBeLessThan(.23)
    const release = s.release
    const contactX = p.x
    for (let j = 0; j < t.follow; j++) {
      stepPractice(s, { ...idle, x: -1 })
      expect(phase(p.swing!)).toBe('follow')
      if (!keepsRun) expect(p.x).toBe(contactX)
      expect(s.release).toBe(release)
    }
    const afterFollowX = p.x
    stepPractice(s, { ...idle, x: -1 })
    expect(p.x).toBeLessThan(afterFollowX)
    expect(p.swing).toBeUndefined()
  })

  it('uses distinct rig trajectories, including a sweeping aerial leg and the two reactions', () => {
    const frames = Object.keys(timings).map(kind => {
      const a = { kind: kind as Style, aim: { x: 1, z: 0 }, height: .85, charge: 1, side: 1, frame: 4 }
      return JSON.stringify([poseAt(a), poseAt({ ...a, frame: timings[a.kind].contact + 3 })])
    })
    expect(new Set(frames).size).toBe(Object.keys(timings).length)
  })

  it('reverses spin with the vertical aim and bends toward the targeted corner', () => {
    const edge = MOUTH - pitch.goalWidth * ASSIST.margin
    for (const z of [1, -1]) {
      const s = start('curl', { x: 1, z })
      for (let n = 1; n < timings.curl.contact; n++) stepPractice(s, idle)
      expect(s.ball.spin! * z).toBeGreaterThan(0)
      const ball = { ...s.ball }
      let scored: number | undefined
      for (let n = 0; n < 2 * HZ && scored === undefined; n++) scored = stepBall(ball)
      expect(scored).toBe(0)
      expect(ball.z * z).toBeCloseTo(edge, 0)
    }
  })

  it('whiffs when the ball is pushed away and locks the next shot', () => {
    const s = start('stationary'), p = s.players[3]!
    s.ball.z = 4
    for (let j = 1; j < timings.stationary.contact; j++) stepPractice(s, idle)
    expect(p.swing?.kind).toBe('whiff')
    expect(speed(s.ball)).toBe(0)
    expect(s.release).toBeUndefined()
    for (let j = 0; j < 7; j++) stepPractice(s, { ...shot, x: 1 })
    expect(p.swing?.kind).toBe('whiff')
    expect(p.x).toBe(END - 12)
  })

  it('does not pull an incoming aerial pass back to a late foot', () => {
    const s = start('volley')
    s.ball.vx = 14
    for (let n = 1; n < timings.volley.contact; n++) stepPractice(s, idle)
    expect(s.players[3]!.swing?.kind).toBe('whiff')
    expect(s.ball.vx).toBeGreaterThan(12)
    expect(s.release).toBeUndefined()
  })

  it('blocks during follow-through only and preserves the physical rebound', () => {
    const s = start('stationary')
    s.players[7]!.x = END - 10
    s.players[7]!.z = 0
    for (let j = 1; j < timings.stationary.contact + 3; j++) stepPractice(s, idle)
    expect(s.lastTouch).toBe(7)
    expect(s.players[3]!.swing?.kind).toBe('blocked')
    expect(s.ball.vx).toBeLessThan(0)
    expect(s.effect).toBeUndefined()
    stepPractice(s, shot)
    expect(s.players[3]!.swing?.kind).toBe('blocked')
  })

  it('interrupts a windup when the carrier is tackled', () => {
    const s = start('long')
    Object.assign(s.players[7]!, { x: s.players[3]!.x + .9, z: 0 })
    const cmds = Array(CAPACITY).fill(idle)
    cmds[7] = { ...idle, action: 'tackle', x: -1 }
    stepSquads(s, cmds)
    expect(s.players[3]).toMatchObject({ animation: 'hit', windup: 0 })
    expect(s.release).toBeUndefined()
  })

  it('keeper prepares without reading velocity until the shot leaves the foot', () => {
    const s = start('curl'), g = s.players[keeperIndex(1)]!.keeper!
    for (let j = 1; j < timings.curl.contact; j++) stepPractice(s, idle)
    expect(g.mode).toBe('ready')
    expect(g.reaction).toBe(0)
    expect(g.readTick).toBeUndefined()
    stepPractice(s, idle)
    expect(g.readTick).toBe(s.release!.tick)
    expect(g.reaction).toBe(1)
  })

  it('matches a keeper save to the shooter during follow-through', () => {
    const s = practice('striker')
    s.kickoffLocked = false; s.kickoffTakerId = -1
    s.players[3]!.x = END - 3.5
    s.ball.x = END - 2.66
    s.difficulty = 'hard'
    s.seed = 1
    stepPractice(s, shot)
    for (let j = 1; j < timings.tap.contact + 5; j++) stepPractice(s, idle)
    expect(s.lastTouch).toBe(keeperIndex(1))
    expect(s.players[3]!.swing?.kind).toBe('blocked')
  })
})

it('keeps PC chords separate from passes, defensive press, and WASD', () => {
  const s = practice('striker'), pad = keyboard(s, false, false)
  for (const key of ['KeyX', 'KeyZ']) {
    pad.down('KeyD'); pad.down(key); pad.up(key); pad.up('KeyD')
    expect(pad.sample()).toMatchObject({ action: key === 'KeyX' ? 'chip' : 'curl', shoot: true, pass: false })
  }
  const alt = keyboard(s, false, true)
  alt.down('KeyX'); alt.up('KeyX')
  expect(alt.sample().pass).toBe(true)
  s.ball.z = 7
  pad.down('KeyD')
  for (let i = 0; i < 12; i++) expect(pad.sample().press).toBe(true)
  pad.up('KeyD')
  expect(pad.sample().shoot).toBe(false)
  pad.down('KeyD'); pad.up('KeyD')
  stepPractice(s, pad.sample())
  expect(s.players[3]!.swing?.kind).toBe('whiff')
})

it('preserves the contact event across 20 Hz LAN samples', () => {
  const c = new LanSession({ code: '1234', players: [{ id: 'a', name: 'Anh', online: true, ready: true, slot: 3 }], match: { id: 'm', playing: true } }, 'a', () => true)
  const s = start('stationary')
  for (let j = 2; j <= 12; j++) {
    stepPractice(s, idle)
    if (j === 9 || j === 12) c.receive({ type: 'snapshot', clock: matchClock(), state: structuredClone(s), tick: j, match: 'm', ack: Array(CAPACITY).fill(0) }, (j - 9) * 1000 / 60)
  }
  c.sample(.01, 92)
  expect(c.state.effect).toBeUndefined()
  expect(c.state.ball.vx).toBe(0)
  c.sample(.02, 109)
  expect(c.state.effect?.tick).toBe(11)
  expect(c.state.players[3]!.swing!.frame).toBeCloseTo(11.04)
})

it('damps a fast reversal without overshooting and is independent of FPS', () => {
  function run(fps: number) {
    let x = 0
    for (let j = 0; j < fps; j++) x = chaseAxis(x, 0, 20, 40, 0, 19, 4, 1, 1 / fps)
    expect(x).toBeLessThanOrEqual(19)
    const next = chaseAxis(x, 0, 17, -40, 0, 19, 4, 1, 1 / fps)
    expect(next).toBeGreaterThan(17 - CAMERA.maxLead)
    return x
  }
  expect(run(30)).toBeCloseTo(run(144), 8)
})

it.each(['defender', 'striker'] as const)('matches the actual %s Blender rig for every contact', role => {
  const bytes = readFileSync('assets/characters/' + role + '.glb')
  type Joint = { name: string; children?: number[]; translation?: number[]; scale?: number[]; rotation?: number[] }
  const nodes: Joint[] = JSON.parse(bytes.toString('utf8', 20, 20 + bytes.readUInt32LE(12))).nodes
  const bones = nodes.map(n => {
    const bone = new Bone()
    bone.name = n.name
    if (n.translation) bone.position.fromArray(n.translation)
    if (n.rotation) bone.quaternion.fromArray(n.rotation)
    if (n.scale) bone.scale.fromArray(n.scale)
    return bone
  })
  nodes.forEach((n, i) => n.children?.forEach(j => bones[i]!.add(bones[j]!)))
  const rig = bones.find(b => b.name === 'Rig')!, toe = rig.getObjectByName('Ball.Anchor')!
  const layer = poseLayer(rig)
  for (const kind of releases) {
    const p = start(kind).players[3]!
    p.role = role
    const a = p.swing!
    a.frame = timings[kind].contact
    a.foot = 'R'
    for (const h of kind === 'volley' ? [.21, .6, 1, 1.65] : [0]) {
      a.height = h
      rig.position.y = layer.sample(p, 1 / 60)
      const at = toe.getWorldPosition(new Vector3())
      const rightAnchor = anchorAt(role, a)
      const leftAnchor = anchorAt(role, { ...a, foot: 'L', side: -a.side })
      expect(at.distanceTo(rightAnchor)).toBeLessThan(.001)
      expect(leftAnchor.x).toBeCloseTo(-rightAnchor.x, 9)
      expect(leftAnchor.y).toBeCloseTo(rightAnchor.y, 9)
      expect(Math.abs(at.y - h - BALL)).toBeLessThan(BALL)
      layer.clear()
    }
  }
})

describe('gameplay bug fixes (10.1 & 10.2)', () => {
  it('shoots accurately in all 8 directions, diagonals after moving right, and sudden reversals (10.1)', () => {
    const dirs = [[1, 0], [1, -1], [0, -1], [-1, -1], [-1, 0], [-1, 1], [0, 1], [1, 1]] as const
    for (const [dx, dz] of dirs) {
      const stand = practice('striker')
      stand.kickoffLocked = false; stand.kickoffTakerId = -1
      for (const slot of [0, 1, 2, 4, 5, 6, 7]) Object.assign(stand.players[slot]!, { x: -18, z: (slot - 3.5) * 3 })
      stand.players[3]!.x = 6; stand.ball.x = 6.84
      for (let t = 0; t < 4; t++) stepPractice(stand, { ...idle, x: dx, z: dz, charging: true })
      stepPractice(stand, { ...idle, x: dx, z: dz, shoot: true })
      for (let t = 0; t < 30 && !stand.release; t++) stepPractice(stand, { ...idle, x: dx, z: dz })
      expect(stand.release).toBeDefined()
      const standDot = (stand.release!.vx * dx + stand.release!.vz * dz) / (Math.hypot(stand.release!.vx, stand.release!.vz) * Math.hypot(dx, dz))
      expect(standDot).toBeGreaterThan(.92)

      for (const wait of [0, 1, 2, 4]) {
        const run = practice('striker')
        run.kickoffLocked = false; run.kickoffTakerId = -1
        for (const slot of [0, 1, 2, 4, 5, 6, 7]) Object.assign(run.players[slot]!, { x: -18, z: (slot - 3.5) * 3 })
        for (let t = 0; t < 20; t++) stepPractice(run, { ...idle, x: 1, z: 0 })
        for (let t = 0; t < wait; t++) stepPractice(run, { ...idle, x: dx, z: dz, charging: true })
        stepPractice(run, { ...idle, x: dx, z: dz, shoot: true })
        for (let t = 0; t < 30 && !run.release; t++) stepPractice(run, { ...idle, x: dx, z: dz })
        expect(run.release).toBeDefined()
        const runDot = (run.release!.vx * dx + run.release!.vz * dz) / (Math.hypot(run.release!.vx, run.release!.vz) * Math.hypot(dx, dz))
        expect(runDot).toBeGreaterThan(.92)
        expect(run.players[3]!.facing.x * dx + run.players[3]!.facing.z * dz).toBeGreaterThan(.99)
      }
    }
  })

  it('locks dribbling at kickoff, keeps opponents out of centre circle, and prevents double-touch (10.2)', () => {
    const s = practice('striker', true)
    expect(s.kickoffLocked).toBe(true)
    expect(s.kickoffTakerId).toBe(3)
    for (let t = 0; t < 25; t++) stepPractice(s, { ...idle, x: 1, charging: true })
    expect(s.ball).toEqual(origin())
    expect(s.dribbler).toBe(-1)
    expect(s.players[3]!.barValue).toBe(0)
    for (const i of [4, 5, 6, 7]) {
      expect(Math.hypot(s.players[i]!.x, s.players[i]!.z)).toBeGreaterThanOrEqual(KICKOFF.circleRadius)
    }
    restart(s, 0)
    stepPractice(s, { ...idle, pass: true })
    expect(s.kickoffLocked).toBe(false)
    expect(s.kickoffTakerId).toBe(3)
    expect(speed(s.ball)).toBeGreaterThan(3)
    const taker = s.players[3]!
    s.ball.x = taker.x + .7; s.ball.z = taker.z; s.ball.vx = 0; s.ball.vz = 0; s.loose = 0
    stepPractice(s, { ...idle, x: 1 })
    expect(s.dribbler).toBe(-1)
    s.ball.x = s.players[0]!.x + .5; s.ball.z = s.players[0]!.z
    stepPractice(s, idle)
    expect(s.kickoffTakerId).toBe(-1)

    s.score = [1, 0]; s.pause = 1
    stepPractice(s, idle)
    expect(s.kickoffLocked).toBe(true)
    expect(s.kickoffTakerId).toBe(3)

    // Repeats on Golden Goal kickoff (Away kicks off, Home stays outside centre circle)
    const clock = matchClock()
    clock.phase = 'live'; clock.remaining = 1; clock.kickoff = 1
    const m = practice('striker', false)
    m.score = [1, 1]
    stepMatch(clock, m, [])
    expect(clock.phase).toBe('goldenGoal')
    expect(m.kickoffLocked).toBe(true)
    expect(m.kickoffTakerId).toBe(7)
    expect(m.kickoffTeam).toBe(1)
    for (let t = 0; t < 40; t++) stepMatch(clock, m, [{ ...idle, x: 1, z: -1 }, { ...idle, x: 1, z: 1 }, { ...idle, x: 1, z: 0 }, { ...idle, x: 1, z: 0 }])
    for (const i of [0, 1, 2, 3]) {
      expect(Math.hypot(m.players[i]!.x, m.players[i]!.z)).toBeGreaterThanOrEqual(KICKOFF.circleRadius)
    }
  })
})

describe('FC Online power bar (section 9)', () => {
  it('gives accurate 4-bar sweet range (1-3.2 bars), penalizes overhit, and is seed-reproducible', () => {
    const a = powerBarEval({ seed: 42 }, 'instep', .65, 1)
    const b = powerBarEval({ seed: 42 }, 'instep', .65, 1)
    expect(a).toEqual(b)
    expect(a.zone).toBe('sweet')
    const low = powerBarEval({ seed: 42 }, 'instep', .12, 1)
    const high = powerBarEval({ seed: 42 }, 'instep', .98, 1)
    expect(low.zone).toBe('low')
    expect(high.zone).toBe('high')
    expect(a.power).toBeGreaterThan(low.power)
    expect(a.deviationDeg).toBeLessThan(high.deviationDeg)
    expect(high.overhit).toBeGreaterThan(.5)
    const tired = powerBarEval({ seed: 42 }, 'instep', .65, 0)
    expect(tired.deviationDeg).toBeCloseTo(a.deviationDeg * POWER_BAR.staminaFactorMax, 5)
  })

  it('does not show bar on short tap, cancels on lost ball or state change, and makes keeper saves harder in sweet spot', () => {
    const tapState = practice('striker')
    tapState.kickoffLocked = false; tapState.kickoffTakerId = -1
    tapState.players[3]!.x = 8; tapState.ball.x = 8.84
    for (let t = 0; t < 4; t++) stepPractice(tapState, { ...idle, charging: true })
    expect(tapState.players[3]!.charge).toBeLessThan(POWER_BAR.tapSeconds)
    stepPractice(tapState, { ...idle, shoot: true })
    expect(tapState.players[3]!.swing?.kind).toBe('tap')

    const lost = practice('striker')
    lost.kickoffLocked = false; lost.kickoffTakerId = -1
    lost.players[3]!.x = 8; lost.ball.x = 8.84
    for (let t = 0; t < 20; t++) stepPractice(lost, { ...idle, charging: true })
    expect(lost.players[3]!.barState).toBe('charging')
    lost.ball.x = 14
    stepPractice(lost, { ...idle, charging: true })
    expect(lost.players[3]!.barState).toBe('cancelled')
    expect(lost.players[3]!.barValue).toBe(0)
    stepPractice(lost, { ...idle, shoot: true })
    expect(lost.players[3]!.swing).toBeUndefined()

    const sw = practice('striker')
    sw.kickoffLocked = false; sw.kickoffTakerId = -1
    sw.players[3]!.x = 8; sw.ball.x = 8.84
    for (let t = 0; t < 15; t++) stepPractice(sw, { ...idle, charging: true })
    stepPractice(sw, { ...idle, change: true })
    expect(sw.players[3]!.barState).toBe('idle')
    expect(sw.players[3]!.barValue).toBe(0)

    let sweetGoals = 0, lowGoals = 0
    for (let i = 0; i < 120; i++) {
      for (const zone of ['sweet', 'low'] as const) {
        const ks = practice('striker')
        ks.kickoffLocked = false; ks.kickoffTakerId = -1
        for (const slot of [0, 1, 2, 4, 5, 6, 7]) Object.assign(ks.players[slot]!, { x: -18, z: (slot - 3.5) * 3 })
        ks.seed = (i * 1103515245 + 12345) >>> 0
        ks.difficulty = 'normal'
        ks.started = true
        const z = (i % 7 - 3) * .55
        ks.release = { tick: 1, slot: 3, kind: 'instep', x: 10, z, y: 0, vx: 26, vz: 0, power: 26, zone }
        Object.assign(ks.ball, { x: 10, z, vx: 26, vz: 0, y: .2, vy: 1.5 })
        for (let t = 0; t < 60 && !ks.pause && ks.lastTouch !== keeperIndex(1); t++) stepPractice(ks, idle)
        if (ks.pause) { if (zone === 'sweet') sweetGoals++; else lowGoals++ }
      }
    }
    expect(sweetGoals).toBeGreaterThan(lowGoals)
  })
})
