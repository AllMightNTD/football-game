import {
  CanvasTexture, FrontSide, LinearMipmapNearestFilter, MeshStandardMaterial, SRGBColorSpace, SkinnedMesh,
  type BufferGeometry, type Object3D, type Texture,
} from 'three'
import type { Team } from '../../shared/physics.ts'

const awayMaterialCache = new WeakMap<object, Map<string, MeshStandardMaterial>>()

/**
 * Paint ONLY the top-left 512x512 Jersey quadrant on top of the player's unified 1024x1024 PBR atlas,
 * preserving 100% of the sculpted face/skin, frosted curly hair, shorts, compression sleeve, socks & futsal shoes
 * while keeping EVERY player at 1 single SkinnedMesh draw call!
 */
function awayAtlasTexture(baseMap: Texture, number: number, isKeeper: boolean): CanvasTexture {

  const full = 512
  const size = 256
  const canvas = document.createElement('canvas')
  canvas.width = full
  canvas.height = full
  const ctx = canvas.getContext('2d')!

  // Copy the entire Blender-packed 512x512 character atlas first (face, skin, hair, shorts, socks, boots, laces!)
  if (baseMap.image) ctx.drawImage(baseMap.image as CanvasImageSource, 0, 0, full, full)

  // Overpaint ONLY the top-left 512x512 Jersey quadrant (Blender v in [0.5..1.0] -> canvas y in [0..512])
  ctx.save()
  ctx.beginPath()
  ctx.rect(0, 0, size, size)
  ctx.clip()

  const poly = (pts: [number, number][], fill: string, alpha = 1) => {
    ctx.save()
    ctx.globalAlpha = alpha
    ctx.fillStyle = fill
    ctx.beginPath()
    pts.forEach(([u, v], i) => {
      const x = u * size, y = (1 - v) * size
      if (i === 0) ctx.moveTo(x, y)
      else ctx.lineTo(x, y)
    })
    ctx.closePath()
    ctx.fill()
    ctx.restore()
  }

  const base = isKeeper ? '#e69500' : '#edf3fa'
  const dark = isKeeper ? '#131620' : '#0f2347'
  const primary = isKeeper ? '#1c2436' : '#1d6fe8'
  const accent = isKeeper ? '#28d5e5' : '#00b4d8'
  const flash = isKeeper ? '#fff3b0' : '#c8ff2e'

  ctx.fillStyle = base
  ctx.fillRect(0, 0, size, size)

  // Front angular Volta street shards
  poly([[0.02, 0.52], [0.22, 0.76], [0.35, 0.60], [0.14, 0.30]], primary, 0.90)
  poly([[0.22, 0.42], [0.46, 0.74], [0.49, 0.42], [0.28, 0.14]], dark, 0.88)
  poly([[0.06, 0.08], [0.24, 0.30], [0.17, 0.02]], primary, 0.85)
  poly([[0.27, 0.76], [0.37, 0.76], [0.20, 0.50], [0.16, 0.55]], accent, 0.92)
  poly([[0.26, 0.16], [0.43, 0.40], [0.41, 0.26], [0.29, 0.06]], accent, 0.92)
  poly([[0.27, 0.44], [0.39, 0.52], [0.37, 0.48], [0.26, 0.40]], flash, 0.95)
  poly([[0.03, 0.62], [0.14, 0.72], [0.15, 0.67], [0.05, 0.57]], flash, 0.92)

  // VOLTA chest crest on left pectoral
  poly([[0.315, 0.605], [0.343, 0.589], [0.339, 0.543], [0.315, 0.523], [0.291, 0.543], [0.287, 0.589]], accent)
  poly([[0.315, 0.595], [0.335, 0.583], [0.332, 0.549], [0.315, 0.533], [0.298, 0.549], [0.295, 0.583]], dark)

  // Stylized VOLTA chest graphic
  ctx.save()
  ctx.translate(size * 0.25, size * (1 - 0.39))
  ctx.rotate(-0.18)
  ctx.font = '900 18px "Be Vietnam Pro", sans-serif'
  ctx.textAlign = 'center'
  ctx.textBaseline = 'middle'
  ctx.fillStyle = dark
  ctx.fillText('VOLTA', 1, 1)
  ctx.fillStyle = isKeeper ? '#fff8d6' : '#ffffff'
  ctx.fillText('VOLTA', 0, 0)
  ctx.restore()

  // Back geometric accents + bold back number
  poly([[0.52, 0.58], [0.72, 0.76], [0.64, 0.42], [0.51, 0.34]], primary, 0.85)
  poly([[0.82, 0.76], [0.98, 0.58], [0.96, 0.28], [0.78, 0.50]], dark, 0.82)
  poly([[0.53, 0.12], [0.76, 0.22], [0.62, 0.02]], accent, 0.85)
  poly([[0.80, 0.05], [0.97, 0.26], [0.93, 0.03]], primary, 0.85)

  ctx.save()
  ctx.font = '900 58px "Be Vietnam Pro", sans-serif'
  ctx.textAlign = 'center'
  ctx.textBaseline = 'middle'
  ctx.lineWidth = 4
  ctx.strokeStyle = dark
  ctx.strokeText(String(number), size * 0.75, size * (1 - 0.45))
  ctx.fillStyle = isKeeper ? '#fff8e6' : '#1d6fe8'
  ctx.fillText(String(number), size * 0.75, size * (1 - 0.45))
  ctx.restore()

  // V-neck collar trim & sleeves strip
  poly([[0.19, 0.74], [0.25, 0.665], [0.31, 0.74], [0.31, 0.78], [0.19, 0.78]], dark)
  for (const ox of [0.0, 0.5]) {
    poly([[ox, 0.78], [ox + 0.5, 0.78], [ox + 0.5, 1.0], [ox, 1.0]], base)
    poly([[ox + 0.02, 0.81], [ox + 0.22, 0.99], [ox + 0.32, 0.99], [ox + 0.12, 0.81]], primary, 0.90)
    poly([[ox + 0.16, 0.81], [ox + 0.34, 0.99], [ox + 0.40, 0.99], [ox + 0.22, 0.81]], accent, 0.90)
    poly([[ox, 0.78], [ox + 0.5, 0.78], [ox + 0.5, 0.815], [ox, 0.815]], dark)
  }
  ctx.font = '900 22px "Be Vietnam Pro", sans-serif'
  ctx.textAlign = 'center'
  ctx.textBaseline = 'middle'
  ctx.fillStyle = dark
  ctx.fillText(String(number), size * 0.25, size * (1 - 0.90))
  ctx.restore()

  const tex = new CanvasTexture(canvas)
  tex.colorSpace = SRGBColorSpace
  tex.minFilter = LinearMipmapNearestFilter
  tex.anisotropy = 1
  tex.flipY = false
  return tex
}

