import { Quaternion, Vector3, type Object3D } from 'three'
import { BALL, type Point } from '../../../shared/physics.ts'
import type { Cursor } from '../../../shared/dribble/events.ts'
import type { Foot, MotionSet, Surface, Vec3 } from '../../../shared/dribble/motion.ts'

type Goal = { foot: Foot, surface: Surface, point: Vec3 }
const sides = ['L', 'R'] as const
const releaseTicks = 4
const maxCorrection = .08
const position = (bone: Object3D) => bone.getWorldPosition(new Vector3())
const rotation = (bone: Object3D) => bone.getWorldQuaternion(new Quaternion())

function leg(rig: Object3D, foot: Foot) {
  const hip = rig.getObjectByName('UpperLeg' + foot)!
  const knee = rig.getObjectByName('LowerLeg' + foot)!
  const ankle = rig.getObjectByName('Foot' + foot)!
  const thigh = position(hip).distanceTo(position(knee))
  const shin = position(knee).distanceTo(position(ankle))
  const saved = [hip, knee, ankle].map(bone => ({ bone, q: new Quaternion() }))
  return { hip, knee, ankle, thigh, shin, saved, pole: new Vector3(), anchor: new Vector3(), weight: 0, held: false }
}

function orient(bone: Object3D, world: Quaternion) {
  bone.quaternion.copy(rotation(bone.parent!).invert().multiply(world))
}

function aim(bone: Object3D, child: Object3D, target: Vector3) {
  const base = position(bone)
  const from = position(child).sub(base).normalize()
  const to = target.clone().sub(base).normalize()
  orient(bone, new Quaternion().setFromUnitVectors(from, to).multiply(rotation(bone)))
}

// Solve in metres, retaining the animated world orientation of the shoe.
function place(chain: ReturnType<typeof leg>, offset: Vector3, support: boolean) {
  const { hip, knee, ankle, thigh, shin, pole } = chain
  const base = position(hip)
  const current = position(ankle).sub(base)
  const axis = current.clone().add(offset)
  const distance = axis.length()
  const reach = Math.max(Math.abs(thigh - shin) + .001, Math.min(thigh + shin - .001, distance))
  if (!support && reach !== distance) return false
  if (distance === 0) return false
  axis.normalize()

  const bend = position(knee).sub(base).projectOnPlane(current.normalize())
  if (bend.lengthSq() < 1e-6) {
    bend.copy(pole)
    if (!bend.lengthSq()) bend.set(0, 0, 1).applyQuaternion(rotation(hip.parent!))
  }
  bend.projectOnPlane(axis).normalize()
  pole.copy(bend)
  const along = (thigh * thigh - shin * shin + reach * reach) / (2 * reach)
  const height = Math.sqrt(Math.max(0, thigh * thigh - along * along))
  const joint = base.clone().addScaledVector(axis, along).addScaledVector(bend, height)
  const end = base.addScaledVector(axis, reach)
  const shoeRotation = rotation(ankle)
  aim(hip, knee, joint)
  aim(knee, ankle, end)
  orient(ankle, shoeRotation)
  ankle.updateWorldMatrix(true, true)
  return distance === reach
}

