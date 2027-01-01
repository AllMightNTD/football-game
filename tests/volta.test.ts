import { describe, expect, it } from 'vitest'
import { BALL, END, MOUTH, SIDE, pitch, stepBall, TEAM_OUTFIELD, OUTFIELD_COUNT, keeperIndex } from '../shared/physics.ts'

describe('Volta enclosed cage physics', () => {
  it('exposes 5v5 squad constants and Volta cage dimensions', () => {
    expect(TEAM_OUTFIELD).toBe(4)
    expect(OUTFIELD_COUNT).toBe(8)
    expect(keeperIndex(0)).toBe(8)
    expect(keeperIndex(1)).toBe(9)
    expect(pitch.length).toBe(48)
    expect(pitch.width).toBe(26)
  })

  it('rebounds ball off side walls and triggers onWall callback', () => {
    const ball = { x: 0, z: SIDE - BALL - 0.1, vx: 6, vz: 10, y: 0, vy: 0, spin: 8 }
    let bounced = 0
    const scored = stepBall(ball, [], undefined, undefined, -1, () => { bounced++ })
    expect(scored).toBeUndefined()
    expect(bounced).toBeGreaterThan(0)
    expect(ball.vz).toBeLessThan(0)
    expect(Math.abs(ball.z)).toBeLessThanOrEqual(SIDE - BALL + 1e-6)
  })

  it('rebounds off end wall outside goal mouth instead of going out, while scoring inside mouth', () => {
    const wide = { x: END - BALL - 0.05, z: MOUTH + 2.5, vx: 15, vz: 0, y: 0.2, vy: 0 }
    let bounced = 0
    expect(stepBall(wide, [], undefined, undefined, -1, () => { bounced++ })).toBeUndefined()
    expect(bounced).toBeGreaterThan(0)
    expect(wide.vx).toBeLessThan(0)
    expect(wide.x).toBeLessThanOrEqual(END - BALL + 1e-6)

    const onTarget = { x: END - 0.05, z: 0, vx: 18, vz: 0, y: 0.4, vy: 0 }
    let scored: number | undefined
    for (let i = 0; i < 6 && scored === undefined; i++) scored = stepBall(onTarget)
    expect(scored).toBe(0)
  })

  it('rebounds high balls off the upper cage mesh without leaving the pitch', () => {
    const high = { x: 0, z: SIDE - BALL - 0.05, vx: 0, vz: 12, y: 3.1, vy: 1 }
    let bounced = 0
    stepBall(high, [], undefined, undefined, -1, () => { bounced++ })
    expect(bounced).toBeGreaterThan(0)
    expect(high.vz).toBeLessThan(0)
    expect(Math.abs(high.vz)).toBeLessThan(12 * 0.5)
    expect(Math.abs(high.z)).toBeLessThanOrEqual(SIDE - BALL + 1e-6)
  })

  it('prevents corner traps when ball is wedged against (+END, +SIDE) by a player', () => {
    const ball = { x: END - BALL - 0.02, z: SIDE - BALL - 0.02, vx: 12, vz: 12, y: 0, vy: 0 }
    const presser = [{ x: END - 0.7, z: SIDE - 0.7, vx: 5, vz: 5 }]
    for (let i = 0; i < 20; i++) stepBall(ball, presser)
    expect(Number.isFinite(ball.x) && Number.isFinite(ball.z)).toBe(true)
    expect(Math.abs(ball.x)).toBeLessThanOrEqual(END - BALL + 1e-5)
    expect(Math.abs(ball.z)).toBeLessThanOrEqual(SIDE - BALL + 1e-5)
  })
})
