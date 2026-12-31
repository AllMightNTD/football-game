import { describe, expect, it } from 'vitest'
import { END, MOUTH, SIDE, distance, origin, stepBall, type Football } from '../shared/physics.ts'
import { predictBall, predictRoll, solveRoll } from '../shared/dribble/prediction.ts'
import type { ClipMeta, Contact, MotionSet } from '../shared/dribble/motion.ts'
import { planTouch, receptionCenter } from '../shared/dribble/planner.ts'

describe('ball prediction', () => {
  const obstacle = { ...origin(), x: .75 }

  it('copies the complete ball and includes deflections over exactly the requested ticks', () => {
    const b: Football = { ...origin(), vx: 5, y: .01, vy: -.1, spin: 1 }
    const expected = { ...b }
    for (let i = 0; i < 6; ++i) stepBall(expected, [obstacle])
    expect(expected.vx).toBeLessThan(0)
    expect(predictBall(b, 6, [obstacle])).toEqual(expected)
    expect(b).toEqual({ ...origin(), vx: 5, y: .01, vy: -.1, spin: 1 })
  })

  it('compensates for ground drag without mutating the original', () => {
    const b = origin(), target = { x: .86, z: 0 }
    const v = solveRoll(b, target, 22, 8)!
    expect(v.x).toBeGreaterThan(.86 / (22 / 60))
    expect(distance(predictBall({ ...b, vx: v.x, vz: v.z }, 22, []), target)).toBeLessThan(.02)
    expect(b).toEqual(origin())
  })

  it('rejects impossible speeds, invalid tick counts, flight and sidespin', () => {
    const target = { x: .86, z: 0 }
    for (const n of [0, -1, .5, Infinity]) expect(solveRoll(origin(), target, n, 8)).toBeNull()
    expect(solveRoll(origin(), { x: 30, z: 0 }, 22, 8)).toBeNull()
    expect(solveRoll(origin(), target, 22, 2.5)).toBeNull()
    for (const extra of [{ y: .1 }, { vy: .1 }, { spin: 1 }]) {
      expect(solveRoll({ ...origin(), ...extra }, target, 22, 8)).toBeNull()
    }
  })

  it('rejects crossings even near the endpoint and never fits a post rebound', () => {
    expect(solveRoll({ ...origin(), z: SIDE }, { x: 0, z: SIDE+.22 }, 10, 8)).toBeNull()
    expect(solveRoll({ ...origin(), x: END }, { x: END+.22, z: 0 }, 10, 8)).toBeNull()
    expect(solveRoll({ ...origin(), x: END-1, z: MOUTH }, { x: END-.3, z: MOUTH }, 20, 8)).toBeNull()
    expect(solveRoll({ ...origin(), x: -1 }, { x: 1.5, z: 0 }, 30, 8, [obstacle])).toBeNull()
  })

  it('rejects a powered approach that would already have bounced back off the post', () => {
    const b = { ...origin(), x: END-.9, z: MOUTH, vx: 40, powered: true }
    expect(predictBall(b, 1, []).vx).toBeLessThan(0)
    expect(predictRoll(b, 1, [])).toBeNull()
  })

  it('bounds the search by the physical speed cap even when the caller allows more', () => {
    const v = solveRoll(origin(), { x: .86, z: 0 }, 22, 1e6)!
    expect(predictBall({ ...origin(), vx: v.x }, 22, []).x).toBeCloseTo(.86, 2)
  })
})