export function makeFeet(rig: Object3D, set: MotionSet) {
  const legs = { L: leg(rig, 'L'), R: leg(rig, 'R') }
  let solved = false

  function point(foot: Foot, surface: Surface) {
    return legs[foot].ankle.localToWorld(new Vector3(...set.offsets[foot][surface]))
  }

  function isPlanted(foot: Foot) {
    return legs[foot].weight === 1
  }

  function restore() {
    if (!solved) return
    for (const foot of sides) {
      for (const { bone, q } of legs[foot].saved) bone.quaternion.copy(q)
    }
    solved = false
  }

  function reset() {
    restore()
    for (const foot of sides) {
      legs[foot].weight = 0
      legs[foot].held = false
      legs[foot].pole.setScalar(0)
    }
  }

  function solve(cursor: Cursor, goal?: Goal) {
    restore()
    rig.updateWorldMatrix(true, true)
    solved = true
    const clip = set.clips[cursor.action]
    const phase = clip.loop ? cursor.cycles % 1 : cursor.cycles
    let reachable = true
    for (const foot of sides) {
      const chain = legs[foot]
      for (const { bone, q } of chain.saved) q.copy(bone.quaternion)
      const sole = point(foot, 'sole')
      let planted = clip.footLocks.some(l => l.foot === foot && l.startPhase <= phase && phase < l.endPhase)
      if (cursor.action === 'Idle') {
        // The hips rise on stopping. Ease off an unreachable trailing plant, then lock on landing.
        if (chain.weight === 1) {
          const target = position(chain.ankle).sub(sole).add(chain.anchor)
          planted &&= target.distanceTo(position(chain.hip)) <= chain.thigh + chain.shin - .001
        } else planted &&= chain.weight === 0 && sole.y <= .005
      }
      chain.held = planted && chain.weight === 1
      if (planted) {
        if (chain.weight < 1) chain.anchor.copy(sole).setY(0)
        chain.weight = 1
      } else chain.weight = Math.max(0, chain.weight - 1 / releaseTicks)
      const target = sole.clone().lerp(chain.anchor, chain.weight)
      target.y = Math.max(0, target.y)
      if (!target.equals(sole) && !place(chain, target.sub(sole), true)) reachable = false
    }
    if (!goal || !reachable) return reachable
    const { foot, surface } = goal
    const chain = legs[foot]
    const delta = new Vector3(...goal.point).sub(point(foot, surface))
    if (isPlanted(foot) || !(delta.length() <= maxCorrection) || point(foot, 'sole').y + delta.y < -.005) return false
    return place(chain, delta, false)
  }

  function read(foot: Foot, surface: Surface): Vec3 {
    return point(foot, surface).toArray()
  }

  // Keep both swinging boots clear of the projected end-of-tick ball. The inner
  // toe-box corner of the striker mesh can pass closer than either tagged point.
  function swing(centre: Vector3, active?: Foot, adjustment?: Point) {
    for (const foot of sides) {
      const chain = legs[foot]
      if (isPlanted(foot)) continue
      const delta = foot === active && adjustment ? new Vector3(adjustment.x, 0, adjustment.z) : new Vector3()
      const inside = point(foot, 'inside')
      const corner = chain.ankle.localToWorld(new Vector3(foot === 'L' ? .047 : -.047, .183, .045))
      inside.add(delta).sub(centre)
      corner.add(delta).sub(centre)
      const offset = inside.lengthSq() < corner.lengthSq() ? inside : corner
      const radius = BALL + .003
      if (offset.lengthSq() < radius * radius) {
        const target = Math.sqrt(radius * radius - offset.y ** 2)
        const correction = target - offset.setY(0).length()
        delta.add(offset.setLength(correction))
      }
      if (delta.lengthSq() > 0 && delta.length() <= maxCorrection) place(chain, delta, false)
    }
  }

  // Interpolation already includes release. Re-pin only continuous plants on the scratch pose.
  function sample(copy: Object3D, foot: Foot, surface: Surface) {
    for (const side of sides) {
      const chain = legs[side]
      if (!chain.held) continue
      const ankle = copy.getObjectByName('Foot' + side)!
      const sole = ankle.localToWorld(new Vector3(...set.offsets[side].sole))
      const scratch = { ...chain, hip: ankle.parent!.parent!, knee: ankle.parent!, ankle, pole: chain.pole.clone() }
      place(scratch, chain.anchor.clone().sub(sole), true)
    }
    const ankle = copy.getObjectByName('Foot' + foot)!
    return ankle.localToWorld(new Vector3(...set.offsets[foot][surface]))
  }

  return { restore, solve, read, reset, sample, swing, isPlanted }
}
