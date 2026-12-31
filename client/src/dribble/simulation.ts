import { Object3D, Quaternion, Vector3, type AnimationClip } from 'three'
import { clone } from 'three/examples/jsm/utils/SkeletonUtils.js'
import { HZ, origin, speed } from '../../../shared/physics.ts'
import { moveRunner, type Runner } from '../../../shared/dribble/movement.ts'
import type { Hit } from '../../../shared/dribble/events.ts'
import type { Intent } from '../../../shared/dribble/intent.ts'
import type { MotionSet } from '../../../shared/dribble/motion.ts'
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

export function createSimulation(rig: Object3D, clips: AnimationClip[], set: MotionSet) {
  const feet = makeFeet(rig, set)
  const animator = makeAnimator(rig, clips, set)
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

  let runner = start()
  let launchEnd = 0
  function steer(intent: Intent): Intent {
    const { action, cycles } = animator.cursor
    if (action !== 'Dribble' || (intent.dir.x === 0 && intent.dir.z === 0)) return intent
    const phase = cycles % 1
    const plant = set.clips.Dribble.footLocks.find(l => l.startPhase <= phase && phase < l.endPhase)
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
  function tick(intent: Intent) {
    snapshot()
    feet.restore()
    hits.length = 0
    const facing = runner.facing
    runner = freezeRunner(moveRunner(runner, steer(intent)))
    rig.position.set(runner.x, 0, runner.z)
    rig.rotation.y = Math.atan2(runner.facing.x, runner.facing.z)
    const mps = speed(runner)
    const id = mps < .15 ? 'Idle' : 'Dribble'
    if (animator.cursor.action !== id) {
      let phase = animator.entryPhase(id)
      // Turn over the inside support on launch. Keep the phase of a dribble still fading out.
      const turn = facing.z * runner.facing.x - facing.x * runner.facing.z
      if (id === 'Dribble' && phase === 0 && turn < -1e-6) {
        phase = set.clips.Dribble.footLocks.find(lock => lock.foot === 'R')!.startPhase
      }
      animator.select(id, intent.mode, phase)
      launchEnd = set.clips[id].footLocks.find(l => l.startPhase <= phase && phase < l.endPhase)?.endPhase ?? 0
    }
    const from = animator.cursor
    const markers = animator.step(mps)
    supportReachable = feet.solve(from)
    for (const hit of markers) {
      const fraction = (hit.at - from.cycles) / (animator.cursor.cycles - from.cycles)
      const { foot, surface, shoe } = hit.touch
      for (const { node, before, copy } of pairs) interpolate(copy, before, node, fraction)
      const actual = feet.sample(markerPose, foot, surface)
      // The export records the destination clip pose at the marker, even on frame zero.
      const target = markerPose.localToWorld(new Vector3(...shoe))
      hits.push({ ...hit, fraction, actual, target })
    }
  }

  function render(alpha: number) {
    for (const { node, before, draw } of pairs) interpolate(draw, before, node, alpha)
  }

  function reset() {
    feet.reset()
    launchEnd = 0
    runner = start()
    hits.length = 0
    rig.position.setScalar(0)
    rig.quaternion.identity()
    animator.reset()
    supportReachable = feet.solve(animator.cursor)
    snapshot()
    render(0)
  }

  return {
    tick, render, reset, dispose: animator.dispose, view, hits,
    get runner() { return runner },
    get supportReachable() { return supportReachable },
    get cursor() { return animator.cursor },
  }
}
