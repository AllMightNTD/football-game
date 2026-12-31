import { BALL, speed, type Football, type Point } from '../physics.ts'
import type { Cursor } from './events.ts'
import type { Intent, Mode } from './intent.ts'
import type { ActionId, Foot, MotionSet, Vec3 } from './motion.ts'
import type { Possession } from './contact.ts'
import type { Runner } from './movement.ts'

export type Locomotion = 'Idle' | 'Dribble' | 'SprintStart' | 'Sprint' | 'Cut'
export type CutGuide = { side: Foot, entryFacing: Point, exit: Point }
export type Transition = {
  state: Locomotion
  action: ActionId
  phase: number
  after: ActionId
  afterPhase: number
  committed: boolean
  cut?: CutGuide
}

export const SPRINT_ENTRY_PHASE = 18 / 60
const SPRINT_RETURN_PHASE = 11 / 44
const SPRINT_WINDOW_START = 30 / 44
const SPRINT_WINDOW_END = 36 / 44
const CUT_LEFT_AFTER_PHASE = 12 / 44
const CUT_RIGHT_AFTER_PHASE = 34 / 44
const CUT_MAX_CORRECTION = .08

export function initialTransition(): Transition {
  return { state: 'Idle', action: 'Idle', phase: 0, after: 'Idle', afterPhase: 0, committed: false }
}

/** 90-degree relative exit heading from the runner's facing before the cut (+X right, +Z down). */
export function cutExit(facing: Point, side: Foot): Point {
  const len = Math.hypot(facing.x, facing.z) || 1
  const fx = facing.x / len, fz = facing.z / len
  return side === 'L'
    ? { x: fz || 0, z: -fx || 0 }
    : { x: -fz || 0, z: fx || 0 }
}

/** Screen whether the requested cut matches the support foot and predicted ball reach. */
export function canCut(side: Foot, plant: Foot, ball: Football, shoe: Vec3): boolean {
  if (plant !== side) return false
  if ((ball.y ?? 0) !== 0 || (ball.vy ?? 0) !== 0 || (ball.spin ?? 0) !== 0) return false
  if (shoe[1] < -.005) return false
  const distance = Math.hypot(ball.x - shoe[0], BALL - shoe[1], ball.z - shoe[2])
  return Math.abs(distance - BALL) <= CUT_MAX_CORRECTION
}

function offMarker(phase: number) {
  const p = ((phase % 1) + 1) % 1
  if (p < .02) return .02
  if (p >= .49 && p < .52) return .52
  return p
}

export function isCutAction(action: ActionId): action is 'CutLeft' | 'CutRight' {
  return action === 'CutLeft' || action === 'CutRight'
}

const PHASE_EPS = 1e-5

/** Pace and steer the runner identically during live ticks and planner lookahead. */
export function movementIntent(action: ActionId, cycles: number, intent: Intent, set: MotionSet,
  owner: Possession = 'Controlled', cut?: CutGuide): Intent {
  if (action === 'SprintStart') {
    const lock = set.clips.SprintStart.footLocks[0]!
    // Keep normal speed until the support L foot finishes planting so the boot reaches frame 12 without slip.
    return cycles < lock.endPhase - PHASE_EPS ? { ...intent, mode: 'normal' } : { ...intent, mode: 'sprint' }
  }
  if (isCutAction(action) && cut) {
    const lock = set.clips[action].footLocks[0]!
    // Decelerate to close control along entry heading through plant release, then step into exit heading.
    return cycles < lock.endPhase - PHASE_EPS
      ? { dir: cut.entryFacing, mode: 'close' }
      : { dir: cut.exit, mode: 'close' }
  }
  if (action === 'Dribble' && intent.mode === 'sprint' && owner !== 'Free') {
    // Hold natural dribble pace while waiting for the L-plant window into SprintStart.
    return { ...intent, mode: 'normal' }
  }
  return intent
}