// Rounded marker positions from the striker export. Unit tests also run before Blender builds it.
const right: Contact = { phase: 0, foot: 'R', surface: 'inside', shoe: [-.128, .149, .308] }
const left: Contact = { phase: .5, foot: 'L', surface: 'inside', shoe: [.128, .149, .308] }
const dribble: ClipMeta = {
  schemaVersion: 1, clip: 'Dribble', sourceFps: 60, startFrame: 0, endFrame: 44,
  loop: true, referenceSpeedMps: 2.1, cycleDistanceM: 1.54, contacts: [right, left],
  footLocks: [{ foot: 'L', startPhase: 0, endPhase: 8/44 }, { foot: 'R', startPhase: .5, endPhase: 30/44 }],
}
const start: ClipMeta = {
  ...dribble, clip: 'SprintStart', loop: false, endFrame: 30, referenceSpeedMps: 3.3, cycleDistanceM: 0,
  contacts: [{ ...right, phase: 12/30, shoe: [-.131, .164, .373] }],
  footLocks: [{ foot: 'L', startPhase: 4/30, endPhase: 15/30 }],
}
const sprint: ClipMeta = {
  ...dribble, clip: 'SprintDribble', endFrame: 60, referenceSpeedMps: 6, cycleDistanceM: 6,
  contacts: [{ ...right, shoe: [-.128, .193, .599] }, { ...left, shoe: [.128, .193, .599] }],
  footLocks: [{ foot: 'L', startPhase: 0, endPhase: .1 }, { foot: 'R', startPhase: .5, endPhase: .6 }],
}
const rates = { Idle: .5, Dribble: 60/44, SprintStart: 2, SprintDribble: 1, CutLeft: 60/36, CutRight: 60/36 }
const set: MotionSet = {
  schemaVersion: 1,
  clips: {
    Dribble: dribble, SprintStart: start, SprintDribble: sprint,
    Idle: { ...dribble, clip: 'Idle', contacts: [] },
    CutLeft: { ...start, clip: 'CutLeft' }, CutRight: { ...start, clip: 'CutRight' },
  },
  offsets: {
    L: { inside: [0,0,0], outside: [0,0,0], toe: [0,0,0], sole: [0,0,0] },
    R: { inside: [0,0,0], outside: [0,0,0], toe: [0,0,0], sole: [0,0,0] },
  },
}
const facing = { x: 1, z: 0 }
const runner = { ...origin(), vx: 2.5, facing }
const intent = { dir: facing, mode: 'normal' } as const
const ball = { ...origin(), x: .46764 }
const cursor = { action: 'Dribble', epoch: 4, cycles: 0 } as const

