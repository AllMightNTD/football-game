import { AmbientLight, DirectionalLight, Mesh, PerspectiveCamera, PlaneGeometry, Quaternion, Scene,
  ShaderMaterial, SkinnedMesh, Vector3, WebGLRenderer,
  type Object3D } from 'three'
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js'
import { inputBuffer } from '../../../shared/dribble/intent.ts'
import { parseMotion } from '../../../shared/dribble/motion.ts'
import { BALL, DT, SIDE, speed } from '../../../shared/physics.ts'
import { football, rotateBall } from '../ball.ts'
import { readProfile } from '../profile.ts'
import { budget, pixelScales, renderQueue } from '../renderBudget.ts'
import { applyKitMaterial } from '../playerMaterial.ts'
import { createTraceBuffer, drawDebug } from './debug.ts'
import { clock60, createSimulation } from './simulation.ts'
import './lab.css'

type Layout = Record<'left' | 'up' | 'down' | 'right' | 'fast' | 'shield' | 'feint' | 'reset', string>
const normalizeKey = (code: string) => (code === 'ShiftRight' ? 'ShiftLeft' : code)
const captions: Record<string, string> = { ArrowLeft: '←', ArrowRight: '→', ArrowUp: '↑', ArrowDown: '↓', ShiftLeft: 'Shift' }
const caption = (code: string) => captions[code] ?? code.replace(/^(Key|Digit)/, '')
const labLayout = (wasd: boolean): Layout => wasd
  ? { left: 'KeyA', up: 'KeyW', down: 'KeyS', right: 'KeyD', fast: 'ShiftLeft', shield: 'KeyE', feint: 'KeyV', reset: 'KeyB' }
  : { left: 'ArrowLeft', up: 'ArrowUp', down: 'ArrowDown', right: 'ArrowRight', fast: 'KeyE', shield: 'KeyC', feint: 'ShiftLeft', reset: 'KeyB' }

// Scroll world-space training marks under the tracking camera. One draw, no grass texture.
function pitch(ball: Vector3) {
  const plane = new Mesh(new PlaneGeometry(80, 80), new ShaderMaterial({
    uniforms: { ball: { value: ball }, side: { value: SIDE } },
    vertexShader: `
      varying vec2 p, world;
      void main() {
        p = vec2(position.x, -position.y);
        world = (modelMatrix * vec4(position, 1.)).xz;
        gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.);
      }`,
    fragmentShader: `
      uniform vec3 ball;
      uniform float side;
      varying vec2 p, world;
      float mark(float d, float width) {
        float aa = clamp(fwidth(d) * .55, .0001, .05);
        return 1. - smoothstep(width - aa, width + aa, abs(d));
      }
      void main() {
        vec2 centre = mod(world + vec2(6.25, 5.), 10.) - 5.;
        float line = max(mark(abs(centre.x), .035), mark(length(centre) - 2.7, .035));
        line = max(line, mark(length(centre), .105));
        line = max(line, mark(abs(world.y) - side, .05));
        vec2 grid = abs(fract(world + .5) - .5);
        float crossMark = mark(min(grid.x, grid.y), .009) * mark(max(grid.x, grid.y), .057);
        vec3 grass = vec3(.052, .323, .171);
        vec3 chalk = mix(grass, vec3(.83, .95, .76), max(.77 * line, .28 * crossMark));
        float shade = 1. - .52 * exp(-dot(p * vec2(2.9, 4.5), p * vec2(2.9, 4.5)));
        vec2 offset = world - ball.xz;
        shade *= 1. - .74 * exp(-dot(offset, offset) * 49. - 2. * max(0., ball.y - .215));
        gl_FragColor = vec4(chalk * shade, 1.);
        #include <colorspace_fragment>
      }`,
  }))
  plane.rotation.x = -Math.PI / 2
  return plane
}

