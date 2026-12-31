import { Object3D, Quaternion, Vector3, type AnimationClip } from 'three'
import { clone } from 'three/examples/jsm/utils/SkeletonUtils.js'
import { BALL, HZ, SIDE, distance, origin, speed, stepBall, type Body, type Football, type Point } from '../../../shared/physics.ts'
import { possessionAfter, resolveTouch, type Possession } from '../../../shared/dribble/contact.ts'
import { planTouch, receptionCenter } from '../../../shared/dribble/planner.ts'
import { predictRoll, solveRoll } from '../../../shared/dribble/prediction.ts'
import { moveRunner, type Runner } from '../../../shared/dribble/movement.ts'
import { blendModeFor, canCut, chooseTransition, initialTransition, isCutAction, movementIntent, type Transition } from '../../../shared/dribble/transitions.ts'
import type { Hit } from '../../../shared/dribble/events.ts'
import type { Intent } from '../../../shared/dribble/intent.ts'
import type { ActionId, Foot, MotionSet, Vec3 } from '../../../shared/dribble/motion.ts'
import { makeAnimator } from './animation.ts'
import { makeFeet } from './feet.ts'

/** Same tick boundary as fixedClock, plus the fractional tick used for rendering. */
export function clock60(tick: () => void) {
  let remainder = 0
  return (seconds: number) => {
    remainder += seconds * HZ
    while (remainder >= 1 - 1e-9) {
      remainder--
      tick()
    }
    return Math.max(0, remainder)
  }
}

type Pose = { position: Vector3, quaternion: Quaternion, scale: Vector3 }
type Sample = Hit & { fraction: number, actual: Vector3, target: Vector3 }

function pose(): Pose {
  return { position: new Vector3(), quaternion: new Quaternion(), scale: new Vector3() }
}

function interpolate(out: Pose, a: Pose, b: Pose, t: number) {
  out.position.lerpVectors(a.position, b.position, t)
  out.quaternion.slerpQuaternions(a.quaternion, b.quaternion, t)
  out.scale.lerpVectors(a.scale, b.scale, t)
}

type RunnerState = { readonly [K in keyof Runner]: Readonly<Runner[K]> }

function freezeRunner(runner: Runner): RunnerState {
  Object.freeze(runner.facing)
  return Object.freeze(runner)
}

const start = () => freezeRunner({ ...origin(), facing: { x: 0, z: 1 } })

export type TraceRow = {
  tick: number
  action: ActionId
  phase: number
  foot?: Foot
  planId?: number
  markers: number
  impulses: number
  reason: string
  owner: Possession
  ball: Vec3
  shoe?: Vec3
  plant?: Vec3
  predicted?: Vec3
}

export type SimulationFixture = { action: ActionId, rate: number }
export type SimulationOptions = SimulationFixture | {
  start?: { x?: number, z?: number, facing?: Point }
  fixture?: SimulationFixture
  blendSeconds?: number
}

