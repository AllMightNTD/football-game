import { describe, expect, it } from 'vitest'
import { END, MOUTH, SIDE, distance, keeperIndex, pitch, speed, stepBall } from '../shared/physics.ts'
import { ASSIST, type AssistLevel } from '../shared/tuning.ts'
import { neutral, practice, stepPractice } from '../shared/training.ts'
import { keyboard } from '../client/src/controls.ts'

function cleanPitch(bots = false) {
  const s = practice('striker', bots)
  s.kickoffLocked = false
  s.kickoffTakerId = -1
  for (const slot of [4, 5, 6, 7]) Object.assign(s.players[slot]!, { x: -19, z: (slot - 5.5) * 4 })
  Object.assign(s.players[3]!, { x: 0, z: 0, facing: { x: 1, z: 0 } })
  Object.assign(s.ball, { x: .82, z: 0, vx: 0, vz: 0, y: 0, vy: 0 })
  return s
}

describe('FC Online 4 Pass Assist AI (Auto / Semi / Manual) & Bot Intelligence', () => {
  it('supports auto, semi, and manual passAssist levels cleanly', () => {
    const saved = ASSIST.passMode
    try {
      const testMode = (mode: AssistLevel) => {
        ASSIST.passMode = mode
        const s = cleanPitch()
        Object.assign(s.players[0]!, { x: 8, z: 6.2 }) // ~38 deg off horizontal
        Object.assign(s.players[1]!, { x: -10, z: -6 })
        Object.assign(s.players[2]!, { x: -10, z: 6 })
        const pad = keyboard(s, false, false)
        pad.down('ArrowRight'); pad.down('KeyS'); pad.up('KeyS'); pad.up('ArrowRight')
        stepPractice(s, pad.sample())
        return { receiver: s.effect?.receiver, vz: s.ball.vz }
      }
      const auto = testMode('auto')
      const semi = testMode('semi')
      const manual = testMode('manual')
      expect(auto.receiver?.slot).toBe(0)
      expect(auto.vz).toBeGreaterThan(2)
      // Semi has narrower cone (~32 deg), so 38 deg target is not auto-snapped
      expect(semi.receiver).toBeUndefined()
      // Manual never locks onto a receiver and travels straight along ArrowRight
      expect(manual.receiver).toBeUndefined()
      expect(Math.abs(manual.vz)).toBeLessThan(1e-6)
    } finally {
      ASSIST.passMode = saved
    }
  })

  it('uses a Volta wall-bank pass when direct lane near a sidewall is blocked in auto mode', () => {
    const saved = ASSIST.passMode
    try {
      ASSIST.passMode = 'auto'
      const s = cleanPitch()
      Object.assign(s.players[3]!, { x: -4, z: SIDE - 3.0, facing: { x: 1, z: 0 } })
      Object.assign(s.ball, { x: -3.18, z: SIDE - 3.0 })
      Object.assign(s.players[0]!, { x: 6, z: SIDE - 2.8 }) // teammate down the wing
      Object.assign(s.players[1]!, { x: -16, z: -6 })
      Object.assign(s.players[2]!, { x: -16, z: 6 })
      Object.assign(s.players[4]!, { x: 1, z: SIDE - 2.9 }) // opponent blocking direct line
      const pad = keyboard(s, false, false)
      pad.down('ArrowRight'); pad.down('KeyS'); pad.up('KeyS'); pad.up('ArrowRight')
      stepPractice(s, pad.sample())
      // Ball angled into the near wall (+Z) so it banks off the Volta board toward teammate
      expect(s.ball.vz).toBeGreaterThan(2)
      let hitWall = false
      const sim = { ...s.ball }
      for (let i = 0; i < 60; i++) {
        stepBall(sim, [], undefined, undefined, -1, () => { hitWall = true })
        if (hitWall && distance(sim, s.players[0]!) < 2.2) break
      }
      expect(hitWall).toBe(true)
      expect(distance(sim, s.players[0]!)).toBeLessThan(2.5)
    } finally {
      ASSIST.passMode = saved
    }
  })

  it('makes AI bots pass to an open teammate in midfield instead of blind-shooting from afar', () => {
    const s = cleanPitch(true)
    // Put Home DF (slot 0) as AI bot on the ball in own half, with human ST (slot 3) wide open ahead
    s.autoSwitch = 'manual'
    s.selected = 3
    Object.assign(s.players[0]!, { x: -12, z: 0, facing: { x: 1, z: 0 } })
    Object.assign(s.players[1]!, { x: -14, z: -8 })
    Object.assign(s.players[2]!, { x: -14, z: 8 })
    Object.assign(s.players[3]!, { x: -2, z: 0 })
    Object.assign(s.players[4]!, { x: -10.2, z: 1.9 }) // opponent pressing DF from the flank
    Object.assign(s.ball, { x: -11.2, z: 0, vx: 0, vz: 0 })

    let sawPass = false
    for (let t = 0; t < 45; t++) {
      stepPractice(s, neutral())
      if (s.effect && s.effect.team === 0 && (s.effect.kind === 'pass' || s.effect.kind === 'through')) {
        sawPass = true
        break
      }
    }
    expect(sawPass).toBe(true)
  })

  it('auto-switches solo control to closest Home defender when autoSwitch is enabled and opponent controls the ball', () => {
    const s = cleanPitch(true)
    s.autoSwitch = 'auto'
    s.selected = 3
    // Ball & Away attacker are deep in Home half near Home DF (slot 0), while selected ST (slot 3) is far away
    Object.assign(s.players[3]!, { x: 14, z: 0 })
    Object.assign(s.players[0]!, { x: -12, z: 0 })
    Object.assign(s.players[1]!, { x: -4, z: -8 })
    Object.assign(s.players[2]!, { x: -4, z: 8 })
    Object.assign(s.players[7]!, { x: -10, z: 0 })
    Object.assign(s.ball, { x: -10.6, z: 0, vx: 0, vz: 0 })
    s.dribbler = 7

    for (let t = 0; t < 15; t++) stepPractice(s, neutral())
    expect(s.selected).toBe(0)
  })
})

