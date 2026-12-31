import { Quaternion, Vector3, type AnimationClip, type Object3D } from 'three'
import { clone } from 'three/examples/jsm/utils/SkeletonUtils.js'
import { HZ, origin, speed } from '../../../shared/physics.ts'
import { moveRunner, type Runner } from '../../../shared/dribble/movement.ts'
import type { Hit } from '../../../shared/dribble/events.ts'
import type { Intent } from '../../../shared/dribble/intent.ts'
import type { MotionSet } from '../../../shared/dribble/motion.ts'
import { makeAnimator } from './animation.ts'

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
  const animator = makeAnimator(rig, clips, set)
  const view = clone(rig)
  const nodes: Object3D[] = []
  view.traverse(node => nodes.push(node))
  // The simulation rig holds the end pose. Keep direct references before celShade merges meshes.
  const previous = new Map<Object3D, Pose>()
  rig.traverse(node => previous.set(node, pose()))
  const pairs = Array.from(previous, ([node, before], i) => ({ node, before, draw: nodes[i]! }))
  function snapshot() {
    for (const { node, before } of pairs) {
      before.position.copy(node.position)
      before.quaternion.copy(node.quaternion)
      before.scale.copy(node.scale)
    }
  }
  snapshot()

  // Evaluate just the chain above the contact, without changing either rig or advancing time.
  const local = pose()
  function toWorld(point: Vector3, node: Object3D | null, fraction: number) {
    while (node) {
      interpolate(local, previous.get(node)!, node, fraction)
      point.multiply(local.scale).applyQuaternion(local.quaternion).add(local.position)
      if (node === rig) break
      node = node.parent
    }
    return point
  }

  let runner = start()
  const hits: Sample[] = []
  function tick(intent: Intent) {
    snapshot()
    hits.length = 0
    runner = freezeRunner(moveRunner(runner, intent))
    rig.position.set(runner.x, 0, runner.z)
    rig.rotation.y = Math.atan2(runner.facing.x, runner.facing.z)
    const mps = speed(runner)
    const id = mps < .15 ? 'Idle' : 'Dribble'
    if (animator.cursor.action !== id) animator.select(id, intent.mode, animator.entryPhase(id))
    const from = animator.cursor.cycles
    const markers = animator.step(mps)
    rig.updateMatrixWorld(true)
    for (const hit of markers) {
      const fraction = (hit.at - from) / (animator.cursor.cycles - from)
      const { foot, surface, shoe } = hit.touch
      const bone = rig.getObjectByName('Foot' + foot)!
      const actual = toWorld(new Vector3(...set.offsets[foot][surface]), bone, fraction)
      // The export records the destination clip pose at the marker, even on frame zero.
      const target = toWorld(new Vector3(...shoe), rig, fraction)
      hits.push({ ...hit, fraction, actual, target })
    }
  }

  function render(alpha: number) {
    for (const { node, before, draw } of pairs) interpolate(draw, before, node, alpha)
  }

  function reset() {
    runner = start()
    hits.length = 0
    rig.position.setScalar(0)
    rig.quaternion.identity()
    animator.reset()
    snapshot()
    render(0)
  }

  return {
    tick, render, reset, dispose: animator.dispose, view, hits,
    get runner() { return runner },
    get cursor() { return animator.cursor },
  }
}