function controls(lab: HTMLElement, layout: Layout, reset: () => void, signal: AbortSignal) {
  const input = inputBuffer(layout)
  const keys = (codes: string[]) => codes.map(code => `<kbd data-key="${code}">${caption(code)}</kbd>`).join('')
  const directions = [layout.left!, layout.up!, layout.down!, layout.right!]
  const resetKey = layout.reset!
  lab.querySelector('.lab-keys')!.innerHTML = `
    <span>${keys(directions)} Di chuyển</span>
    <span>${keys([layout.shield!])} Rê sát chân</span>
    <span>${keys([layout.fast!])} Tăng tốc</span>
    <span>${keys([layout.feint!])} Gạt bóng</span>
    <span>${keys([resetKey])} Đặt lại</span>
    <span><kbd data-key="F3">F3</kbd> Chẩn đoán</span>`
  const labels = lab.querySelectorAll<HTMLElement>('kbd')
  const shifts = new Set<string>()
  const clear = () => {
    input.clear()
    shifts.clear()
    for (const label of labels) label.classList.remove('active')
  }
  window.addEventListener('blur', clear, { signal })
  window.addEventListener('keydown', event => {
    if (event.metaKey || event.ctrlKey || event.altKey) return
    const code = normalizeKey(event.code)
    if (code === layout.feint && !event.repeat) input.down(event.code)
    for (const label of labels) {
      if (label.dataset.key !== code) continue
      event.preventDefault()
      if (event.repeat) return
      if (code === resetKey) {
        clear()
        reset()
      } else {
        if (code === 'ShiftLeft') shifts.add(event.code)
        label.classList.add('active')
        input.down(event.code)
      }
    }
  }, { signal })
  window.addEventListener('keyup', event => {
    input.up(event.code)
    if (shifts.delete(event.code) && shifts.size) return
    for (const label of labels) {
      if (label.dataset.key === normalizeKey(event.code)) label.classList.remove('active')
    }
  }, { signal })
  return { clear, sample: input.sample }
}

async function load(url: string, signal: AbortSignal) {
  const response = await fetch(url, { signal })
  if (!response.ok) throw new Error('Bộ chuyển động chưa sẵn sàng.')
  return response
}

