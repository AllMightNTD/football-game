import { BALL, DT, HZ, speed, type Body, type Football, type Point } from '../physics.ts'
import { advanceCursor, selectCursor, type Cursor, type Hit } from './events.ts'
import type { Intent } from './intent.ts'
import type { ActionId, Contact, Foot, MotionSet, Surface } from './motion.ts'
import { moveRunner, type Runner } from './movement.ts'
import { predictRoll, solveRoll } from './prediction.ts'
import { isCutAction, movementIntent, type CutGuide } from './transitions.ts'

export type Plan = {
  id: number, epoch: number, cycle: number, index: number, foot: Foot, surface: Surface,
  due: number, nextDue: number, target: Point, limit: number, adjustment?: Point,
}

const speedLimits = { close: 4, normal: 6, sprint: 10 }
const maxCorrection = .08
type Marker = Hit & { action: ActionId, epoch: number, delay: number, runner: Runner }
type Rates = Record<ActionId, number> | ((action: ActionId, speed: number) => number)

function upcoming(c: Cursor, set: MotionSet, rates: Rates, after: ActionId,
  afterPhase: number, r: Runner, intent: Intent, cut?: CutGuide): [Marker, Marker] | null {
  let first: Marker | undefined
  // Two seconds covers both contacts even at the slowest gait. Never chase a stalled clock.
  for (let delay = 0; delay <= 2 * HZ; delay++) {
    if (!set.clips[c.action].loop && c.cycles >= 1 - 1e-5) {
      if (c.action === after) return null
      c = selectCursor(c, after, afterPhase)
    }
    const meta = set.clips[c.action]
    const rate = typeof rates === 'function' ? rates(c.action, speed(r)) : rates[c.action]
    if (!meta.contacts.length || !(rate > 0 && rate <= HZ)) return null
    // Rates already include playback multiplier / exported GLB duration.
    const { hits, next } = advanceCursor(c, DT, 1, rate, meta)
    for (const hit of hits) {
      const { foot, phase } = hit.touch
      const plants = meta.footLocks.filter(l => l.startPhase <= phase && phase < l.endPhase)
      if (plants.length !== 1 || plants[0]!.foot === foot) return null
      // Live rates use the post-movement speed, but the incoming ball is still at
      // the start of the tick. Fixed-rate callers supply a synchronised pose.
      const runner = typeof rates === 'function' ? { ...r, x: r.x - DT * r.vx, z: r.z - DT * r.vz } : r
      const marker = { ...hit, action: c.action, epoch: c.epoch, delay, runner }
      if (first) return delay > first.delay ? [first, marker] : null
      first = marker
    }
    c = next
    const lookIntent = cut && !isCutAction(c.action)
      ? { dir: cut.exit, mode: intent.mode === 'sprint' ? 'normal' as const : intent.mode }
      : intent
    r = moveRunner(r, typeof rates === 'function' ? movementIntent(c.action, c.cycles, lookIntent, set, 'Controlled', cut) : intent)
  }
  return null
}

// In-place marker coordinates have +Z forward and +X to the runner's left.
function shoePosition(r: Runner, { shoe: [left, y, forward] }: Contact) {
  const f = r.facing
  return { x: r.x + f.x * forward + f.z * left, y, z: r.z + f.z * forward - f.x * left }
}

/** Match the centred Dribble guide. The sprint toe needs a 45° inward normal to clear the ball. */
export function receptionCenter(r: Runner, touch: Contact, action: ActionId = 'Dribble'): Point | null {
  const shoe = shoePosition(r, touch)
  const horizontalSq = BALL ** 2 - (BALL - shoe.y) ** 2
  let lateral = 0
  if (touch.surface === 'inside') {
    lateral = action === 'SprintDribble'
      ? (touch.foot === 'R' ? 1 : -1) * Math.sqrt(horizontalSq / 2)
      : -touch.shoe[0]
  }
  const forward = Math.sqrt(horizontalSq - lateral ** 2)
  if (!Number.isFinite(forward)) return null
  const f = r.facing
  return { x: shoe.x + f.x * forward + f.z * lateral, z: shoe.z + f.z * forward - f.x * lateral }
}

function reachable(r: Runner, touch: Contact, ball: Football) {
  const shoe = shoePosition(r, touch)
  const dx = ball.x - shoe.x, dz = ball.z - shoe.z
  const forward = dx * r.facing.x + dz * r.facing.z
  if (forward < 0) return false
  const height = BALL + (ball.y ?? 0) - shoe.y
  const left = dx * r.facing.z - dz * r.facing.x
  const inward = touch.foot === 'R' ? left : -left
  const wrongSide = touch.surface === 'inside' ? inward < 0 : touch.surface === 'outside' && inward > 0
  // Across the shoe, the nearest allowed point lies on the edge of the contact hemisphere.
  const correction = wrongSide
    ? Math.hypot(left, Math.hypot(forward, height) - BALL)
    : Math.abs(Math.hypot(dx, dz, height) - BALL)
  return correction <= maxCorrection
}

// Ease toward the incoming ball over the final four swing ticks, keeping the
// authored shoe height. Leave the last few millimetres for the forward stroke.
function swing(marker: Marker, ball: Football): Point | undefined {
  if (marker.delay > 4) return
  const shoe = shoePosition(marker.runner, marker.touch)
  const x = ball.x - shoe.x, z = ball.z - shoe.z
  const length = Math.hypot(x, z)
  const reach = length - Math.sqrt((BALL + .005) ** 2 - (BALL - shoe.y) ** 2)
  if (!(reach > 0 && reach <= maxCorrection)) return
  const weight = Math.min(1, (5 - marker.delay) / 4)
  return { x: x * reach * weight / length, z: z * reach * weight / length }
}

/** Re-evaluate after movement and before advancing this tick's cursor or ball. */
export function planTouch(id: number, tick: number, r: Runner, i: Intent, b: Football, c: Cursor,
  set: MotionSet, rates: Rates, after: ActionId, afterPhase: number,
  obstacles: readonly Body[], cut?: CutGuide): Plan | null {
  const pair = upcoming(c, set, rates, after, afterPhase, r, i, cut)
  if (!pair) return null
  const [hit, next] = pair
  const ball = predictRoll(b, hit.delay, obstacles)
  if (!ball) return null
  if (!reachable(hit.runner, hit.touch, ball)) return null
  const target = receptionCenter(next.runner, next.touch, next.action)
  const limit = hit.action === 'SprintStart' || hit.action === 'SprintDribble' ? speedLimits.sprint
    : isCutAction(hit.action) ? speedLimits.normal : speedLimits[i.mode]
  if (!target || !solveRoll(ball, target, next.delay - hit.delay, limit, obstacles)) return null
  return {
    id, epoch: hit.epoch, cycle: hit.cycle, index: hit.index, foot: hit.touch.foot, surface: hit.touch.surface,
    due: tick + hit.delay, nextDue: tick + next.delay, target, limit, adjustment: swing(hit, ball),
  }
}