describe('planTouch', () => {
  it.each([
    { foot: 'R', cycles: 0, index: 0, side: 1 },
    { foot: 'L', cycles: .5, index: 1, side: -1 },
  ])('keeps the $foot contact on the marked side within one correction budget', ({ foot, cycles, index, side }) => {
    const motion = structuredClone(set)
    const c = { ...cursor, cycles }
    const approach = (z: number) => planTouch(1, 0, runner, intent, { ...ball, z: side * z },
      c, motion, rates, 'Dribble', 0, [])
    expect(approach(.256)).toBeNull()
    // At .207 the 79 mm lateral correction plus the radial gap exceeds 80 mm.
    expect(approach(.207)).toBeNull()
    expect(approach(.178)).toMatchObject({ foot, surface: 'inside' })
    motion.clips.Dribble.contacts[index]!.surface = 'outside'
    expect(approach(0)).toBeNull()
    expect(approach(.256)).toMatchObject({ foot, surface: 'outside' })
  })

  it('distinguishes the next lead measured from the runner from the roll measured from the ball', () => {
    const center = receptionCenter(runner, right)!
    expect(center.x).toBeCloseTo(.46764, 4)
    expect(center.z).toBeCloseTo(0)
    const plan = planTouch(7, 100, runner, intent, ball, cursor, set, rates, 'Dribble', 0, [])!
    expect(plan).toMatchObject({ id: 7, epoch: 4, cycle: 0, index: 0, foot: 'R', surface: 'inside',
      due: 100, nextDue: 122, limit: 6 })
    expect(plan.target.x - 2.5 * 22 / 60).toBeCloseTo(.46764, 4)
    expect(plan.target.z).toBeCloseTo(0)
    expect(distance(ball, plan.target)).toBeCloseTo(.91667, 4)
  })

  it('recomputes reception at a fractional marker tick for a changed pace', () => {
    const plan = planTouch(8, 100, { ...runner, vx: 1.95 }, { ...intent, mode: 'close' }, ball,
      cursor, set, { ...rates, Dribble: 1.95/1.54 }, 'Dribble', 0, [])!
    expect(plan).toMatchObject({ due: 100, nextDue: 123, limit: 4 })
    expect(plan.target.x).toBeCloseTo(1.21514, 4)
  })

  it('plans the left marker and the next cycle across a seam facing +Z', () => {
    const dir = { x: 0, z: 1 }
    const plan = planTouch(9, 15, { ...origin(), vz: 2.5, facing: dir }, { ...intent, dir },
      { ...origin(), z: .46764 }, { ...cursor, cycles: 5.5 }, set, rates, 'Dribble', 0, [])!
    expect(plan).toMatchObject({ cycle: 5, index: 1, foot: 'L', due: 15, nextDue: 37 })
    expect(plan.target.x).toBeCloseTo(0)
    expect(plan.target.z).toBeCloseTo(1.38431, 4)
  })

  it('hands off from frame 12 to the left reception 18 + 12 ticks later, accelerating up to 6 m/s', () => {
    const plan = planTouch(10, 100, runner, { ...intent, mode: 'sprint' }, { ...ball, x: 1.295 },
      { ...cursor, action: 'SprintStart' }, set, rates, 'SprintDribble', 18/60, [])!
    expect(plan).toMatchObject({ due: 112, nextDue: 142, foot: 'R', limit: 10 })
    // 17 accelerating steps at 2.7..5.9 m/s followed by 25 full-speed steps.
    expect(plan.target.x).toBeCloseTo(4.46856, 4)
    expect(plan.target.z).toBeCloseTo(.02323, 4)
  })

  it('mirrors the inward sprint normal for the right reception', () => {
    const dir = { x: 0, z: 1 }
    const plan = planTouch(11, 10, { ...origin(), vz: 6, facing: dir }, { dir, mode: 'sprint' },
      { ...origin(), x: -.02323, z: .75023 }, { ...cursor, action: 'SprintDribble', cycles: .5 },
      set, rates, 'SprintDribble', 0, [])!
    expect(plan.target.x).toBeCloseTo(.02323, 4)
    expect(plan.target.z).toBeCloseTo(3.75023, 4)
  })

  it('cancels when an incoming or outgoing straight roll becomes obstructed', () => {
    const r = { ...runner, x: -.8 }, b = { ...ball, x: -.287 }
    const obstacle = { ...origin(), x: .75 }
    expect(planTouch(1, 0, r, intent, b, cursor, set, rates, 'Dribble', 0, [])).not.toBeNull()
    expect(planTouch(1, 0, r, intent, b, cursor, set, rates, 'Dribble', 0, [obstacle])).toBeNull()
    const approach = { ...cursor, cycles: 20/44 }
    const incoming = { ...origin(), vx: 6, x: .4, z: -.128 }
    const block = { ...origin(), x: 1.239, z: -.128 }
    expect(planTouch(2, 0, runner, intent, incoming, approach, set, rates, 'Dribble', 0, [])?.due).toBe(2)
    expect(planTouch(2, 0, runner, intent, incoming, approach, set, rates, 'Dribble', 0, [block])).toBeNull()
  })

  it('rejects the wrong plant, an unreachable next shoe, and balls behind, high or far away', () => {
    for (const b of [{ ...ball, x: .103 }, { ...ball, y: .01 }, { ...ball, x: 2 }]) {
      expect(planTouch(1, 0, runner, intent, b, cursor, set, rates, 'Dribble', 0, [])).toBeNull()
    }
    for (const index of [0, 1]) {
      const bad = structuredClone(set)
      bad.clips.Dribble.footLocks[index]!.startPhase += .01
      expect(planTouch(1, 0, runner, intent, ball, cursor, bad, rates, 'Dribble', 0, [])).toBeNull()
    }
    const high = structuredClone(set)
    high.clips.Dribble.contacts[1]!.shoe[1] = .6
    expect(planTouch(1, 0, runner, intent, ball, cursor, high, rates, 'Dribble', 0, [])).toBeNull()
  })

  it('bounds look-ahead with no usable pair of markers', () => {
    for (const rate of [1e-12, 0, Infinity, 60]) {
      expect(planTouch(1, 0, runner, intent, ball, cursor, set, { ...rates, Dribble: rate }, 'Dribble', 0, [])).toBeNull()
    }
  })
})