describe('FC Online 4 Shot Assist AI (Auto / Semi / Manual) & Smart Chip', () => {
  it('aims away from keeper on neutral auto shot, obeys up/down corner hold, reduces pull in semi, and disables in manual', () => {
    const saved = ASSIST.shotMode
    try {
      const fireShot = (mode: AssistLevel, aim: { x: number; z: number }, keeperZ: number) => {
        ASSIST.shotMode = mode
        const s = cleanPitch()
        Object.assign(s.players[3]!, { x: END - 10, z: 0, charge: .6, barValue: .7 })
        Object.assign(s.ball, { x: END - 9.16, z: 0 })
        s.players[keeperIndex(1)]!.z = keeperZ
        stepPractice(s, { ...neutral(), shoot: true, aim })
        return s.players[3]!.swing!
      }

      // Auto + neutral aim + keeper leaning +Z -> aims cleanly to open -Z far corner
      const autoAway = fireShot('auto', { x: 1, z: 0 }, 1.2)
      expect(autoAway.assist).toBeDefined()
      expect(autoAway.assist!.z).toBeLessThan(-1.0)
      expect(Math.abs(autoAway.assist!.z)).toBeLessThanOrEqual(MOUTH - pitch.goalWidth * ASSIST.margin + 1e-6)

      // Auto + explicit ArrowDown hold -> respects player choice for +Z corner
      const autoDown = fireShot('auto', { x: 1, z: .35 }, 1.2)
      expect(autoDown.assist!.z).toBeGreaterThan(1.0)

      // Semi has strictly smaller weight than Auto
      const semi = fireShot('semi', { x: 1, z: 0 }, 1.2)
      expect(semi.assist).toBeDefined()
      expect(semi.assist!.weight).toBeLessThan(autoAway.assist!.weight)

      // Manual applies zero directional pull
      const manual = fireShot('manual', { x: 1, z: .6 }, 1.2)
      expect(manual.assist).toBeUndefined()
    } finally {
      ASSIST.shotMode = saved
    }
  })

  it('lofts Q+D chip cleanly over an advancing goalkeeper', () => {
    const s = cleanPitch()
    Object.assign(s.players[3]!, { x: END - 9, z: 0, charge: .45, barValue: .55 })
    Object.assign(s.ball, { x: END - 8.16, z: 0 })
    // Keeper rushes off the line to x = END - 4.2
    Object.assign(s.players[keeperIndex(1)]!, { x: END - 4.2, z: 0 })
    stepPractice(s, { ...neutral(), shoot: true, action: 'chip', aim: { x: 1, z: 0 } })
    for (let i = 0; i < 15 && !s.release; i++) stepPractice(s, neutral())
    expect(s.release).toBeDefined()
    expect(s.ball.vy!).toBeGreaterThan(7.5)
    expect(speed(s.ball)).toBeGreaterThan(11)
  })
})
