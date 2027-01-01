import { describe, expect, it } from 'vitest'
import { keyboard } from '../client/src/controls.ts'
import { END, distance, keeperIndex, speed } from '../shared/physics.ts'
import { timings } from '../shared/shots.ts'
import { award } from '../shared/futsal.ts'
import { hold } from '../shared/keeper.ts'
import { neutral, passPreview, practice, stepPractice } from '../shared/training.ts'
import { POWER_BAR } from '../shared/tuning.ts'

function openPitch() {
  const s = practice('striker', false)
  s.kickoffLocked = false
  s.kickoffTakerId = -1
  for (const slot of [4, 5, 6, 7]) Object.assign(s.players[slot]!, { x: -18, z: (slot - 5.5) * 4 })
  Object.assign(s.players[3]!, { x: 8, z: 0, facing: { x: 1, z: 0 } })
  Object.assign(s.ball, { x: 8.85, z: 0, vx: 0, vz: 0 })
  return s
}

describe('FC Online controls, shooting, dribbling and combos', () => {
  it('runs with ArrowRight + E and shoots accurately into the right goal with Right+D, Right+Up+D, Right+Down+D', () => {
    for (const [aimKeys, check] of [
      [['ArrowRight', 'KeyE'], (angle: number) => Math.abs(angle) < 12],
      [['ArrowRight', 'ArrowUp'], (angle: number) => angle < -4 && angle > -55],
      [['ArrowRight', 'ArrowDown'], (angle: number) => angle > 4 && angle < 55],
    ] as const) {
      const s = openPitch()
      const pad = keyboard(s, false, false)
      pad.down('KeyE'); pad.down('ArrowRight')
      for (let i = 0; i < 24; i++) stepPractice(s, pad.sample())
      pad.up('ArrowRight'); pad.up('KeyE')
      for (const k of aimKeys) pad.down(k)
      pad.down('KeyD')
      for (let i = 0; i < 24; i++) stepPractice(s, pad.sample())
      pad.up('KeyD')
      for (let i = 0; i < 18; i++) stepPractice(s, pad.sample())
      expect(s.ball.vx).toBeGreaterThan(15)
      const deg = Math.atan2(s.ball.vz, s.ball.vx) * 180 / Math.PI
      expect(check(deg)).toBe(true)
    }
  })

  it('supports D+D Driven Low Shot, C+D Trivela, and Timed Finishing (without anime PowerShot)', () => {
    // D+D Driven Low Shot
    const d = openPitch()
    const padD = keyboard(d, false, false)
    padD.down('ArrowRight'); padD.down('KeyD')
    for (let i = 0; i < 24; i++) stepPractice(d, padD.sample())
    padD.up('KeyD')
    stepPractice(d, padD.sample())
    padD.down('KeyD'); padD.up('KeyD')
    for (let i = 0; i < 14; i++) stepPractice(d, padD.sample())
    expect(d.release?.kind).toBe('driven')
    expect(d.ball.vy ?? 0).toBeLessThan(.6)
    expect(speed(d.ball)).toBeGreaterThan(22)

    // C+D Trivela curves opposite to Z+D curl from same wing
    const tri = openPitch()
    Object.assign(tri.players[3]!, { x: 14, z: 4 })
    Object.assign(tri.ball, { x: 14.84, z: 4 })
    const padT = keyboard(tri, false, false)
    padT.down('KeyC'); padT.down('ArrowRight'); padT.down('KeyD')
    for (let i = 0; i < 24; i++) stepPractice(tri, padT.sample())
    padT.up('KeyD')
    for (let i = 0; i < 16; i++) stepPractice(tri, padT.sample())
    expect(tri.release?.kind).toBe('trivela')
    expect(tri.ball.spin!).toBeGreaterThan(0)

    // Timed Finishing green timing boost
    try {
      POWER_BAR.timedFinishing = true
      const tf = openPitch()
      const padF = keyboard(tf, false, false)
      padF.down('ArrowRight'); padF.down('KeyD')
      for (let i = 0; i < 24; i++) stepPractice(tf, padF.sample())
      padF.up('KeyD')
      stepPractice(tf, padF.sample())
      while (tf.players[3]!.windup > 3) stepPractice(tf, padF.sample())
      padF.down('KeyD'); padF.up('KeyD')
      stepPractice(tf, padF.sample())
      expect(tf.players[3]!.timedGrade).toBe('green')
    } finally { POWER_BAR.timedFinishing = false }
  })

  it('separates ball-to-foot distance across C close dribble, normal dribble, E sprint and Knock-on', () => {
    const runGap = (input: Partial<ReturnType<typeof neutral>>) => {
      const s = openPitch()
      let maxGap = 0
      for (let i = 0; i < 36; i++) {
        stepPractice(s, { ...neutral(), x: 1, ...input })
        if (i > 12) maxGap = Math.max(maxGap, distance(s.players[3]!, s.ball))
      }
      return maxGap
    }
    const closeGap = runGap({ shield: true })
    const normalGap = runGap({})
    const sprintGap = runGap({ sprint: true })
    expect(closeGap).toBeLessThan(normalGap)
    expect(sprintGap).toBeGreaterThan(normalGap + .2)

    const k = openPitch()
    const pad = keyboard(k, false, false)
    pad.down('ArrowRight'); pad.down('KeyE')
    for (let i = 0; i < 10; i++) stepPractice(k, pad.sample())
    pad.up('KeyE'); pad.down('KeyE')
    stepPractice(k, pad.sample())
    expect(k.players[3]!.burst).toBeGreaterThan(15)
    expect(speed(k.ball)).toBeGreaterThan(10)
  })

  it('runs Q+S one-two overlap, Z+S driven pass faster than S, C jockey, and Q second-man press', () => {
    const s1 = openPitch()
    Object.assign(s1.players[0]!, { x: 16, z: 0 })
    const pad1 = keyboard(s1, false, false)
    pad1.down('KeyQ'); pad1.down('KeyS'); pad1.up('KeyS'); pad1.up('KeyQ')
    stepPractice(s1, pad1.sample())
    expect(s1.players[3]!.overlapRun).toBeGreaterThan(100)
    const startX = s1.players[3]!.x
    for (let i = 0; i < 30; i++) stepPractice(s1, neutral())
    expect(s1.players[3]!.x).toBeGreaterThan(startX + 1.5)

    const measurePass = (mod?: string) => {
      const s = openPitch()
      Object.assign(s.players[0]!, { x: 18, z: 0 })
      const pad = keyboard(s, false, false)
      if (mod) pad.down(mod)
      pad.down('KeyS'); pad.up('KeyS')
      if (mod) pad.up(mod)
      stepPractice(s, pad.sample())
      return speed(s.ball)
    }
    expect(measurePass('KeyZ')).toBeGreaterThan(measurePass() * 1.2)

    const def = openPitch()
    def.bots = true
    def.players[3]!.x = 0
    Object.assign(def.ball, { x: 10, z: 6 })
    const padDef = keyboard(def, false, false)
    padDef.down('KeyC'); padDef.down('KeyQ'); padDef.down('ArrowUp')
    for (let i = 0; i < 12; i++) stepPractice(def, padDef.sample())
    expect(def.players[3]!.facing.x).toBeGreaterThan(.6)
    expect(def.pressMate).toBeDefined()
    expect(END).toBe(24)
  })

  it('applies unified 4-bar power to S (near vs far selection), W (through depth), A (crosses, A->S fake, A+A low)', () => {
    const pickMate = (holdTicks: number) => {
      const s = openPitch()
      Object.assign(s.players[3]!, { x: -4, z: 0, facing: { x: 1, z: 0 } })
      Object.assign(s.ball, { x: -3.15, z: 0 })
      Object.assign(s.players[0]!, { x: 3, z: 0 })
      Object.assign(s.players[1]!, { x: 15, z: 0 })
      Object.assign(s.players[2]!, { x: -12, z: 6 })
      const pad = keyboard(s, false, false)
      pad.down('ArrowRight'); pad.down('KeyS')
      for (let i = 0; i < holdTicks; i++) stepPractice(s, pad.sample())
      const preview = passPreview(s, 3, pad.aim(), true)
      pad.up('KeyS'); pad.up('ArrowRight')
      stepPractice(s, pad.sample())
      return { preview: preview?.slot, receiver: s.effect?.receiver?.slot }
    }
    const shortPass = pickMate(8)
    const longPass = pickMate(36)
    expect(shortPass.preview).toBe(0)
    expect(shortPass.receiver).toBe(0)
    expect(longPass.preview).toBe(1)
    expect(longPass.receiver).toBe(1)

    const through = (holdTicks: number, mod?: string) => {
      const s = openPitch()
      Object.assign(s.players[3]!, { x: -6, z: 3 })
      Object.assign(s.ball, { x: -5.15, z: 3 })
      Object.assign(s.players[0]!, { x: 6, z: 3 })
      const pad = keyboard(s, false, false)
      if (mod) pad.down(mod)
      pad.down('ArrowRight'); pad.down('KeyW')
      for (let i = 0; i < holdTicks; i++) stepPractice(s, pad.sample())
      pad.up('KeyW')
      stepPractice(s, pad.sample())
      return { speed: speed(s.ball), leadX: s.effect?.receiver?.x ?? 0, spin: Math.abs(s.ball.spin ?? 0) }
    }
    const shortW = through(10)
    const deepW = through(38)
    expect(deepW.speed).toBeGreaterThan(shortW.speed + 2)
    expect(deepW.leadX).toBeGreaterThan(shortW.leadX + 2)
    expect(through(24, 'KeyZ').spin).toBeGreaterThan(4)

    const cross = (holdTicks: number, mod?: string) => {
      const s = openPitch()
      const pad = keyboard(s, false, false)
      if (mod) pad.down(mod)
      pad.down('ArrowRight'); pad.down('KeyA')
      for (let i = 0; i < holdTicks; i++) stepPractice(s, pad.sample())
      pad.up('KeyA')
      stepPractice(s, pad.sample())
      return { speed: speed(s.ball), vy: s.ball.vy ?? 0, spin: Math.abs(s.ball.spin ?? 0) }
    }
    const nearA = cross(10), farA = cross(42), drivenA = cross(30, 'KeyZ'), earlyA = cross(30, 'KeyQ')
    expect(farA.speed).toBeGreaterThan(nearA.speed + 4)
    expect(farA.vy).toBeGreaterThan(nearA.vy + 1.5)
    expect(drivenA.vy).toBeLessThan(farA.vy)
    expect(earlyA.spin).toBeGreaterThan(6)

    const fake = openPitch()
    const padF = keyboard(fake, false, false)
    padF.down('KeyA'); padF.down('KeyS'); padF.up('KeyA')
    expect(padF.sample()).toMatchObject({ action: 'feint', pass: false })

    const low = openPitch()
    const padL = keyboard(low, false, false)
    padL.down('KeyA'); padL.up('KeyA'); padL.sample()
    padL.down('KeyA')
    expect(padL.sample()).toMatchObject({ action: 'lowCross', pass: true })
  })

  it('applies 4-bar power to penalties, own-box clearances, and goalkeeper throw/punt distribution', () => {
    const pen = (holdTicks: number) => {
      const s = practice('striker')
      award(s, 'penalty', 0, { x: END - 4, z: 0 })
      s.selected = s.setPiece!.taker
      const pad = keyboard(s, false, false)
      pad.down('KeyD')
      for (let i = 0; i < holdTicks; i++) stepPractice(s, pad.sample())
      pad.up('KeyD')
      for (let i = 0; i < timings.stationary.contact + 2; i++) stepPractice(s, pad.sample())
      return { vy: s.ball.vy ?? 0, power: speed(s.ball) }
    }
    const safePen = pen(20), highPen = pen(46)
    expect(highPen.vy).toBeGreaterThan(safePen.vy + 2.5)
    expect(highPen.power).toBeGreaterThan(safePen.power + 3)

    const clr = openPitch()
    Object.assign(clr.players[3]!, { x: -END + 3, z: 0, facing: { x: 1, z: 0 } })
    Object.assign(clr.ball, { x: -END + 3.84, z: 0 })
    const padC = keyboard(clr, false, false)
    padC.down('ArrowRight'); padC.down('KeyD')
    for (let i = 0; i < 24; i++) stepPractice(clr, padC.sample())
    padC.up('KeyD')
    for (let i = 0; i < 16; i++) stepPractice(clr, padC.sample())
    expect(clr.ball.vy ?? 0).toBeGreaterThan(4.5)

    const dist = (key: 'KeyS' | 'KeyD', holdTicks: number) => {
      const s = openPitch()
      hold(s, 0)
      const pad = keyboard(s, false, false)
      pad.down('ArrowRight'); pad.down(key)
      for (let i = 0; i < holdTicks; i++) stepPractice(s, pad.sample())
      expect(s.players[keeperIndex(0)]!.barState).toBe('charging')
      pad.up(key)
      stepPractice(s, pad.sample())
      return { heldBy: s.heldBy, vx: s.ball.vx, vy: s.ball.vy ?? 0 }
    }
    const keeperThrow = dist('KeyS', 14)
    const keeperPunt = dist('KeyD', 38)
    expect(keeperThrow.heldBy).toBe(-1)
    expect(keeperPunt.heldBy).toBe(-1)
    expect(keeperPunt.vy).toBeGreaterThan(keeperThrow.vy + 4)
    expect(keeperPunt.vx).toBeGreaterThan(keeperThrow.vx + 6)
  })
})
