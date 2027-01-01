import { expect, it } from 'vitest'
import { keyboard } from '../client/src/controls.ts'
import { neutral, passPreview, practice, stepPractice, stepSquads, type Controls } from '../shared/training.ts'
import { distance, keeperIndex, stepBall, END, MOUTH, SIDE, pitch } from '../shared/physics.ts'
import { ASSIST } from '../shared/tuning.ts'
import { powerBarEval, trajectory } from '../shared/shots.ts'

function setup(bots = false) {
  const s = practice('striker', bots)
  s.kickoffLocked = false
  s.kickoffTakerId = -1
  Object.assign(s.players[3]!, { x: 0, z: 0 })
  s.ball.x = .8
  for (const slot of [4, 5, 6, 7]) Object.assign(s.players[slot]!, { x: -16, z: (slot - 5.5) * 4 })
  Object.assign(s.players[0]!, { x: 8, z: 0 })
  Object.assign(s.players[1]!, { x: 7, z: -4 })
  Object.assign(s.players[2]!, { x: -10, z: 6 })
  return s
}
function pass(s: ReturnType<typeof setup>, keys: string[] = [], code = 'KeyS') {
  const pad = keyboard(s, false, false)
  for (const key of keys) pad.down(key)
  pad.down(code)
  pad.up(code)
  for (const key of keys) pad.up(key)
  stepPractice(s, pad.sample())
  return s.effect?.receiver
}
it('TC-B-01 no arrow uses facing with a 45 degree cone', () => {
  const s = setup()
  expect(pass(s)?.slot).toBe(0)
  const a = setup()
  a.players[3]!.facing = { x: 0, z: -1 }
  expect(pass(a)).toBeUndefined()
  expect(a.ball.vx).toBeCloseTo(0, 8)
})
it('TC-B-02 up chooses only within 40 degrees and ignores locked players', () => {
  const s = setup()
  Object.assign(s.players[1]!, { x: 1, z: -7 })
  expect(pass(s, ['ArrowUp'])?.slot).toBe(1)
  const locked = setup()
  Object.assign(locked.players[1]!, { x: 1, z: -7, recovery: 10 })
  expect(pass(locked, ['ArrowUp'])).toBeUndefined()
  expect(locked.selected).toBe(3)
  expect(locked.ball.vx).toBeCloseTo(0, 9)
})
it('TC-B-03 a defender in the lane costs more than a 30 degree correction', () => {
  const s = setup()
  Object.assign(s.players[4]!, { x: 4, z: 0 })
  expect(pass(s)).toMatchObject({ slot: 1, blocked: false })
  const a = setup()
  Object.assign(a.players[4]!, { x: 4, z: 0 })
  a.restricted = 1
  expect(pass(a)).toMatchObject({ slot: 0, blocked: true })
})
it('TC-B-04 a moving teammate leads the ball by velocity times flight', () => {
  for (const code of ['KeyS', 'KeyA']) {
    const s = setup(), mate = s.players[0]!
    mate.vz = 3
    const receive = pass(s, [], code)!
    expect(receive.slot).toBe(0)
    expect(receive.z - mate.z).toBeGreaterThan(1)
    const b = { ...s.ball }
    let ticks = 1
    while (ticks < 150 && b.x < receive.x) { stepBall(b); ticks++ }
    expect(distance(b, receive)).toBeLessThan(.22)
    const estimated = (receive.z - mate.z) / mate.vz
    expect(Math.abs(estimated - ticks / 60)).toBeLessThan(2 / 60)
  }
})
it('TC-B-05 the receiving bot closes on the committed through ball', () => {
  const s = setup(true), mate = s.players[0]!
  const receive = pass(s, [], 'KeyW')!
  expect(receive.slot).toBe(0)
  s.selected = 3 // keep slot 0 AI-controlled to verify off-ball bot chase
  const start = distance(mate, receive)
  for (let i = 0; i < 24; i++) stepPractice(s, neutral())
  expect(start - distance(mate, receive)).toBeGreaterThan(1.1)
  expect(mate.vx).toBeGreaterThan(1)
})
it('TC-B-06 excludes the keeper and honors the kickoff lock', () => {
  const s = setup()
  s.players[keeperIndex(0)]!.x = -5
  Object.assign(s.players[2]!, { x: 10, z: 6 })
  expect(pass(s, ['ArrowLeft'], 'KeyA')).toBeUndefined()
  expect(s.ball.vx).toBeLessThan(0)
  expect(pass(practice('striker'))).toBeUndefined()
})
it('rejects runs beyond the touchline and uses the raw heading', () => {
  const s = setup()
  Object.assign(s.players[0]!, { x: 0, z: SIDE - 1.1, vz: 4 })
  Object.assign(s.players[2]!, { x: -12, z: -6 })
  expect(pass(s, ['ArrowDown'])).toBeUndefined()
  expect(s.ball.vx).toBeCloseTo(0, 9)
  expect(s.ball.vz).toBeGreaterThan(0)
})
it('prefers the free corner for the configured seeded keeper read', () => {
  const s = setup()
  Object.assign(s.players[3]!, { x: END - 10, z: 1, charge: .6, barValue: .75 })
  Object.assign(s.ball, { x: END - 9.16, z: 1 })
  s.players[keeperIndex(1)]!.z = 1.3
  s.difficulty = 'easy'
  stepPractice(s, { ...neutral(), shoot: true })
  expect(s.players[3]!.swing!.assist!.z).toBeLessThan(0)
})
it('TC-B-07 diagonal input is frozen on press, opposite components cancel', () => {
  for (const code of ['KeyS', 'KeyA', 'KeyW']) {
    const s = setup()
    Object.assign(s.players[1]!, { x: 6, z: -6 })
    expect(pass(s, ['ArrowRight', 'ArrowUp'], code)?.slot).toBe(1)
    expect(s.ball.vx).toBeCloseTo(-s.ball.vz, 8)
  }
  const a = setup()
  expect(pass(a, ['ArrowUp', 'ArrowDown', 'ArrowRight'])?.slot).toBe(0)
})

