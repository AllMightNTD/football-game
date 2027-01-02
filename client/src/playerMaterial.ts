import {
  CanvasTexture, DoubleSide, FrontSide, LinearMipmapNearestFilter, MeshStandardMaterial, SRGBColorSpace, SkinnedMesh,
  type BufferGeometry, type Object3D, type Texture,
} from 'three'
import type { Team } from '../../shared/physics.ts'

const awayMaterialCache = new WeakMap<object, Map<string, MeshStandardMaterial>>()

function configureTexture(tex: Texture | null | undefined) {
  if (!tex) return
  tex.minFilter = LinearMipmapNearestFilter
  tex.anisotropy = 1
}

/**
 * Pixel-accurate Away Volta Kit Albedo derived directly from the Blender-baked Volta_Kit_Albedo!
 * Preserves 100% of the real graffiti strokes, lightning shards, embroidered VOLTA chest/thigh crests,
 * back/sleeve numbers, and aligns 1:1 with the baked cloth normalMap and roughnessMap.
 *
 * - Away Outfield: Crisp Ice-White & Electric Royal-Blue / Cyan Volta Live Away kit (with royal-navy compression sleeve).
 * - Away GK:       Vibrant Solar Amber-Gold & Carbon-Black Volta Away GK kit.
 */
function awayVoltaKitTexture(baseMap: Texture, isKeeper: boolean, softwareGpu = false): CanvasTexture {
  const srcImg = baseMap.image as { width?: number; height?: number } | undefined
  const nativeSize = Math.min(1024, Math.max(512, srcImg?.width ?? 512))
  const size = softwareGpu ? Math.min(512, nativeSize) : nativeSize
  const canvas = document.createElement('canvas')
  canvas.width = size
  canvas.height = size
  const ctx = canvas.getContext('2d')!

  if (baseMap.image) ctx.drawImage(baseMap.image as CanvasImageSource, 0, 0, size, size)
  const img = ctx.getImageData(0, 0, size, size)
  const data = img.data

  // glTF image orientation (flipY=false): y=0..56% = Jersey+Collar, y=56%..100% = Shorts, Socks, Left Sleeve, ArmSleeve.R, Wristband.L
  const jerseyCutoffY = Math.floor(size * 0.56)
  const sleeveSplitX = Math.floor(size * 0.75)
  const lSleeveBottomY = Math.floor(size * 0.72)
  const armSleeveBottomY = Math.floor(size * 0.87)

  for (let y = 0; y < size; y++) {
    const inJerseyTop = y < jerseyCutoffY
    for (let x = 0; x < size; x++) {
      const idx = (y * size + x) * 4
      const r = data[idx]!
      const g = data[idx + 1]!
      const b = data[idx + 2]!
      const maxC = Math.max(r, g, b)
      const minC = Math.min(r, g, b)
      const sat = maxC - minC
      const lum = (r * 0.299 + g * 0.587 + b * 0.114) / 255

      const inLeftShortSleeve = !inJerseyTop && x >= sleeveSplitX && y < lSleeveBottomY
      const inArmSleeve = !inJerseyTop && x >= sleeveSplitX && y >= lSleeveBottomY && y < armSleeveBottomY
      const inWristband = !inJerseyTop && x >= sleeveSplitX && y >= armSleeveBottomY

      if (inWristband) {
        // Clean light-grey/white athletic wrist wrap for Away
        data[idx] = isKeeper ? 220 : 210
        data[idx + 1] = isKeeper ? 165 : 220
        data[idx + 2] = isKeeper ? 40 : 235
        continue
      }
      if (inArmSleeve) {
        // Sleek deep navy (outfield) or matte black (GK) compression sleeve
        data[idx] = isKeeper ? 24 : 22
        data[idx + 1] = isKeeper ? 24 : 36
        data[idx + 2] = isKeeper ? 28 : 68
        continue
      }

      if (isKeeper) {
        // Away GK: Emerald/Lime accents -> Vibrant Solar Amber-Gold (#f59e0b / #fde047), carbon base stays dark!
        if (sat > 24) {
          const strength = Math.min(1, sat / 140)
          const nr = Math.min(255, Math.round(lum * 285 + strength * 60))
          const ng = Math.min(255, Math.round(lum * 195 + strength * 25))
          const nb = Math.min(255, Math.round(lum * 45))
          data[idx] = nr
          data[idx + 1] = ng
          data[idx + 2] = nb
        }
      } else if (inJerseyTop || inLeftShortSleeve) {
        // Away Outfield Jersey: Invert carbon-black base -> crisp Ice-White (#ecf2fa) with smooth neutral ramp
        // across anti-aliased edges (0.34..0.70) so inverted royal-navy back/sleeve numbers have zero grey halos!
        if (sat < 28 && lum < 0.34) {
          const lift = Math.round(226 + lum * 75)
          data[idx] = Math.min(248, lift)
          data[idx + 1] = Math.min(251, lift + 4)
          data[idx + 2] = Math.min(255, lift + 10)
        } else if (sat < 28 && lum >= 0.70) {
          data[idx] = 16
          data[idx + 1] = 44
          data[idx + 2] = 112
        } else if (sat < 28) {
          // Smooth anti-aliased ramp from ice-white (lum=0.34) to royal-navy (lum=0.70)
          const t = (lum - 0.34) / 0.36
          data[idx] = Math.round(236 * (1 - t) + 16 * t)
          data[idx + 1] = Math.round(244 * (1 - t) + 44 * t)
          data[idx + 2] = Math.round(254 * (1 - t) + 112 * t)
        } else {
          // Cyan/Violet/Magenta lightning shards & VOLTA graffiti -> Electric Royal-Blue & Deep Cobalt-Cyan!
          const isMagenta = r > b * 0.92 && r > g * 1.25
          const isCyan = g > r * 1.25 && b > r * 1.25
          if (isMagenta) {
            data[idx] = Math.round(14 + lum * 35)
            data[idx + 1] = Math.round(82 + lum * 95)
            data[idx + 2] = Math.min(255, Math.round(188 + lum * 70))
          } else if (isCyan) {
            data[idx] = Math.round(12 + lum * 28)
            data[idx + 1] = Math.round(135 + lum * 85)
            data[idx + 2] = Math.min(255, Math.round(212 + lum * 45))
          } else {
            // Violet shards -> Deep Royal Navy-Blue
            data[idx] = Math.round(20 + lum * 42)
            data[idx + 1] = Math.round(52 + lum * 68)
            data[idx + 2] = Math.min(255, Math.round(142 + lum * 95))
          }
        }
      } else {
        // Away Shorts & Crew Socks: Crisp Deep Royal-Navy base with crisp Ice-White & Electric-Cyan chevron trims!
        if (sat < 26 && lum < 0.34) {
          data[idx] = Math.round(18 + lum * 38)
          data[idx + 1] = Math.round(34 + lum * 58)
          data[idx + 2] = Math.round(74 + lum * 95)
        } else if (sat >= 26) {
          const isCyan = g > r * 1.25
          if (isCyan) {
            data[idx] = 236
            data[idx + 1] = 244
            data[idx + 2] = 255
          } else {
            data[idx] = 42
            data[idx + 1] = 175
            data[idx + 2] = 245
          }
        }
      }
    }
  }

  ctx.putImageData(img, 0, 0)
  const tex = new CanvasTexture(canvas)
  tex.colorSpace = SRGBColorSpace
  tex.minFilter = LinearMipmapNearestFilter
  tex.anisotropy = 1
  tex.flipY = false
  return tex
}

