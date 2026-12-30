import {
  Bone, Color, CylinderGeometry, Euler, Group, InstancedMesh, MathUtils, Matrix4, MeshBasicMaterial,
  Quaternion, SkinnedMesh, SphereGeometry, Vector3, type Object3D,
} from 'three'
import type { CharacterModel } from '../../shared/character.ts'
import { jointParents } from '../../shared/rig.ts'

type Angles = Record<string, [number, number, number]>

// Diagnostic poses in the player's rest space. These do not modify the GLB bind pose.
const poses: Record<CharacterModel['role'], Angles> = {
  goalkeeper: {
    'UpperArm.L': [-20, 0, 48], 'UpperArm.R': [-20, 0, -48],
    'LowerArm.L': [-39, 0, 49], 'LowerArm.R': [-39, 0, -49],
    'Hand.L': [10, 0, 12], 'Hand.R': [10, 0, -12], Head: [-10, 12, 0],
  },
  defender: {
    'UpperLeg.L': [-46, 0, 14], 'LowerLeg.L': [68, 0, 0], 'Foot.L': [-15, 0, 0],
    'UpperArm.L': [21, 0, 23], 'LowerArm.L': [-41, 0, 0],
    'UpperArm.R': [-22, 0, -19], 'LowerArm.R': [-55, 0, 0],
    Chest: [3, 12, 0], Head: [0, -22, 0], 'Scarf.Tail': [12, 0, -28],
  },
  striker: {
    'UpperLeg.R': [-76, 0, -7], 'LowerLeg.R': [37, 0, 0],
    'Foot.R': [8, 0, 0], 'Toe.R': [-10, 0, 0],
    'UpperArm.R': [28, 0, -35], 'LowerArm.R': [-27, 0, 0],
    'UpperArm.L': [-28, 0, 17], 'LowerArm.L': [-38, 0, 0],
    Chest: [0, -13, 0], Head: [12, 13, 0],
  },
}

function bindPose(bones: Map<string,Bone>, rotationsByName: Angles) {
  const rotations = Object.entries(rotationsByName).flatMap(([name, degrees]) => {
    const bone = bones.get(name)
    if (!bone) return []
    const rest = bone.quaternion.clone()
    const axes = bone.getWorldQuaternion(new Quaternion())
    const inverse = axes.clone().invert()
    return [(amount: number) => {
      const [x, y, z] = degrees
      const factor = MathUtils.degToRad(amount)
      const delta = new Quaternion().setFromEuler(new Euler(x * factor, y * factor, z * factor))
      bone.quaternion.copy(rest).multiply(inverse).multiply(delta).multiply(axes)
    }]
  })
  return (amount: number) => { for (const rotate of rotations) rotate(amount) }
}

// A foot-first slide has a planted heel and tucked trailing knee.
export function slidePose(body: Object3D) {
  const bones = new Map<string,Bone>()
  body.updateMatrixWorld(true)
  body.traverse(obj => { if (obj instanceof Bone) bones.set(obj.userData.name ?? obj.name,obj) })
  return bindPose(bones,{
    'UpperLeg.R':[-88,0,-9], 'LowerLeg.R':[8,0,0], 'Foot.R':[53,0,0],
    'UpperLeg.L':[-136,0,23], 'LowerLeg.L':[111,0,0], 'Foot.L':[10,0,0],
    'UpperArm.R':[36,0,-50], 'LowerArm.R':[-22,0,0],
    'UpperArm.L':[-38,0,33], 'LowerArm.L':[-44,0,0],
    Chest:[-32,14,9], Head:[27,-13,0],
  })
}

export function prepareRig(body: Group, model: CharacterModel) {
  const bones = new Map<string, Bone>()
  const meshes: SkinnedMesh[] = []
  body.traverse(object => {
    // Three.js removes dots from object.name, but keeps the glTF spelling in userData.
    if (object instanceof Bone) bones.set(object.userData.name ?? object.name, object)
    if (object instanceof SkinnedMesh) meshes.push(object)
  })
  const parents = jointParents(model.accessories.scarf)
  if (!bones.size && !model.bones) return undefined // Older static fallback assets.
  if (!meshes.length || bones.size !== parents.size || [...parents.keys()].some(k => !bones.has(k))) {
    throw new Error('Khung xương không đầy đủ trên mẫu ' + model.team.displayName)
  }

  body.updateMatrixWorld(true)
  const rotatePose = bindPose(bones,poses[model.role])

  // Two instanced draws per player, with the foot contact point marked in gold.
  const overlay = new Group()
  const tips: Record<string, number> = bones.get('Root')?.parent?.userData.tips ?? {}
  const capacity = bones.size + Object.keys(tips).length
  const material = new MeshBasicMaterial({ depthTest: false, depthWrite: false, transparent: true })
  const links = new InstancedMesh(new CylinderGeometry(.007, .007, 1, 8), material, capacity)
  const dots = new InstancedMesh(new SphereGeometry(1, 10, 8), material, capacity)
  links.renderOrder = 10
  dots.renderOrder = 11
  links.frustumCulled = dots.frustumCulled = false
  overlay.add(links, dots)
  overlay.visible = false
  body.add(overlay)

  function updateOverlay() {
    body.updateMatrixWorld(true)
    const fromWorld = body.matrixWorld.clone().invert()
    const position = (node: Bone) => new Vector3().setFromMatrixPosition(node.matrixWorld).applyMatrix4(fromWorld)
    const up = new Vector3(0, 1, 0)
    const matrix = new Matrix4()
    links.count = dots.count = 0
    function segment(point: Vector3, start?: Vector3, isAnchor = false) {
      const radius = isAnchor ? .036 : .020
      dots.setColorAt(dots.count, new Color(isAnchor ? 0xffb000 : 0xfaffec))
      dots.setMatrixAt(dots.count++, matrix.makeScale(radius, radius, radius).setPosition(point))
      if (!start) return
      const direction = point.clone().sub(start)
      const scale = new Vector3(1, direction.length(), 1)
      const turn = new Quaternion().setFromUnitVectors(up, direction.normalize())
      links.setColorAt(links.count, new Color(isAnchor ? 0xffb000 : 0x13eeca))
      links.setMatrixAt(links.count++, matrix.compose(start.lerp(point, .5), turn, scale))
    }
    for (const [name, parent] of parents) {
      if (!parent) continue
      const bone = bones.get(name)!
      const origin = position(bone)
      segment(origin, parent === 'Root' ? undefined : position(bones.get(parent)!), name === 'Ball.Anchor')
      const length = tips[name]
      if (length) segment(new Vector3(0, length, 0).applyMatrix4(bone.matrixWorld).applyMatrix4(fromWorld), origin)
    }
    links.instanceMatrix.needsUpdate = dots.instanceMatrix.needsUpdate = true
  }

  return (amount: number | undefined, visible: boolean) => {
    // Leave the animated transforms intact while refreshing the skeleton overlay.
    if (amount !== undefined) rotatePose(amount)
    overlay.visible = visible
    if (visible) updateOverlay()
  }
}