function shot(z = 0, aim = { x: 1, z: 0 }, action?: Controls['action'], local = true, gauge = .75, x = END - 10) {
  const s = setup(), p = s.players[3]!
  Object.assign(p, { x, z, charge: .6, barValue: gauge })
  Object.assign(s.ball, { x: x + .8, z })
  const cmd = { ...neutral(), shoot: true, aim, action }
  if (local) stepPractice(s, cmd)
  else stepSquads(s, [neutral(), neutral(), neutral(), cmd, neutral(), neutral(), neutral(), neutral()])
  return p.swing!
}
it('TC-B-08 close shots pull both aim and depth inside the goal', () => {
  const a = shot(2.4)
  expect(a.assist).toBeDefined()
  expect(a.aim.z).toBeLessThan(0)
  expect(a.lockedLift).toBeGreaterThan(.9 + .75 * 1.75)
  expect(Math.abs(2.4 + 10 * a.aim.z / a.aim.x)).toBeLessThanOrEqual(MOUTH - pitch.goalWidth * ASSIST.margin + 1e-9)
})
it('TC-B-09 every accepted aim point respects the post margin', () => {
  let accepted = 0
  for (let z = -6; z <= 6; z++) for (const dz of [-1, 0, 1]) {
    const a = shot(z, { x: 1, z: dz })
    if (!a.assist) continue
    accepted++
    expect(a.assist.x).toBe(END)
    expect(Math.abs(a.assist.z)).toBeLessThanOrEqual(MOUTH - pitch.goalWidth * ASSIST.margin + 1e-9)
    expect(Math.abs(z + 10 * a.aim.z / a.aim.x)).toBeLessThanOrEqual(MOUTH - pitch.goalWidth * ASSIST.margin + 1e-9)
  }
  expect(accepted).toBeGreaterThan(8)
})
it('TC-B-10 rejects more than 35 degrees, long shots, volley and locked kickoffs', () => {
  expect(shot(0, { x: 0, z: 1 }).assist).toBeUndefined()
  expect(shot(0, { x: 1, z: 0 }, undefined, true, .75, 0).assist).toBeUndefined()
  const s = setup()
  s.players[3]!.x = END - 10
  Object.assign(s.ball, { x: END - 9.2, y: .85, vy: 1 })
  stepPractice(s, { ...neutral(), shoot: true })
  expect(s.players[3]!.swing?.kind).toBe('volley')
  expect(s.players[3]!.swing?.assist).toBeUndefined()
  const a = practice('striker')
  stepPractice(a, { ...neutral(), shoot: true })
  expect(a.players[3]!.swing?.assist).toBeUndefined()
})
it('TC-B-11 curl locks the selected corner and applies depth assistance', () => {
  const edge = MOUTH - pitch.goalWidth * ASSIST.margin
  for (const z of [-.15, .15]) {
    const aim = { x: 1, z }
    const a = shot(0, aim, 'curl')
    expect(a.assist?.weight).toBe(ASSIST.practice.curl)
    expect(a.assist?.z).toBeCloseTo(Math.sign(z) * edge, 6)
    expect(10 * a.aim.z / a.aim.x).toBeCloseTo(a.assist!.z, 6)
    expect(a.side).toBe(Math.sign(z))
    expect(a.lockedLift).not.toBeCloseTo(4.1 + .75 * 1.3, 5)
  }
})
it('TC-B-12 the bar still owns power and error, including outside sweet range', () => {
  for (const gauge of [.42, .75, .95]) {
    const a = shot(0, { x: 1, z: 0 }, undefined, true, gauge)
    const bar = powerBarEval({ seed: 97 }, 'stationary', gauge, 1)
    expect(a.lockedPower).toBe(bar.power)
    expect(a.lockedAngle).toBe(bar.angleRad)
  }
  expect(Math.abs(shot(0, undefined, undefined, true, .95).lockedAngle!)).toBeGreaterThan(Math.abs(shot().lockedAngle!))
})
it('TC-B-13 zero assistance reproduces the original power, angle and pass', () => {
  const saved = { ...ASSIST.practice }
  const before = setup()
  pass(before)
  try {
    Object.assign(ASSIST.practice, { pass: 0, shot: 0, curl: 0 })
    const a = shot(1)
    expect(a.assist).toBeUndefined()
    expect(a.aim).toEqual({ x: 1, z: 0 })
    const original = powerBarEval({ seed: 97 }, 'stationary', .75, 1)
    const kick = trajectory(setup(), a, { x: 0, z: 1 })
    expect(kick).toEqual({ direction: { x: Math.cos(original.angleRad), z: Math.sin(original.angleRad) }, power: original.power, lift: .9 + .75 * 1.75, spin: 0 })
    const s = setup()
    expect(pass(s)).toBeUndefined()
    expect(s.ball).toEqual(before.ball)
    expect(s.effect?.power).toBe(Math.sqrt(11.6 * 7.25 + 14))
  } finally { Object.assign(ASSIST.practice, saved) }
})
it('TC-B-14 practice and match use their configured weights', () => {
  for (const local of [true, false]) {
    const cfg = local ? ASSIST.practice : ASSIST.match
    expect(shot(0, undefined, undefined, local).assist?.weight).toBe(cfg.shot)
    expect(shot(0, undefined, 'curl', local).assist?.weight).toBe(cfg.curl)
    const s = setup()
    s.players[0]!.z = 2
    const cmd = { ...neutral(), aim: { x: 0, z: 0 }, pass: true }
    if (local) stepPractice(s, cmd)
    else stepSquads(s, [neutral(), neutral(), neutral(), cmd, neutral(), neutral(), neutral(), neutral()])
    const len = Math.hypot(8, 2)
    expect(s.ball.vz / s.ball.vx).toBeCloseTo((2 / len * cfg.pass) / (1 - cfg.pass + 8 / len * cfg.pass), 9)
  }
})
it('previews the aimed pass target before pressing pass and respects ASSIST.enabled', () => {
  const s = setup()
  const pad = keyboard(s, false, false)
  expect(passPreview(s, 3, pad.aim(), true)).toMatchObject({ slot: 0, blocked: false })
  Object.assign(s.players[1]!, { x: 1, z: -7 })
  pad.down('ArrowUp')
  expect(passPreview(s, 3, pad.aim(), true)).toMatchObject({ slot: 1, blocked: false })
  Object.assign(s.players[4]!, { x: 1, z: -3.5 })
  expect(passPreview(s, 3, pad.aim(), true)).toMatchObject({ slot: 1, blocked: true })
  pad.up('ArrowUp')
  s.players[3]!.barState = 'charging'
  expect(passPreview(s, 3, pad.aim(), true)).toBeUndefined()
  s.players[3]!.barState = 'idle'
  s.kickoffLocked = true
  expect(passPreview(s, 3, pad.aim(), true)).toBeUndefined()
  s.kickoffLocked = false
  s.dribbler = 4
  expect(passPreview(s, 3, pad.aim(), true)).toBeUndefined()
  s.dribbler = -1
  try {
    ASSIST.enabled = false
    expect(passPreview(s, 3, pad.aim(), true)).toBeUndefined()
    expect(shot(1).assist).toBeUndefined()
    expect(pass(s)).toBeUndefined()
  } finally { ASSIST.enabled = true }
})
