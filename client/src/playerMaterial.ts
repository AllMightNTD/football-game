import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js'
import {
  Color, Float32BufferAttribute, MeshStandardMaterial, SkinnedMesh,
  type BufferGeometry, type Object3D,
} from 'three'
import type { Team } from '../../shared/physics.ts'

const HOME_SHIRT = new Color(0xd62828)
const AWAY_SHIRT = new Color(0x1d6fe8)
const HOME_GK = new Color(0x16a34a)
const AWAY_GK = new Color(0xd97706)
const HOME_SHORTS = new Color(0x161b26)
const AWAY_SHORTS = new Color(0xe8eef6)

/** Apply clean PBR MeshStandardMaterial kits without cel-shading or ink outlines. */
export function applyKitMaterial(
  body: Object3D,
  shirtName: string,
  team: Team,
  isKeeper: boolean,
  cache?: Map<BufferGeometry, BufferGeometry>,
) {
  const parts: SkinnedMesh[] = []
  body.traverse(obj => { if (obj instanceof SkinnedMesh) parts.push(obj) })
  const shirtColor = isKeeper ? (team === 0 ? HOME_GK : AWAY_GK) : (team === 0 ? HOME_SHIRT : AWAY_SHIRT)
  const shortsColor = team === 0 ? HOME_SHORTS : AWAY_SHORTS

  const resolveColor = (mat: MeshStandardMaterial) => {
    if (mat.name === shirtName) return shirtColor
    if (!isKeeper && (mat.name === 'ink' || mat.name === 'shorts' || mat.name === 'navy')) return shortsColor
    return mat.color
  }

  const first = parts[0]
  if (first && parts.length > 1 && parts.every(m =>
    m.material instanceof MeshStandardMaterial && m.parent === first.parent &&
    m.matrix.equals(first.matrix) && m.bindMatrix.equals(first.bindMatrix) &&
    m.skeleton.bones.length === first.skeleton.bones.length &&
    m.skeleton.bones.every((bone, i) => bone === first.skeleton.bones[i]))) {
    const key = first.geometry
    const cacheKey = `${team}-${isKeeper ? 'gk' : 'out'}-${shirtName}`
    let joined = cache?.get(key)
    // Cache key per geometry+team+role by storing on userData map so team colors never collide.
    const variantMap = (key.userData.__voltaKits ??= new Map<string, BufferGeometry>()) as Map<string, BufferGeometry>
    joined = variantMap.get(cacheKey)
    if (!joined) {
      joined = mergeGeometries(parts.map(m => m.geometry)) ?? undefined
      if (joined) {
        const count = joined.getAttribute('position').count
        const colors = new Float32Array(count * 3)
        let offset = 0
        for (const part of parts) {
          const mat = part.material as MeshStandardMaterial
          const { r, g, b } = resolveColor(mat)
          const n = part.geometry.getAttribute('position').count
          for (let i = 0; i < n; i++) {
            colors[offset * 3] = r
            colors[offset * 3 + 1] = g
            colors[offset * 3 + 2] = b
            offset++
          }
        }
        joined.setAttribute('color', new Float32BufferAttribute(colors, 3))
        variantMap.set(cacheKey, joined)
      }
    }
    if (joined) {
      first.geometry = joined
      for (const m of parts.splice(1)) m.removeFromParent()
      first.material = new MeshStandardMaterial({
        vertexColors: true,
        roughness: 0.74,
        metalness: 0.04,
      })
      first.frustumCulled = false
      return
    }
  }

  for (const mesh of parts) {
    const original = mesh.material
    if (!(original instanceof MeshStandardMaterial)) continue
    mesh.material = new MeshStandardMaterial({
      color: resolveColor(original).clone(),
      roughness: 0.74,
      metalness: 0.04,
    })
    mesh.frustumCulled = false
  }
}
