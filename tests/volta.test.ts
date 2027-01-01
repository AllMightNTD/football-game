import { describe, expect, it } from 'vitest'
import { BALL, END, HZ, MOUTH, SIDE, origin, pitch, stepBall, TEAM_OUTFIELD, OUTFIELD_COUNT, keeperIndex } from '../shared/physics.ts'
import { COUNTDOWN, MATCH_DURATION, RESULTS, liveHalf, matchClock, stepMatch } from '../shared/rules.ts'
import { calls, foul } from '../shared/futsal.ts'
import { neutral, practice, stepPractice } from '../shared/training.ts'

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

    // Regression: a slow rolling shot crossing the goal line through stepPractice must score, never stall at END-BALL
    const slow = practice('striker', false)
    slow.kickoffLocked = false; slow.kickoffTakerId = -1
    for (const slot of [0, 1, 2, 3, 4, 5, 6, 7]) Object.assign(slow.players[slot]!, { x: -18, z: slot })
    Object.assign(slow.players[keeperIndex(1)]!, { x: END - 1, z: 5 })
    Object.assign(slow.ball, { x: END - 1.5, z: 0, vx: 8, vz: 0, y: 0, vy: 0 })
    for (let i = 0; i < 30 && !slow.pause; i++) stepPractice(slow, neutral())
    expect(slow.score).toEqual([1, 0])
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

describe('Volta 4-minute single half and Golden Goal rules', () => {
  it('runs 3s countdown -> 4:00 live period -> result when score is decided', () => {
    expect(MATCH_DURATION).toBe(240 * HZ)
    expect(COUNTDOWN).toBe(3 * HZ)
    expect(RESULTS).toBe(10 * HZ)
    const c = matchClock(), s = practice('striker', false)
    for (let i = 0; i < COUNTDOWN; i++) stepMatch(c, s, [])
    expect(c.phase).toBe('live')
    expect(c.remaining).toBe(MATCH_DURATION)
    expect(liveHalf(c)).toBe(true)

    s.score = [2, 1]
    c.remaining = 1
    stepMatch(c, s, [])
    expect(c.phase).toBe('result')
    expect(c.remaining).toBe(RESULTS)
    expect(liveHalf(c)).toBe(false)
  })

  it('enters goldenGoal when tied at 00:00 (even during goal celebration) and ends on next goal', () => {
    const c = matchClock(), s = practice('striker', false)
    c.phase = 'live'
    c.remaining = 1
    s.score = [2, 2]
    s.pause = 20 // goal celebration still active right as regulation hits 00:00
    stepMatch(c, s, [])
    expect(c.phase).toBe('goldenGoal')
    expect(liveHalf(c)).toBe(true)

    // Finish the remaining celebration ticks so golden goal kickoff starts
    for (let i = 0; i < 25 && s.pause > 0; i++) stepMatch(c, s, [])
    expect(s.pause).toBe(0)
    expect(c.phase).toBe('goldenGoal')
    const prevOvertime = c.overtimeTicks
    stepMatch(c, s, [])
    expect(c.overtimeTicks).toBeGreaterThan(prevOvertime)

    // Score the winning golden goal
    s.kickoffLocked = false
    s.ball = { ...origin(), x: END + 0.18, vx: 15, vz: 0 }
    stepMatch(c, s, [])
    expect(s.score).toEqual([3, 2])
    expect(s.pause).toBe(2 * HZ)
    for (let i = 0; i < 2 * HZ; i++) stepMatch(c, s, [])
    expect(c.phase).toBe('result')
    expect(c.remaining).toBe(RESULTS)
  })

  it('uses only direct free kick and penalty fouls (no kick-ins, corners, or 10m kicks)', () => {
    expect(Object.keys(calls).sort()).toEqual(['direct', 'penalty'])
    const s = practice('striker', false)
    for (let i = 0; i < 8; i++) foul(s, 0, { x: 0, z: 0 })
    expect(s.setPiece?.kind).toBe('direct')
    foul(s, 0, { x: -END + 2, z: 0 })
    expect(s.setPiece?.kind).toBe('penalty')
  })
})