/**
 * Configure all 4 PBR character materials (Skin_Face, Hair_Cards, Volta_Kit, Futsal_Shoes) for real-time WebGL2:
 * - Preserves baked Albedo (map), OpenGL Tangent-Space normalMap, and roughnessMap.
 * - Enforces Hair_Cards alphaTest=0.42, DoubleSide, depthWrite=true, transparent=false (zero sorting flicker).
 * - Enforces FrontSide + anisotropy=1 on all closed opaque meshes for fast 60fps & SwiftShader performance.
 * - For Away team (team === 1), clones ONLY Volta_Kit (cached per pitchView) and swaps ONLY .map to Away Albedo.
 */
export function applyKitMaterial(
  body: Object3D,
  _shirtName: string,
  team: Team,
  isKeeper: boolean,
  cache?: Map<BufferGeometry, BufferGeometry>,
  softwareGpu = false,
) {
  let jerseyNumber = isKeeper ? 1 : 10
  body.traverse(obj => {
    if (typeof obj.userData?.number === 'number') jerseyNumber = obj.userData.number
  })

  const processMat = (mat: MeshStandardMaterial): MeshStandardMaterial => {
    configureTexture(mat.map)
    configureTexture(mat.normalMap)
    configureTexture(mat.roughnessMap)
    configureTexture(mat.aoMap)
    // Hardware GPUs render full tangent-space normalMap + roughnessMap; software CPU rasterizers skip per-fragment
    // tangent-space normal perturbation to prevent shader-compile & fillrate stalls under multi-tab rendering.
    if (softwareGpu && mat.normalMap) {
      mat.normalMap = null
      mat.needsUpdate = true
    }

    if (mat.name === 'Hair_Cards') {
      const targetSide = softwareGpu ? FrontSide : DoubleSide
      if (mat.side !== targetSide || mat.alphaTest !== 0.42 || mat.transparent || !mat.depthWrite) {
        mat.side = targetSide
        mat.alphaTest = 0.42
        mat.transparent = false
        mat.depthWrite = true
        mat.needsUpdate = true
      }
      return mat
    }

    mat.side = FrontSide

    if (team === 1 && mat.name === 'Volta_Kit' && mat.map) {
      const key = `${isKeeper ? 'gk' : 'out'}-${jerseyNumber}`
      const bucket = cache
        ? (awayMaterialCache.get(cache) ?? (() => {
            const m = new Map<string, MeshStandardMaterial>()
            awayMaterialCache.set(cache, m)
            return m
          })())
        : undefined
      let awayMat = bucket?.get(key)
      if (!awayMat) {
        awayMat = mat.clone()
        awayMat.side = FrontSide
        awayMat.map = awayVoltaKitTexture(mat.map, isKeeper, softwareGpu)
        awayMat.color.setHex(0xffffff)
        // Preserve baked cloth normalMap & roughnessMap untouched!
        awayMat.needsUpdate = true
        bucket?.set(key, awayMat)
      }
      return awayMat
    }

    return mat
  }

  body.traverse(obj => {
    if (!(obj instanceof SkinnedMesh)) return
    obj.frustumCulled = false
    if (Array.isArray(obj.material)) {
      obj.material = obj.material.map(m => (m instanceof MeshStandardMaterial ? processMat(m) : m))
    } else if (obj.material instanceof MeshStandardMaterial) {
      obj.material = processMat(obj.material)
    }
  })
}