export async function showDribbleLab(root: HTMLElement): Promise<() => void> {
  document.title = 'Rê bóng thẳng · Sân phủi Hà Nội'
  root.innerHTML = `
    <main id="lab">
      <div class="lab-top">
        <div class="lab-title"><small>Sân phủi Hà Nội &nbsp; / &nbsp; Sân thử</small><strong>Rê bóng thẳng</strong></div>
        <a href="/"><span aria-hidden="true">←</span> Về sảnh</a>
      </div>
      <p class="lab-message">Đang tải chuyển động…</p>
      <aside hidden>
        <small>Tốc độ</small>
        <b class="lab-speed"></b> m/s
        <div class="lab-meter"><i></i></div>
        <div class="lab-clip"><small>Clip</small><strong></strong></div>
        <small>Chân trụ</small>
        <div class="lab-feet"><b>Trái</b><b>Phải</b></div>
        <div class="lab-possession">
          <small>Trạng thái bóng</small>
          <strong class="lab-owner" role="status"></strong>
          <div class="lab-tip"></div>
        </div>
        <div class="lab-debug-panel" hidden>
          <small>Chẩn đoán (F3)</small>
          <div class="lab-debug-controls">
            <button type="button" id="lab-camera">Góc ngang</button>
            <button type="button" id="lab-rate">1×</button>
            <button type="button" id="lab-pause">Tạm dừng</button>
            <button type="button" id="lab-step" disabled>+1 tick</button>
          </div>
          <div class="lab-trace"></div>
        </div>
      </aside>
      <canvas class="lab-debug" hidden aria-hidden="true"></canvas>
      <div class="lab-keys" hidden></div>
    </main>`
  const lab = root.querySelector<HTMLElement>('#lab')!
  const message = lab.querySelector<HTMLElement>('.lab-message')!
  const events = new AbortController(), { signal } = events
  const resources = new Set<{ dispose(): void }>()
  function collect(body: Object3D) {
    body.traverse(node => {
      if (!(node instanceof Mesh)) return
      resources.add(node.geometry)
      for (const mat of [node.material].flat()) resources.add(mat)
      if (node instanceof SkinnedMesh) resources.add(node.skeleton)
    })
  }
  let raf = 0
  function release() {
    events.abort()
    cancelAnimationFrame(raf)
    for (const item of resources) item.dispose()
    resources.clear()
  }
  function dispose() {
    release()
    lab.remove()
  }
  window.addEventListener('pagehide', event => { if (!event.persisted) dispose() }, { signal })

  let recovery = 'Bộ chuyển động chưa sẵn sàng. Chạy npm run build:dribble rồi tải lại trang.'
  try {
    const [motion, player, profile] = await Promise.all([
      load('/lab/motion.json', signal),
      load('/lab/player.glb', signal),
      readProfile(),
    ])
    // The dev server keeps the first readable pair until it restarts.
    recovery = 'Bộ chuyển động không hợp lệ. Chạy npm run build:dribble rồi khởi động lại máy chủ phát triển.'
    const [data, bytes] = await Promise.all([motion.json(), player.arrayBuffer()])
    const set = parseMotion(data)
    const glb = await new GLTFLoader().parseAsync(bytes, '')
    collect(glb.scene)
    if (signal.aborted) { dispose(); return dispose }
    const sim = createSimulation(glb.scene, glb.animations, set)
    resources.add(sim)
    recovery = 'Không thể hiển thị sân thử. Hãy kiểm tra xem trình duyệt có hỗ trợ WebGL 2 không.'
    collect(sim.view)
    applyKitMaterial(sim.view, 'red', 0, false)
    const ball = football()
    ball.scale.setScalar(BALL)
    const scene = new Scene(), field = pitch(ball.position)
    const sun = new DirectionalLight(0xfff8de, 3)
    sun.position.set(-3, 4, 3)
    scene.add(field, sim.view, ball, sun, new AmbientLight(0xe7f1ff, 1.35))
    collect(scene)
    const camera = new PerspectiveCamera(33, 1, .1, 60)
    const renderer = new WebGLRenderer({ antialias: true })
    const queue = renderQueue(renderer.getContext() as WebGL2RenderingContext)
    resources.add(queue)
    resources.add(renderer)
    lab.prepend(renderer.domElement)
    const overlay = lab.querySelector<HTMLCanvasElement>('canvas.lab-debug')!
    const overlayCtx = overlay.getContext('2d')!
    const debugPanel = lab.querySelector<HTMLElement>('.lab-debug-panel')!
    const traceInfo = lab.querySelector<HTMLElement>('.lab-trace')!
    const cameraButton = lab.querySelector<HTMLButtonElement>('#lab-camera')!
    const rateButton = lab.querySelector<HTMLButtonElement>('#lab-rate')!
    const pauseButton = lab.querySelector<HTMLButtonElement>('#lab-pause')!
    const stepButton = lab.querySelector<HTMLButtonElement>('#lab-step')!
    const trace = createTraceBuffer(600)
    let debugOn = false, topView = false, viewRate = 1, paused = false
    let totalMarkers = 0, totalImpulses = 0, totalMisses = 0
    lab.dataset.debug = 'false'
    lab.dataset.camera = 'side'
    lab.dataset.rate = '1'
    lab.dataset.paused = 'false'
    function syncDebugUi() {
      lab.dataset.debug = String(debugOn)
      lab.dataset.camera = topView ? 'top' : 'side'
      lab.dataset.rate = String(viewRate)
      lab.dataset.paused = String(paused)
      overlay.hidden = !debugOn
      debugPanel.hidden = !debugOn
      cameraButton.textContent = topView ? 'Từ trên' : 'Góc ngang'
      rateButton.textContent = viewRate === 1 ? '1×' : '0,25×'
      pauseButton.textContent = paused ? 'Tiếp tục' : 'Tạm dừng'
      stepButton.disabled = !paused
      if (!debugOn) overlayCtx.clearRect(0, 0, overlay.width, overlay.height)
    }
    cameraButton.onclick = () => { topView = !topView; syncDebugUi() }
    rateButton.onclick = () => { viewRate = viewRate === 1 ? .25 : 1; syncDebugUi() }
    pauseButton.onclick = () => { paused = !paused; last = undefined; syncDebugUi() }
    window.addEventListener('keydown', event => {
      if (event.code !== 'F3' || event.repeat || event.metaKey || event.ctrlKey || event.altKey) return
      event.preventDefault()
      debugOn = !debugOn
      syncDebugUi()
    }, { signal })
    function resize() {
      const w = lab.clientWidth, h = lab.clientHeight
      const scale = pixelScales(w, h, devicePixelRatio, false, 'auto', budget.auto.max)
      camera.aspect = w / h
      camera.updateProjectionMatrix()
      renderer.setPixelRatio(scale.scene)
      renderer.setSize(w, h, false)
      overlay.width = Math.max(1, w)
      overlay.height = Math.max(1, h)
    }
    resize()
    window.addEventListener('resize', resize, { signal })

    const value = lab.querySelector<HTMLElement>('.lab-speed')!
    const meter = lab.querySelector<HTMLElement>('.lab-meter i')!
    const clip = lab.querySelector<HTMLElement>('.lab-clip strong')!
    const feet = lab.querySelectorAll('.lab-feet b')
    const owner = lab.querySelector<HTMLElement>('.lab-owner')!
    const tip = lab.querySelector<HTMLElement>('.lab-tip')!
    const layout = labLayout(profile.wasd)
    const labels = { Free: 'Bóng tự do', Receiving: 'Đang đón bóng', Controlled: 'Kiểm soát' }
    const previous = new Vector3(), current = new Vector3()
    const previousRoll = new Quaternion(), roll = new Quaternion()
    function resetBallView() {
      previous.copy(current.set(sim.ball.x, BALL, sim.ball.z))
      previousRoll.copy(roll.identity())
    }
    resetBallView()
    function draw(alpha: number) {
      sim.render(alpha)
      ball.position.lerpVectors(previous, current, alpha)
      ball.quaternion.slerpQuaternions(previousRoll, roll, alpha)
      const { x, z } = sim.view.position
      field.position.set(x, 0, z)
      if (topView) {
        camera.position.set(x, 7.2, z + .01)
        camera.lookAt(x, 0, z)
      } else {
        camera.position.set(x, 3.05, z + 4.4)
        camera.lookAt(x, .73, z)
      }
      renderer.render(scene, camera)
      queue.submitted()
      const latest = trace.latest()
      if (debugOn && latest) {
        drawDebug(overlayCtx, camera, latest)
        const summary = `Tick ${latest.tick} · Pha ${latest.phase.toFixed(2)}\nMốc ${totalMarkers} · Đẩy ${totalImpulses} · Hụt ${totalMisses}\n${latest.reason || '—'} · Bộ đệm ${trace.length}/600`
        if (traceInfo.textContent !== summary) traceInfo.textContent = summary
      }
      const mps = speed(sim.runner), { action } = sim.cursor
      if (lab.dataset.speed !== mps.toFixed(2)) {
        lab.dataset.speed = mps.toFixed(2)
        value.textContent = lab.dataset.speed.replace('.', ',')
        meter.style.transform = 'scaleX(' + mps / 6 + ')'
      }
      if (lab.dataset.clip !== action) clip.textContent = lab.dataset.clip = action
      if (lab.dataset.owner !== sim.owner) {
        lab.dataset.owner = sim.owner
        owner.textContent = labels[sim.owner]
      }
      const hint = !sim.runner.x && !sim.runner.z ? `Giữ ${caption(layout.down!)} để rê thẳng`
        : sim.owner === 'Free' ? `Nhấn ${caption(layout.reset!)} để thử lại` : 'Luân phiên hai chân'
      if (tip.textContent !== hint) tip.textContent = hint
      feet.forEach((label, i) => {
        label.classList.toggle('active', sim.isPlanted(i ? 'R' : 'L'))
      })
    }
    let last: number | undefined, tick = 0
    function step() {
      previous.copy(current)
      previousRoll.copy(roll)
      const row = sim.tick(input.sample(tick++, sim.runner.facing))
      trace.push(row)
      totalMarkers += row.markers
      totalImpulses += row.impulses
      if (row.markers > row.impulses) totalMisses += row.markers - row.impulses
      current.set(sim.ball.x, BALL + (sim.ball.y ?? 0), sim.ball.z)
      ball.quaternion.copy(roll)
      rotateBall(ball, sim.ball, DT)
      roll.copy(ball.quaternion)
    }
    let advance = clock60(step)
    stepButton.onclick = () => {
      if (!paused) return
      step()
      draw(1)
    }
    const input = controls(lab, layout, () => {
      last = undefined
      tick = 0
      totalMarkers = totalImpulses = totalMisses = 0
      trace.clear()
      advance = clock60(step)
      sim.reset()
      resetBallView()
    }, signal)
    function frame(now: number) {
      if (document.hidden) return
      const dt = last === undefined || paused ? 0 : (now - last) / 1000 * viewRate
      const alpha = paused ? 1 : advance(dt)
      last = now
      if (queue.ready(now)) draw(alpha)
      raf = requestAnimationFrame(frame)
    }
    function visibility() {
      cancelAnimationFrame(raf)
      input.clear()
      last = undefined
      if (!document.hidden) raf = requestAnimationFrame(frame)
    }
    document.addEventListener('visibilitychange', visibility, { signal })
    message.remove()
    lab.querySelector('aside')!.hidden = false
    lab.querySelector<HTMLElement>('.lab-keys')!.hidden = false
    visibility()
  } catch (error) {
    release()
    lab.querySelector('canvas')?.remove()
    message.setAttribute('role', 'alert')
    message.textContent = recovery
    if (error instanceof Error) message.title = error.message
  }
  return dispose
}
