import { speed, type Point } from '../physics.ts'
import type { Cursor } from './events.ts'
import type { Intent, Mode } from './intent.ts'
import type { ActionId, MotionSet } from './motion.ts'
import type { Possession } from './contact.ts'
import type { Runner } from './movement.ts'

export type Locomotion = 'Idle' | 'Dribble' | 'SprintStart' | 'Sprint' | 'Cut'
export type Transition = {
  state: Locomotion
  action: ActionId
  phase: number
  after: ActionId
  afterPhase: number
  committed: boolean
}

export const SPRINT_ENTRY_PHASE = 18 / 60
const SPRINT_RETURN_PHASE = 11 / 44
const SPRINT_WINDOW_START = 30 / 44
const SPRINT_WINDOW_END = 36 / 44

export function initialTransition(): Transition {
  return { state: 'Idle', action: 'Idle', phase: 0, after: 'Idle', afterPhase: 0, committed: false }
}

function offMarker(phase: number) {
  const p = ((phase % 1) + 1) % 1
  if (p < .02) return .02
  if (p >= .49 && p < .52) return .52
  return p
}

/** Pace the runner identically during live ticks and planner lookahead. */
export function movementIntent(action: ActionId, cycles: number, intent: Intent, set: MotionSet,
  owner: Possession = 'Controlled'): Intent {
  if (action === 'SprintStart') {
    const lock = set.clips.SprintStart.footLocks[0]!
    // Keep normal speed until the support L foot finishes planting so the boot reaches frame 12 without slip.
    return cycles < lock.endPhase ? { ...intent, mode: 'normal' } : { ...intent, mode: 'sprint' }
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

  if (c.action === 'SprintStart') {
    const lock = set.clips.SprintStart.footLocks[0]!
    const committed = previous.committed || c.cycles >= lock.startPhase
    const after: ActionId = i.mode === 'sprint' ? 'SprintDribble' : 'Dribble'
    const afterPhase = i.mode === 'sprint' ? SPRINT_ENTRY_PHASE : SPRINT_RETURN_PHASE
    if (c.cycles >= 1) {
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
  if (action === 'SprintStart') return 'close'
  if (action === 'SprintDribble') return 'sprint'
  return mode === 'sprint' ? 'normal' : mode
}

export function clampHeading(facing: Point, dir: Point, limit: number): Point {
  const turn = -Math.atan2(facing.x * dir.z - facing.z * dir.x, facing.x * dir.x + facing.z * dir.z)
  const heading = Math.atan2(facing.x, facing.z) + Math.max(-limit, Math.min(limit, turn))
  return { x: Math.sin(heading), z: Math.cos(heading) }
}
