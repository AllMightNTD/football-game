import { BALL, omegaY, speed, type Football } from '../../shared/physics.ts'
import {
  AmbientLight, BufferGeometry, DirectionalLight, Float32BufferAttribute, IcosahedronGeometry,
  Mesh, MeshStandardMaterial, OrthographicCamera, Scene, Vector3, WebGLRenderer,
} from 'three'

const axis=new Vector3()
export function rotateBall(mesh:Mesh,b:Football,dt:number) {
  // In free flight, sidespin replaces the much faster ground rolling animation.
  if (b.spin) mesh.rotateOnWorldAxis(axis.set(0,1,0),omegaY(b)*dt)
  if ((!b.spin || !(b.y||b.vy)) && speed(b)) {
    mesh.rotateOnWorldAxis(axis.set(b.vz,0,-b.vx).normalize(),speed(b)*dt/BALL)
  }
}

// A truncated icosahedron, constructed from the oriented edges of the 20 triangles.
export function football() {
  const coords: number[] = [], colors: number[] = []
  const geometry = new IcosahedronGeometry(1)
  const positions = geometry.getAttribute('position')
  const pentagons = new Map<string, { axis: Vector3; points: Vector3[] }>()
  function panel(points: Vector3[], color: number[]) {
    const center = new Vector3()
    for (const p of points) center.add(p)
    center.normalize()
    points.forEach((point, i) => {
      const next = points[(i + 1) % points.length]!
      const edge = (a: number,b: number,h=1) => center.clone().lerp(point.clone().lerp(next,a),b).normalize().multiplyScalar(h)
      const dark = color[0]! < .5
      const stripe = dark ? [.028,.58,.77] : [.83,.89,.96]
      // Raised leather panels, turquoise inlays, ochre tips and recessed seams.
      for (let j=0; j<4; j++) {
        const a = j/4, b = (j+1)/4
        let left = center, right = center
        for (const t of [.42,.62,.77,.925,.965,1]) {
          const h = t === 1 ? .977 : 1
          const l = edge(a,t,h), r = edge(b,t,h)
          const tint = t === 1 ? [.026,.043,.081] : t === .965 ? [.32,.41,.52]
            : t === .77 && j !== 0 ? stripe : dark && t === .925 && j === 3 ? [1,.52,.018] : color
          coords.push(...left.toArray(),...l.toArray(),...r.toArray())
          colors.push(...tint,...tint,...tint)
          if (left !== center) {
            coords.push(...left.toArray(),...r.toArray(),...right.toArray())
            colors.push(...tint,...tint,...tint)
          }
          left=l
          right=r
        }
      }
    })
  }
  for (let i = 0; i < positions.count; i += 3) {
    const corners = [0, 1, 2].map(k => new Vector3().fromBufferAttribute(positions, i + k))
    const points: Vector3[] = []
    corners.forEach((corner, j) => {
      const next = corners[(j + 1) % 3]!
      const cut = corner.clone().lerp(next, 1 / 3).normalize()
      points.push(cut, next.clone().lerp(corner, 1 / 3).normalize())
      const key = corner.toArray().join(',')
      if (!pentagons.has(key)) pentagons.set(key, { axis: corner, points: [] })
      pentagons.get(key)!.points.push(cut)
    })
    panel(points, [1,.99,.948])
  }
  for (const { axis, points } of pentagons.values()) {
    const u = points[0]!.clone().cross(axis).normalize()
    const v = axis.clone().cross(u)
    const angle = (p: Vector3) => Math.atan2(p.dot(v), p.dot(u))
    panel(points.sort((a, b) => angle(a) - angle(b)), [.005,.017,.04])
  }
  geometry.dispose()
  const shell = new BufferGeometry()
  shell.setAttribute('position', new Float32BufferAttribute(coords, 3))
  shell.setAttribute('color', new Float32BufferAttribute(colors, 3))
  shell.computeVertexNormals()
  return new Mesh(shell, new MeshStandardMaterial({ vertexColors: true, roughness: .82 }))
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
