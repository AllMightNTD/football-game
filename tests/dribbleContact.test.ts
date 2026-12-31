import { expect, it } from 'vitest'
import { BALL, origin, stepBall } from '../shared/physics.ts'
import { possessionAfter, resolveTouch, type Attempt } from '../shared/dribble/contact.ts'
import type { Plan } from '../shared/dribble/planner.ts'

const plan: Plan = {
  id: 7, epoch: 1, cycle: 0, index: 0, foot: 'R', surface: 'inside',
  due: 0, nextDue: 22, target: { x: .86, z: 0 }, limit: 6,
}
const attempt: Attempt = {
  epoch: 1, tick: 0, reachable: true, blocked: false,
  hit: { cycle: 0, index: 0, at: 0, touch: { foot: 'R', surface: 'inside', phase: 0, shoe: [0, 0, 0] } },
  from: [-.24, BALL, 0], to: [-BALL, BALL, 0],
}

it('launches once, changing only horizontal velocity and reaching the next mark under ground drag', () => {
  const b = { ...origin(), y: 0, vy: 0 }
  const hit = resolveTouch(plan, attempt, b, -1)
  expect(hit).toEqual({ consumed: 7, applied: true })
  const once = { ...b }
  expect(resolveTouch(plan, attempt, b, hit.consumed).applied).toBe(false)
  expect(b).toEqual(once)
  expect([b.x, b.y, b.z, b.vy]).toEqual([0, 0, 0, 0])
  for (let t = 0; t < 22; t++) stepBall(b)
  expect(b.x).toBeCloseTo(.86, 3)
  expect(b.z).toBe(0)
})

it('ignores stale or unrelated plans without consuming the real opportunity', () => {
  const b = origin()
  for (const p of [null, { ...plan, id: 4 }, { ...plan, due: 1 }, { ...plan, epoch: 2 },
    { ...plan, index: 1 }, { ...plan, cycle: 1 }, { ...plan, foot: 'L' as const },
    { ...plan, surface: 'outside' as const }]) {
    expect(resolveTouch(p, attempt, b, 5)).toEqual({ consumed: 5, applied: false })
  }
  expect(b).toEqual(origin())
})

it('consumes a matching marker even when blocked, out of reach, already inside or moving away', () => {
  const b = origin()
  const attempts: Attempt[] = [
    { ...attempt, reachable: false }, { ...attempt, blocked: true },
    { ...attempt, from: [-.4, BALL, 0], to: [-.241, BALL, 0] },
    { ...attempt, from: [-.18, BALL, 0], to: [.3, BALL, 0] },
    { ...attempt, from: [-.22, BALL, 0], to: [-.24, BALL, 0] },
  ]
  for (const a of attempts) expect(resolveTouch(plan, a, b, -1)).toEqual({ consumed: 7, applied: false })
  for (const extra of [{ x: 2 }, { y: .3 }, { vy: 1 }]) {
    const ball = { ...b, ...extra }
    expect(resolveTouch(plan, attempt, ball, -1)).toEqual({ consumed: 7, applied: false })
    expect(ball).toEqual({ ...b, ...extra })
  }
  expect(resolveTouch({ ...plan, limit: 1 }, attempt, b, -1)).toEqual({ consumed: 7, applied: false })
  expect(b).toEqual(origin())
})

it('sweeps relative to the incoming ball, detecting a mid-tick crossing but rejecting a receding ball', () => {
  const still: Attempt = { ...attempt, from: [-.25, BALL, 0], to: [-.25, BALL, 0] }
  expect(resolveTouch(plan, still, { ...origin(), vx: -30 }, -1).applied).toBe(true)
  expect(resolveTouch(plan, attempt, { ...origin(), vx: 2 }, -1).applied).toBe(false)
})

it('checks the sampled shoe at the marker, including its side and orientation', () => {
  const facing = { x: 0, z: 1 }
  for (const point of [[-.3, BALL, 0], [.2, BALL, -.08], [-.2, BALL, .08]] as const) {
    const marker = { fraction: .5, point, facing }
    expect(resolveTouch(plan, { ...attempt, marker }, origin(), -1).applied).toBe(false)
  }
})

it('consumes a grazing pass without pushing when the shoe is receding at the marker', () => {
  const b = origin()
  const grazing: Attempt = {
    ...attempt, from: [.27, BALL, -.216], to: [-.03, BALL, -.216],
    marker: { fraction: .98, point: [-.024, BALL, -.216], facing: { x: 0, z: 1 } },
  }
  expect(resolveTouch(plan, grazing, b, -1)).toEqual({ consumed: 7, applied: false })
  expect(b).toEqual(origin())
})

it('requires a successful reception for control and releases a lost ball', () => {
  expect(possessionAfter(false, false, 'Free')).toBe('Free')
  expect(possessionAfter(true, false, 'Free')).toBe('Receiving')
  expect(possessionAfter(true, false, 'Receiving')).toBe('Receiving')
  expect(possessionAfter(true, true, 'Receiving')).toBe('Controlled')
  expect(possessionAfter(true, false, 'Controlled')).toBe('Controlled')
  expect(possessionAfter(false, false, 'Controlled')).toBe('Free')
  expect(possessionAfter(false, false, 'Receiving')).toBe('Free')
})