/**
 * Keep every player at 1 single FrontSide SkinnedMesh draw call using the unified 512x512 Blender PBR atlas.
 * Home wears the exact hero Volta Live black/cyan/purple/magenta kit; Away shares a cached material swapping only the jersey quadrant.
 */
export function applyKitMaterial(
  body: Object3D,
  _shirtName: string,
  team: Team,
  isKeeper: boolean,
  cache?: Map<BufferGeometry, BufferGeometry>,
) {
  let jerseyNumber = isKeeper ? 1 : 10
  body.traverse(obj => {
    if (typeof obj.userData?.number === 'number') jerseyNumber = obj.userData.number
  })

  body.traverse(obj => {
    if (!(obj instanceof SkinnedMesh)) return
    obj.frustumCulled = false
    const mat = obj.material
    if (!(mat instanceof MeshStandardMaterial) || !mat.map) return
    mat.side = FrontSide
    mat.map.minFilter = LinearMipmapNearestFilter
    if (team === 1) {
      const key = `${isKeeper ? 'gk' : 'out'}-${jerseyNumber}`
      const bucket = cache
        ? (awayMaterialCache.get(cache) ?? (() => { const m = new Map<string, MeshStandardMaterial>(); awayMaterialCache.set(cache, m); return m })())
        : undefined
      let awayMat = bucket?.get(key)
      if (!awayMat) {
        awayMat = mat.clone()
        awayMat.side = FrontSide
        awayMat.map = awayAtlasTexture(mat.map, jerseyNumber, isKeeper)
        awayMat.color.setHex(0xffffff)
        awayMat.needsUpdate = true
        bucket?.set(key, awayMat)
      }
      obj.material = awayMat
    }
  })
}