export function createSimulation(rig: Object3D, clips: AnimationClip[], set: MotionSet, options?: SimulationOptions) {
  const fixture = options && 'action' in options ? options : options?.fixture
  const startOption = options && 'start' in options ? options.start : undefined
  const blendOverride = options && 'blendSeconds' in options ? options.blendSeconds : undefined
  const initialRunner = () => {
    const f = startOption?.facing ?? { x: 0, z: 1 }
    const len = Math.hypot(f.x, f.z) || 1
    return freezeRunner({
      ...origin(),
      x: startOption?.x ?? 0,
      z: startOption?.z ?? 0,
      facing: { x: f.x / len, z: f.z / len },
    })
  }
  const feet = makeFeet(rig, set)
  const animator = makeAnimator(rig, clips, set)
  if (fixture) animator.select(fixture.action, 'normal', 0, 0)
  let runner = initialRunner()
  rig.position.set(runner.x, 0, runner.z)
  rig.rotation.y = Math.atan2(runner.facing.x, runner.facing.z)
  let supportReachable = feet.solve(animator.cursor)
  const view = clone(rig)
  const nodes: Object3D[] = []
  view.traverse(node => nodes.push(node))
  // The simulation rig holds the end pose. Keep direct references before celShade merges meshes.
  // Markers need a writable interpolated pose, without another mixer, mesh or skeleton.
  const copies = new Map<Object3D, Object3D>()
  rig.traverse(node => {
    const copy = new Object3D()
    copy.name = node.name
    if (node !== rig) copies.get(node.parent!)!.add(copy)
    copies.set(node, copy)
  })
  const markerPose = copies.get(rig)!
  const pairs = Array.from(copies, ([node, copy], i) => ({ node, copy, before: pose(), draw: nodes[i]! }))
  function snapshot() {
    for (const { node, before } of pairs) {
      before.position.copy(node.position)
      before.quaternion.copy(node.quaternion)
      before.scale.copy(node.scale)
    }
  }
  snapshot()

  const obstacles: Body[] = []
  function kickoff(): Football {
    return { ...origin(), ...receptionCenter(runner, set.clips.Dribble.contacts[0]!) }
  }
  let ball = kickoff(), owner: Possession = 'Free'
  let time = 0, consumed = -1, released = false
  let launchEnd = 0, touchline = 0
  let transition: Transition = initialTransition()
  function steer(intent: Intent): Intent {
    const { action, cycles } = animator.cursor
    if ((action !== 'Dribble' && action !== 'SprintDribble') || (intent.dir.x === 0 && intent.dir.z === 0)) return intent
    const phase = cycles % 1
    const plant = set.clips[action].footLocks.find(l => l.startPhase <= phase && phase < l.endPhase)
    if (!plant) return intent
    const { facing: f } = runner, { dir } = intent
    const turn = -Math.atan2(f.x * dir.z - f.z * dir.x, f.x * dir.x + f.z * dir.z)
    const outward = plant.foot === 'L' ? -1 : 1
    // The Idle anchor starts closer to the hip than a running plant. Reserve reach for push-off.
    const limit = (cycles < launchEnd ? 24 : 360) * Math.PI / 180 / HZ
    if (outward * turn <= limit) return intent
    const heading = Math.atan2(f.x, f.z) + outward * limit
    return { ...intent, dir: { x: Math.sin(heading), z: Math.cos(heading) } }
  }

  const hits: Sample[] = []
  function tick(intent: Intent): TraceRow {
    snapshot()
    hits.length = 0
    // Coast to a stop after the last playable straight pass. A turn or retreat
    // releases the brake, while holding the same key cannot run over the ball.
    if (intent.dir.z * touchline > .999) intent = { ...intent, dir: { x: 0, z: 0 } }
    else if (intent.dir.x || intent.dir.z) touchline = 0
    const { facing } = runner
    let next: Runner
    if (fixture) {
      next = moveRunner(runner, intent)
      transition = {
        state: fixture.action === 'Idle' ? 'Idle' : 'Dribble',
        action: fixture.action,
        phase: animator.cursor.cycles % 1,
        after: fixture.action,
        afterPhase: 0,
        committed: false,
      }
    } else {
      let desired = chooseTransition(animator.cursor, intent, runner, owner, set, transition)
      const paced = movementIntent(desired.action, desired.action === animator.cursor.action ? animator.cursor.cycles : 0,
        intent, set, owner, desired.cut)
      next = moveRunner(runner, steer(paced))
      // Re-check Idle threshold on post-movement speed.
      if (!isCutAction(desired.action) && desired.action !== 'SprintStart') {
        desired = chooseTransition(animator.cursor, intent, next, owner, set, transition)
      }
      // Only enter SprintStart when the frame-12 push can actually reach the ball and solve the chase.
      if (desired.action === 'SprintStart' && animator.cursor.action !== 'SprintStart') {
        const probe = { action: 'SprintStart' as const, epoch: animator.cursor.epoch + 1, cycles: 0 }
        const feasible = !released && planTouch(time, time, next, intent, ball, probe, set,
          animator.rateAt, desired.after, desired.afterPhase, obstacles)
        if (!feasible) {
          desired = {
            state: 'Dribble', action: 'Dribble', phase: animator.cursor.cycles % 1,
            after: 'Dribble', afterPhase: 0, committed: false,
          }
        }
      }
      // Only enter CutLeft/CutRight when the support foot matches, predicted shoe reaches the ball, and exit roll solves.
      if (isCutAction(desired.action) && animator.cursor.action !== desired.action && desired.cut) {
        const cutAction = desired.action
        const cutMeta = set.clips[cutAction]
        const plant = cutMeta.footLocks[0]!.foot
        const touch = cutMeta.contacts[0]!
        const contactDelay = Math.round(touch.phase * (cutMeta.endFrame - cutMeta.startFrame))
        let projected = next
        for (let d = 1; d < contactDelay; d++) {
          projected = moveRunner(projected, { dir: desired.cut.entryFacing, mode: 'close' })
        }
        const bAt = predictRoll(ball, contactDelay, obstacles)
        const f = projected.facing
        const shoe: [number, number, number] = [
          projected.x + f.x * touch.shoe[2] + f.z * touch.shoe[0],
          touch.shoe[1],
          projected.z + f.z * touch.shoe[2] - f.x * touch.shoe[0],
        ]
        const probe = { action: cutAction, epoch: animator.cursor.epoch + 1, cycles: 0 }
        const ok = !!bAt && !released && canCut(desired.cut.side, plant, bAt, shoe)
          && !!planTouch(time, time, next, intent, ball, probe, set, animator.rateAt,
            desired.after, desired.afterPhase, obstacles, desired.cut)
        if (!ok) {
          desired = {
            state: 'Dribble', action: 'Dribble', phase: animator.cursor.cycles % 1,
            after: 'Dribble', afterPhase: 0, committed: false,
          }
        }
      }
      transition = desired
      const id = transition.action
      if (animator.cursor.action !== id) {
        let phase = id === 'SprintStart' || isCutAction(id)
          || (id === 'SprintDribble' && animator.cursor.action === 'SprintStart')
          || (id === 'Dribble' && (animator.cursor.action === 'SprintStart' || animator.cursor.action === 'SprintDribble' || isCutAction(animator.cursor.action)))
          ? transition.phase
          : animator.entryPhase(id)
        // Turn over the inside support on launch. Keep the phase of a dribble still fading out.
        const turn = facing.z * next.facing.x - facing.x * next.facing.z
        if (id === 'Dribble' && phase === 0 && turn < -1e-6) {
          phase = set.clips.Dribble.footLocks.find(lock => lock.foot === 'R')!.startPhase
        }
        animator.select(id, blendModeFor(id, intent.mode), phase, blendOverride)
        launchEnd = set.clips[id].footLocks.find(l => l.startPhase <= phase && phase < l.endPhase)?.endPhase ?? 0
      }
    }
    const from = animator.cursor
    // Require separation after losing a plan. The greatest measured straight
    // lead during a reception is 0.71 m, so a live roll cannot re-arm itself.
    if (distance(ball, runner) > .8) released = false
    const rateFn = fixture
      ? (action: ActionId, spd: number) => action === fixture.action
        ? fixture.rate / ((set.clips[action].endFrame - set.clips[action].startFrame) / set.clips[action].sourceFps)
        : animator.rateAt(action, spd)
      : animator.rateAt
    const plan = !released && (intent.dir.x || intent.dir.z || isCutAction(from.action)) && from.action !== 'Idle'
      ? planTouch(time, time, next, intent, ball, from, set, rateFn,
        transition.after, transition.afterPhase, obstacles, transition.cut)
      : null
    // At rest the shoe must travel from Idle to the ball before marker zero can fire.
    const prepare = !fixture && plan && from.cycles === 0 && animator.blending && !speed(runner) && !speed(ball) &&
      intent.dir.x * facing.x + intent.dir.z * facing.z > .999
    const shoeFrom = plan?.due === time ? feet.read(plan.foot, plan.surface) : null
    feet.restore()
    if (!prepare) runner = freezeRunner(next)
    rig.position.set(runner.x, 0, runner.z)
    rig.rotation.y = Math.atan2(runner.facing.x, runner.facing.z)
    const markers = animator.step(speed(runner), fixture?.rate)
    supportReachable = feet.solve(from)
    if (plan || owner !== 'Free' || released) {
      const projected = { ...ball }
      const v = plan && markers.length && solveRoll(ball, plan.target, plan.nextDue - time, plan.limit, obstacles)
      if (v) { projected.vx = v.x; projected.vz = v.z }
      stepBall(projected, obstacles)
      feet.swing(new Vector3(projected.x, BALL + (projected.y ?? 0), projected.z), plan?.foot, plan?.adjustment)
    }
    let applied = false, impulses = 0, reason = ''
    for (const hit of markers) {
      const fraction = (hit.at - from.cycles) / (animator.cursor.cycles - from.cycles)
      const { foot, surface, shoe } = hit.touch
      for (const { node, before, copy } of pairs) interpolate(copy, before, node, fraction)
      const actual = feet.sample(markerPose, foot, surface)
      // The export records the destination clip pose at the marker, even on frame zero.
      const target = markerPose.localToWorld(new Vector3(...shoe))
      hits.push({ ...hit, fraction, actual, target })
      if (!plan) {
        reason ||= 'no-plan'
      } else if (plan.id <= consumed) {
        reason ||= 'duplicate'
      } else if (!supportReachable) {
        reason ||= 'support-unreachable'
      } else if (shoeFrom) {
        const result = resolveTouch(plan, {
          tick: time, epoch: from.epoch, hit, from: shoeFrom, to: feet.read(foot, surface),
          marker: { fraction, point: actual.toArray(), facing: runner.facing },
          reachable: supportReachable, blocked: false,
        }, ball, consumed)
        consumed = result.consumed
        if (result.applied) {
          applied = true
          impulses++
          reason = 'applied'
        } else {
          reason ||= 'miss'
        }
      } else {
        reason ||= 'wrong-marker'
      }
    }
    if (applied && plan) {
      const followingZ = plan.target.z + (plan.target.z - ball.z)
      if (Math.abs(followingZ) >= SIDE + BALL) touchline = Math.sign(followingZ)
    }
    stepBall(ball, obstacles)
    const canReach = !!plan && (!markers.length || applied)
    const cancelled = from.action === 'Idle' && !speed(runner) && !speed(ball)
    if (!canReach && (owner !== 'Free' || plan) && !cancelled) released = true
    owner = possessionAfter(canReach, applied, owner)
    const activeFoot = hits[0]?.touch.foot ?? plan?.foot
    const activeSurface = hits[0]?.touch.surface ?? plan?.surface ?? 'inside'
    const plantedFoot = feet.isPlanted('L') ? 'L' : feet.isPlanted('R') ? 'R' : undefined
    const clipMeta = set.clips[animator.cursor.action]
    const row: TraceRow = {
      tick: time,
      action: animator.cursor.action,
      phase: clipMeta.loop ? animator.cursor.cycles % 1 : animator.cursor.cycles,
      foot: activeFoot,
      planId: plan?.id,
      markers: markers.length,
      impulses,
      reason,
      owner,
      ball: [ball.x, BALL + (ball.y ?? 0), ball.z],
      shoe: activeFoot ? feet.read(activeFoot, activeSurface) : undefined,
      plant: plantedFoot ? feet.read(plantedFoot, 'sole') : undefined,
      predicted: plan ? [plan.target.x, BALL, plan.target.z] : undefined,
    }
    time++
    return row
  }

  function render(alpha: number) {
    for (const { node, before, draw } of pairs) interpolate(draw, before, node, alpha)
  }

  function reset() {
    feet.reset()
    launchEnd = 0
    touchline = 0
    transition = initialTransition()
    runner = initialRunner()
    ball = kickoff()
    owner = 'Free'
    time = 0
    consumed = -1
    released = false
    obstacles.length = 0
    hits.length = 0
    rig.position.set(runner.x, 0, runner.z)
    rig.rotation.set(0, Math.atan2(runner.facing.x, runner.facing.z), 0)
    animator.reset()
    if (fixture) animator.select(fixture.action, 'normal', 0, 0)
    supportReachable = feet.solve(animator.cursor)
    snapshot()
    render(0)
  }

  return {
    tick, render, reset, dispose: animator.dispose, view, hits, obstacles, isPlanted: feet.isPlanted,
    get ball() { return ball },
    get owner() { return owner },
    get runner() { return runner },
    get supportReachable() { return supportReachable },
    get cursor() { return animator.cursor },
  }
}
