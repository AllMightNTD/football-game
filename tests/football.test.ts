import { timings } from '../shared/shots.ts'
import { describe, expect, it } from 'vitest'
import { keyboard } from '../client/src/controls.ts'
import { BALL, END, distance, goal, origin, pitch, speed, stepBall } from '../shared/physics.ts'
import { inReach, neutral, practice, stepPractice } from '../shared/training.ts'

describe('PC keyboard', () => {
  it('keeps shot modifiers until release, cancels fake shots and consumes actions once', () => {
    const s = practice('striker')
    const pad = keyboard(s, false, false)
    pad.down('KeyZ')
    pad.down('KeyD')
    expect(pad.sample().charging).toBe(true)
    pad.up('KeyZ')
    pad.up('KeyD')
    expect(pad.sample()).toMatchObject({ action: 'curl', shoot: true })
    expect(pad.sample()).toMatchObject({ shoot: false, charging: false })
    pad.down('KeyD')
    pad.down('KeyS')
    pad.up('KeyD')
    expect(pad.sample()).toMatchObject({ action: 'feint', shoot: false, pass: false })
    pad.clear()
    pad.down('KeyQ')
    pad.down('KeyD')
    pad.up('KeyD')
    expect(pad.sample()).toMatchObject({ action: 'chip', shoot: true })
    pad.down('KeyW')
    pad.up('KeyW')
    expect(pad.sample()).toMatchObject({ action: 'loftThrough', pass: true })
  })

  it('uses defensive actions away from the ball and preserves the LAN seat', () => {
    const s = practice('striker')
    s.selected = 1
    for (const lan of [true, false]) {
      const pad = keyboard(s, lan, false)
      pad.down('KeyD')
      expect(pad.sample()).toMatchObject({ press: true, charging: false })
      pad.up('KeyD')
      pad.down('KeyS')
      expect(pad.sample()).toMatchObject({ shoot: false, change: !lan })
      pad.down('KeyA')
      expect(pad.sample().action).toBe('slide')
    }
  })
})

describe('street football techniques', () => {
  it('keeps possession across a cut and a full reversal and enforces recovery', () => {
    for (const [x, z] of [[-1, 0], [0, 1], [0, -1]] as const) {
      const s = practice('striker')
      s.kickoffLocked = false; s.kickoffTakerId = -1
      const p = s.players[3]!
      for (let i = 0; i < 22; i++) stepPractice(s, { ...neutral(), x, z, action: i % 10 === 0 ? 'feint' : undefined })
      expect(p.cooldown).toBe(10)
      expect(inReach(p, s.ball)).toBe(true)
      expect((s.ball.x - p.x) * x + (s.ball.z - p.z) * z).toBeGreaterThan(.7)
    }
  })
  it('keeps a closer touch while holding C and tackles only within reach', () => {
    const s = practice('striker')
    s.kickoffLocked = false; s.kickoffTakerId = -1
    const p = s.players[3]!
    for (let i = 0; i < 22; i++) stepPractice(s, { ...neutral(), shield: true, x: 1 })
    expect(speed(p)).toBeCloseTo(4.1)
    expect(distance(s.ball, p)).toBeLessThan(.75)
    stepPractice(s, { ...neutral(), action: 'tackle' })
    expect(s.ball.vx).toBeGreaterThan(7)
    const away = practice('striker')
    away.selected = 0
    stepPractice(away, { ...neutral(), action: 'slide' })
    expect(away.players[0]!.animation).toBe('dive')
    expect(speed(away.ball)).toBe(0)
  })
  it('bends a finesse shot back towards goal and sends a chip over a defender', () => {
    const s = practice('striker')
    stepPractice(s, { ...neutral(), shoot: true, action: 'curl' })
    expect(speed(s.ball)).toBe(0)
    for (let i = 1; i < timings.curl.contact; i++) stepPractice(s, neutral())
    expect(s.ball.vz).toBeLessThan(0)
    for (let i = 0; i < 50; i++) stepPractice(s, neutral())
    expect(s.ball.vz).toBeGreaterThan(0)
    const lob = practice('striker')
    lob.kickoffLocked = false; lob.kickoffTakerId = -1
    lob.players[3]!.charge = 1.3
    Object.assign(lob.players[4]!, { x: 11, z: 0 })
    stepPractice(lob, { ...neutral(), shoot: true, action: 'chip' })
    for (let i = 1; i < timings.chip.contact + 32; i++) stepPractice(lob, neutral())
    expect(lob.ball.y).toBeGreaterThan(2)
    expect(lob.ball.x).toBeGreaterThan(11)
    expect(lob.ball.vx).toBeGreaterThan(0)
  })
  it('distinguishes a lead pass from an aerial pass and a short pass', () => {
    const pass = (action?: 'through' | 'loft' | 'loftThrough') => {
      const s = practice('striker')
      Object.assign(s.players[1]!, { x: 6, z: -4 })
      stepPractice(s, { ...neutral(), pass: true, action })
      expect(s.selected).not.toBe(3)
      return s.ball
    }
    const short = pass(), through = pass('through'), loft = pass('loft')
    expect(Math.abs(through.vz / through.vx)).toBeLessThan(Math.abs(short.vz / short.vx))
    expect(loft.vy).toBeGreaterThan(5)
    const high = pass('loftThrough')
    expect(high.vy).toBeGreaterThan(3)
    expect(short.vy).toBe(0)
  })
  it('reflects a ball hitting the crossbar and rebounds high shots off the upper cage wall', () => {
    const ball = { ...origin(), x: END + BALL, y: pitch.goalHeight, vx: 18 }
    expect(goal(ball)).toBeUndefined()
    ball.y = pitch.goalHeight - BALL
    ball.x = END - .25
    expect(stepBall(ball)).toBeUndefined()
    expect(ball.vx).toBeLessThan(0)
    Object.assign(ball, { x: END - .2, y: pitch.goalHeight + .5, vx: 18 })
    for (let i = 0; i < 2; i++) expect(stepBall(ball)).toBeUndefined()
    expect(ball.x).toBeLessThanOrEqual(END - BALL + 1e-6)
    expect(ball.vx).toBeLessThan(0)
  })
})
