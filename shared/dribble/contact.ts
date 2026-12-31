import { BALL, clamp, stepBall, type Football, type Point } from '../physics.ts'
import type { Hit } from './events.ts'
import type { Vec3 } from './motion.ts'
import type { Plan } from './planner.ts'
import { solveRoll } from './prediction.ts'

export type Possession = 'Free' | 'Receiving' | 'Controlled'
export type Attempt = {
  tick: number, epoch: number, hit: Hit, from: Vec3, to: Vec3, reachable: boolean, blocked: boolean,
  marker?: { fraction: number, point: Readonly<Vec3>, facing: Point },
}

function approaching({ from, to, hit, marker }: Attempt, b: Football) {
  // Sweep in the ball's rest frame, using the unassisted incoming roll (including drag).
  const end = { ...b }
  stepBall(end)
  const x = from[0] - b.x, y = from[1] - BALL - (b.y ?? 0), z = from[2] - b.z
  const dx = to[0] - end.x - x, dy = to[1] - BALL - (end.y ?? 0) - y, dz = to[2] - end.z - z
  const closing = -(x * dx + y * dy + z * dz)
  if (!(closing > 0 && Math.hypot(x, y, z) >= BALL - 1e-6)) return false
  const t = clamp(closing / (dx * dx + dy * dy + dz * dz), 0, 1)
  if (marker) {
    // The mixed pose at the authored instant must agree with the same tick's sweep.
    const { fraction, point, facing } = marker
    if (!(fraction >= 0 && fraction < 1)) return false
    const rx = b.x + fraction * (end.x - b.x) - point[0]
    const rz = b.z + fraction * (end.z - b.z) - point[2]
    const ry = BALL + (b.y ?? 0) + fraction * ((end.y ?? 0) - (b.y ?? 0)) - point[1]
    // A grazing pass may have been approaching at tick start but be leaving now.
    if (!(rx * dx + ry * dy + rz * dz > 0)) return false
    if (!(Math.abs(Math.hypot(rx, ry, rz) - BALL) <= .025 && rx * facing.x + rz * facing.z >= 0)) return false
    const inward = (hit.touch.foot === 'R' ? 1 : -1) * (rx * facing.z - rz * facing.x)
    if (hit.touch.surface === 'inside' && inward < 0 || hit.touch.surface === 'outside' && inward > 0) return false
  }
  return Math.hypot(x + t * dx, y + t * dy, z + t * dz) <= BALL + .025
}

export function resolveTouch(plan: Plan | null, a: Attempt, b: Football, lastId: number) {
  const { cycle, index, touch } = a.hit
  if (!plan || !(plan.id > lastId) || plan.due !== a.tick || plan.epoch !== a.epoch ||
    plan.cycle !== cycle || plan.index !== index || plan.foot !== touch.foot || plan.surface !== touch.surface) {
    return { consumed: lastId, applied: false }
  }
  const v = a.reachable && !a.blocked && approaching(a, b)
    ? solveRoll(b, plan.target, plan.nextDue - plan.due, plan.limit)
    : null
  if (v) {
    b.vx = v.x
    b.vz = v.z
  }
  return { consumed: plan.id, applied: !!v }
}

export function possessionAfter(canReach: boolean, applied: boolean, previous: Possession): Possession {
  if (!canReach) return 'Free'
  return applied || previous === 'Controlled' ? 'Controlled' : 'Receiving'
}
