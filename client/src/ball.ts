import { BALL, omegaY, speed, type Football } from '../../shared/physics.ts'
import {
  AmbientLight, CanvasTexture, DirectionalLight, Mesh, MeshStandardMaterial,
  OrthographicCamera, SRGBColorSpace, Scene, SphereGeometry, Vector3, WebGLRenderer,
} from 'three'

const axis = new Vector3()
export function rotateBall(mesh: Mesh, b: Football, dt: number) {
  // In free flight, sidespin replaces the much faster ground rolling animation.
  if (b.spin) mesh.rotateOnWorldAxis(axis.set(0, 1, 0), omegaY(b) * dt)
  if ((!b.spin || !(b.y || b.vy)) && speed(b)) {
    mesh.rotateOnWorldAxis(axis.set(b.vz, 0, -b.vx).normalize(), speed(b) * dt / BALL)
  }
}

// 12 normalized icosahedron vertices for distortion-free 3D spherical FIFA panel mapping
const PHI = (1 + Math.sqrt(5)) / 2
const ICOSA_VERTS: readonly [number, number, number][] = [
  [-1, PHI, 0], [1, PHI, 0], [-1, -PHI, 0], [1, -PHI, 0],
  [0, -1, PHI], [0, 1, PHI], [0, -1, -PHI], [0, 1, -PHI],
  [PHI, 0, -1], [PHI, 0, 1], [-PHI, 0, -1], [-PHI, 0, 1],
].map(([x, y, z]) => {
  const len = Math.hypot(x!, y!, z!)
  return [x! / len, y! / len, z! / len] as const
})

let cachedBallTexture: CanvasTexture | undefined

function proBallTexture(): CanvasTexture {
  if (cachedBallTexture) return cachedBallTexture
  const w = 512, h = 256
  const canvas = document.createElement('canvas')
  canvas.width = w
  canvas.height = h
  const ctx = canvas.getContext('2d')!
  const img = ctx.createImageData(w, h)
  const data = img.data

  for (let py = 0; py < h; py++) {
    const theta = ((py + .5) / h) * Math.PI
    const sinT = Math.sin(theta)
    const y = Math.cos(theta)
    for (let px = 0; px < w; px++) {
      const phi = ((px + .5) / w) * Math.PI * 2
      const x = sinT * Math.cos(phi)
      const z = sinT * Math.sin(phi)

      // Nearest and second-nearest icosahedron face centers in 3D
      let d1 = -2, d2 = -2, best = 0
      for (let i = 0; i < 12; i++) {
        const v = ICOSA_VERTS[i]!
        const dot = x * v[0] + y * v[1] + z * v[2]
        if (dot > d1) {
          d2 = d1
          d1 = dot
          best = i
        } else if (dot > d2) {
          d2 = dot
        }
      }

      // Clean satin pearl-white pro match ball leather base
      let r = 245, g = 247, b = 250
      const seam = d1 - d2

      // Geometric modern FC Online / FIFA thermal-bonded dark panels with crisp lime & crimson trims
      if (d1 > .912) {
        // Core dark obsidian panel with subtle metallic sheen
        r = 18; g = 26; b = 42
        if (d1 > .962) {
          r = 30; g = 42; b = 64
        }
      } else if (d1 > .892) {
        // Accent trim ring alternating crisp EA FC Volta lime & crimson pro bands
        if (best % 3 === 0) {
          r = 196; g = 242; b = 46
        } else if (best % 3 === 1) {
          r = 216; g = 38; b = 52
        } else {
          r = 34; g = 52; b = 82
        }
      } else if (d1 > .880) {
        // Crisp dark outline framing the speed panel
        r = 36; g = 46; b = 62
      } else if (seam < .052 && seam > .028) {
        // Subtle light-silver aero contour line on white panels
        r = 220; g = 227; b = 236
      }

      // Recessed thermal-bonded panel seam
      if (seam < .016) {
        const k = seam / .016
        r = Math.round(78 + (r - 78) * k)
        g = Math.round(90 + (g - 90) * k)
        b = Math.round(108 + (b - 108) * k)
      }

      const idx = (py * w + px) * 4
      data[idx] = r
      data[idx + 1] = g
      data[idx + 2] = b
      data[idx + 3] = 255
    }
  }

  ctx.putImageData(img, 0, 0)
  const map = new CanvasTexture(canvas)
  map.colorSpace = SRGBColorSpace
  map.anisotropy = 4
  cachedBallTexture = map
  return map
}

/** Smooth satin FC Online 4 pro match football (radius = 1, scaled by BALL on the pitch). */
export function football() {
  const geometry = new SphereGeometry(1, 32, 24)
  const material = new MeshStandardMaterial({
    map: proBallTexture(),
    roughness: .30,
    metalness: .06,
  })
  return new Mesh(geometry, material)
}

export function renderAvatar(canvas: HTMLCanvasElement) {
  const gl = canvas.getContext('webgl2', { alpha: true, antialias: true })
  if (!gl) return
  const renderer = new WebGLRenderer({ canvas, context: gl, alpha: true, antialias: true })
  renderer.setSize(120, 120, false)
  const scene = new Scene()
  const camera = new OrthographicCamera(-1.08, 1.08, 1.08, -1.08, 0.1, 10)
  camera.position.z = 4
  const light = new DirectionalLight(0xfff8de, 3)
  light.position.set(-3, 4, 3)
  const ball = football()
  scene.add(ball, light, new AmbientLight(0xe7f1ff, 1.35))
  ball.rotation.set(0.3, -0.22, 0.2)
  const render = () => renderer.render(scene, camera)
  render()
  canvas.classList.add('rendered')
  let animation = 0
  canvas.closest('button')?.addEventListener('pointerenter', () => {
    if (matchMedia('(prefers-reduced-motion: reduce)').matches) return
    cancelAnimationFrame(animation)
    const start = performance.now()
    const initial = ball.rotation.y
    function spin(time: number) {
      const t = Math.min(1, (time - start) / 750)
      ball.rotation.y = initial + Math.PI * 2 * (1 - (1 - t) ** 3)
      render()
      if (t < 1) animation = requestAnimationFrame(spin)
    }
    animation = requestAnimationFrame(spin)
  })
}