/** Choose the desired locomotion state and clip phase for the current tick. */
export function chooseTransition(c: Cursor, i: Intent, r: Runner, p: Possession, set: MotionSet,
  previous: Transition): Transition {
  const moving = i.dir.x !== 0 || i.dir.z !== 0
  const mps = speed(r)

  if (isCutAction(c.action)) {
    const side: Foot = c.action === 'CutLeft' ? 'L' : 'R'
    const lock = set.clips[c.action].footLocks[0]!
    const afterPhase = side === 'L' ? CUT_LEFT_AFTER_PHASE : CUT_RIGHT_AFTER_PHASE
    const cut = previous.cut ?? { side, entryFacing: r.facing, exit: cutExit(r.facing, side) }
    const committed = previous.committed || c.cycles >= lock.startPhase - PHASE_EPS
    if (c.cycles >= 1 - PHASE_EPS) {
      if (!moving && mps < .15) return initialTransition()
      return {
        state: 'Dribble', action: 'Dribble', phase: afterPhase,
        after: 'Dribble', afterPhase: 0, committed: false,
      }
    }
    if (!committed) {
      const sideSign = side === 'L' ? 1 : -1
      const lateral = (i.dir.x * cut.entryFacing.z - i.dir.z * cut.entryFacing.x) * sideSign
      const switched = (i.cut && i.cut !== side) || lateral < -.5
      if (!moving || p === 'Free' || switched) {
        if (!moving && mps < .15) return initialTransition()
        if (i.cut && i.cut !== side && p === 'Controlled') {
          const nextSide = i.cut
          const nextAction: ActionId = nextSide === 'L' ? 'CutLeft' : 'CutRight'
          return {
            state: 'Cut', action: nextAction, phase: 0,
            after: 'Dribble', afterPhase: nextSide === 'L' ? CUT_LEFT_AFTER_PHASE : CUT_RIGHT_AFTER_PHASE,
            committed: false,
            cut: { side: nextSide, entryFacing: cut.entryFacing, exit: cutExit(cut.entryFacing, nextSide) },
          }
        }
        return { state: 'Dribble', action: 'Dribble', phase: .25, after: 'Dribble', afterPhase: 0, committed: false }
      }
    }
    return {
      state: 'Cut', action: c.action, phase: c.cycles,
      after: 'Dribble', afterPhase, committed, cut,
    }
  }

  if (c.action === 'SprintStart') {
    const lock = set.clips.SprintStart.footLocks[0]!
    const committed = previous.committed || c.cycles >= lock.startPhase - PHASE_EPS
    const after: ActionId = i.mode === 'sprint' ? 'SprintDribble' : 'Dribble'
    const afterPhase = i.mode === 'sprint' ? SPRINT_ENTRY_PHASE : SPRINT_RETURN_PHASE
    if (c.cycles >= 1 - PHASE_EPS) {
      if (!moving && mps < .15) return initialTransition()
      return i.mode === 'sprint'
        ? { state: 'Sprint', action: 'SprintDribble', phase: SPRINT_ENTRY_PHASE, after: 'SprintDribble', afterPhase: 0, committed: false }
        : { state: 'Dribble', action: 'Dribble', phase: SPRINT_RETURN_PHASE, after: 'Dribble', afterPhase: 0, committed: false }
    }
    if (!committed && (i.mode !== 'sprint' || !moving || p === 'Free')) {
      if (!moving && mps < .15) return initialTransition()
      return { state: 'Dribble', action: 'Dribble', phase: SPRINT_WINDOW_START, after: 'Dribble', afterPhase: 0, committed: false }
    }
    return { state: 'SprintStart', action: 'SprintStart', phase: c.cycles, after, afterPhase, committed }
  }

  if (!moving && mps < .15) return initialTransition()

  // One-shot cut request while in Controlled locomotion.
  if (i.cut && p === 'Controlled' && (c.action === 'Dribble' || c.action === 'SprintDribble')) {
    const side = i.cut
    const action: ActionId = side === 'L' ? 'CutLeft' : 'CutRight'
    return {
      state: 'Cut', action, phase: 0,
      after: 'Dribble', afterPhase: side === 'L' ? CUT_LEFT_AFTER_PHASE : CUT_RIGHT_AFTER_PHASE,
      committed: false,
      cut: { side, entryFacing: r.facing, exit: cutExit(r.facing, side) },
    }
  }

  if (c.action === 'SprintDribble') {
    const phase = c.cycles % 1
    if (i.mode === 'sprint') {
      return { state: 'Sprint', action: 'SprintDribble', phase, after: 'SprintDribble', afterPhase: 0, committed: false }
    }
    return { state: 'Dribble', action: 'Dribble', phase: offMarker(phase), after: 'Dribble', afterPhase: 0, committed: false }
  }

  if (c.action === 'Dribble') {
    const phase = c.cycles % 1
    if (i.mode === 'sprint') {
      if (p === 'Free') {
        return { state: 'Sprint', action: 'SprintDribble', phase: offMarker(phase), after: 'SprintDribble', afterPhase: 0, committed: false }
      }
      if (p === 'Controlled' && phase >= SPRINT_WINDOW_START && phase < SPRINT_WINDOW_END) {
        return {
          state: 'SprintStart', action: 'SprintStart', phase: 0,
          after: 'SprintDribble', afterPhase: SPRINT_ENTRY_PHASE, committed: false,
        }
      }
    }
    return { state: 'Dribble', action: 'Dribble', phase, after: 'Dribble', afterPhase: 0, committed: false }
  }

  // From Idle: sprint freely if no ball is controlled; otherwise launch into Dribble.
  if (i.mode === 'sprint' && p === 'Free') {
    return { state: 'Sprint', action: 'SprintDribble', phase: 0, after: 'SprintDribble', afterPhase: 0, committed: false }
  }
  return { state: 'Dribble', action: 'Dribble', phase: 0, after: 'Dribble', afterPhase: 0, committed: false }
}

export function blendModeFor(action: ActionId, mode: Mode): Mode {
  if (action === 'SprintStart' || isCutAction(action)) return 'close'
  if (action === 'SprintDribble') return 'sprint'
  return mode === 'sprint' ? 'normal' : mode
}

export function clampHeading(facing: Point, dir: Point, limit: number): Point {
  const turn = -Math.atan2(facing.x * dir.z - facing.z * dir.x, facing.x * dir.x + facing.z * dir.z)
  const heading = Math.atan2(facing.x, facing.z) + Math.max(-limit, Math.min(limit, turn))
  return { x: Math.sin(heading), z: Math.cos(heading) }
}
