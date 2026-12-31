import { loadModel } from './modelCache.ts'
import { celShade } from './toon.ts'
import {
  CanvasTexture, DirectionalLight, Group, HemisphereLight, Mesh, MeshBasicMaterial,
  OrthographicCamera, PlaneGeometry, Scene, WebGLRenderer,
} from 'three'
import { DRACOLoader } from 'three/examples/jsm/loaders/DRACOLoader.js'
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js'
import { clipNames, position, skillNames, type CharacterCatalog, type ClipName } from '../../shared/character.ts'
import { createMotion, motionLabels } from './motion.ts'
import { icon } from './icons.ts'
import { readProfile, saveProfile } from './profile.ts'
import { prepareRig } from './rig.ts'
import './characters.css'

function shadow() {
  const canvas = document.createElement('canvas')
  canvas.width = canvas.height = 128
  const ctx = canvas.getContext('2d')!
  const gradient = ctx.createRadialGradient(64, 64, 0, 64, 64, 64)
  gradient.addColorStop(0, '#000c')
  gradient.addColorStop(.47, '#0008')
  gradient.addColorStop(1, '#0000')
  ctx.fillStyle = gradient
  ctx.fillRect(0, 0, 128, 128)
  const plane = new Mesh(new PlaneGeometry(1.54, .90),
    new MeshBasicMaterial({ map: new CanvasTexture(canvas), transparent: true, depthWrite: false }))
  plane.rotation.x = -Math.PI / 2
  return plane
}

export async function showCharacters(root: HTMLElement) {
  document.title = 'Đội hình 3D · Sân phủi Hà Nội'
  document.body.classList.add('showroom')
  root.innerHTML = `
    <header>
      <a class="text-button" href="/">${icon('back')} Sảnh chính</a>
      <a class="text-button" href="/training">${icon('play')} Sân tập 3v3</a>
      <img src="/title.svg" alt="Sân phủi Hà Nội"/>
    </header>
    <main class="lineup">
      <div class="lineup-head">
        <h1>Đội hình <em>3v3</em></h1>
        <div class="rig-tools">
          <label for="pose">Thử tư thế</label>
          <input type="range" id="pose" min="0" max="100" value="0" step="1"/>
          <span id="amount">0%</span>
          <button id="skeleton" aria-pressed="false">Hiện xương</button>
          <button class="text-button" id="reset" title="Về tư thế và góc nhìn ban đầu">${icon('retry')} Đặt lại</button>
        </div>
      </div>
      <section class="figures"><div class="numbers" aria-hidden="true"></div><canvas aria-label="Kéo để xoay cầu thủ"></canvas>
        <p class="loading" role="status">Đang tải đội hình 3D…</p>
      </section>
      <nav aria-label="Chọn vị trí"></nav>
      <section class="motion" aria-label="Chuyển động" hidden>
        <div class="clips">${clipNames.map(name =>
          `<button data-clip="${name}" aria-pressed="false">${motionLabels[name]}</button>`).join('')}</div>
        <div class="playback">
          <button id="playback" aria-label="Tạm dừng"></button>
          <input type="range" min="0" step="1" value="0" id="frame" aria-label="Khung hình"/>
          <span id="counter"></span>
          <button id="slow" aria-label="Xem chậm" aria-pressed="false">1×</button>
        </div>
      </section>
      <div class="selection" hidden>
        <div><small>Chiều cao</small><b id="height"></b></div>
        <div id="joints"><small>Khung xương</small><b></b></div>
        <div class="skills"><small>Kỹ năng</small><b id="skills"></b></div>
        <button id="pick" class="primary"></button>
      </div>
      <p class="drag-hint">Chọn vị trí rồi kéo trên cầu thủ để xoay.</p>
    </main>`
  const get = <T extends HTMLElement = HTMLElement>(selector: string) => root.querySelector<T>(selector)!
  const loading = get('.loading')
  try {
    const response = await fetch('/models/catalog.json')
    if (!response.ok) throw new Error('Máy chủ chưa có bộ cầu thủ. Hãy kiểm tra Blender trong mục quản trị.')
    const { models, animations }: CharacterCatalog = await response.json()
    const profile = await readProfile()
    const stage = get('.figures')
    const canvas = get<HTMLCanvasElement>('canvas')
    const context = canvas.getContext('webgl2', { antialias: true, alpha: true })
    if (!context) throw new Error('Cần bật WebGL 2 để xem cầu thủ 3D trên thiết bị này.')
    const renderer = new WebGLRenderer({ canvas, context, alpha: true, antialias: true })
    renderer.setPixelRatio(Math.min(devicePixelRatio, 2))
    const camera = new OrthographicCamera(-1, 1, 1, -1, .1, 30)
    const scene = new Scene()
    const light = new DirectionalLight(0xffefd7, 2.02)
    light.position.set(-3, 6, 4)
    const rim = new DirectionalLight(0xb6e5ff, 2.3)
    rim.position.set(2, 2, -3)
    scene.add(new HemisphereLight(0xfffaff, 0xd7e8ff, 1.79), light, rim)
    const decoder = new DRACOLoader().setDecoderPath('/draco/').setWorkerLimit(2)
    const loader = new GLTFLoader().setDRACOLoader(decoder)
    const assets = await Promise.all(models.map(model =>
      loadModel(loader,model.role,model.sha256)
    )).finally(() => decoder.dispose())
    const bodies = assets.map(gltf => gltf.scene)
    const rigs = bodies.map((body, i) => prepareRig(body, models[i]!))
    bodies.forEach(body => celShade(body))
    const motions = animations ? assets.map(a => createMotion(a.scene, a.animations, animations)) : []
    const play = get<HTMLButtonElement>('#playback')
    const slow = get<HTMLButtonElement>('#slow')
    const frame = get<HTMLInputElement>('#frame')
    const counter = get('#counter')
    const clips = clipNames.map(name => get<HTMLButtonElement>('[data-clip="' + name + '"]'))
    const reduce = matchMedia('(prefers-reduced-motion: reduce)')
    let active: ClipName | undefined
    let playing = false, rate = 1, previous = 0, request = 0
    const slider = get<HTMLInputElement>('#pose')
    const skeleton = get<HTMLButtonElement>('#skeleton')
    const hint = get('.drag-hint')
    const dragText = hint.textContent
    if (!rigs.every(Boolean)) {
      get('.rig-tools').classList.add('static')
      get('#joints').hidden = true
    }
    const groups = bodies.map(body => {
      const group = new Group()
      group.add(body, shadow())
      scene.add(group)
      return group
    })
    const labels = models.map((model, i) => {
      const card = document.createElement('button')
      card.innerHTML = '<small></small><b></b>'
      card.querySelector('small')!.textContent = position[model.role]
      card.querySelector('b')!.textContent = model.team.displayName
      card.onclick = () => select(i)
      get('nav').append(card)
      const num = document.createElement('span')
      num.textContent = model.team.number.toString().padStart(2, '0')
      get('.numbers').append(num)
      return { card, num }
    })
    const pick = get<HTMLButtonElement>('#pick')
    let current = Math.max(0, models.findIndex(m => m.role === profile.role))
    const compact = matchMedia('(max-width: 680px) and (orientation: portrait)')
    let pitch = .085
    function draw() {
      const { clientWidth: width, clientHeight: height } = stage
      if (!width || !height) return
      const aspect = width / height
      const span = Math.max(2.47, (compact.matches ? 1.98 : 5.22) / aspect)
      camera.top = span / 2
      camera.bottom = -span / 2
      camera.right = camera.top * aspect
      camera.left = -camera.right
      camera.position.set(0, .958 + 8 * Math.sin(pitch), 8 * Math.cos(pitch))
      camera.lookAt(0, .958, 0)
      camera.updateProjectionMatrix()
      groups.forEach((group, i) => {
        group.visible = !compact.matches || i === current
        group.position.x = compact.matches ? 0 : (i-1) * span * aspect / 3
        group.position.y = .12 - (span - 2.17)*.5
        if (group.visible && skeleton.getAttribute('aria-pressed') === 'true') rigs[i]?.(undefined, true)
      })
      renderer.render(scene, camera)
    }
    function reset() {
      pitch = .085
      bodies.forEach((body, i) => { body.rotation.y = [.20, -.10, -.24][i]! })
      slider.value = '0'
      skeleton.setAttribute('aria-pressed', 'false')
      rate = 1
      slow.setAttribute('aria-pressed', 'false')
      slow.textContent = '1×'
      if (motions.length) change('idle', reduce.matches ? 0 : undefined)
      else pose()
    }
    function pose() {
      const show = skeleton.getAttribute('aria-pressed') === 'true'
      const amount = Number(slider.value)
      for (const rig of rigs) rig?.(active ? undefined : amount / 100, false)
      get('#amount').textContent = amount + '%'
      skeleton.textContent = show ? 'Ẩn xương' : 'Hiện xương'
      hint.textContent = show ? 'Chấm vàng là điểm chạm bóng ở chân phải. Kéo cầu thủ để xoay.' : dragText
      draw()
    }
    function showFrame(value: number) {
      const last = Number(frame.max)
      const index = Math.min(last, value)
      frame.value = String(index)
      counter.textContent = String(index + 1).padStart(2, '0') + ' / ' + (last + 1)
    }
    function tick(now: number) {
      const dt = previous ? Math.min(.1, (now - previous) / 1000) : 0
      previous = now
      motions.forEach((motion, i) => {
        const value = motion.advance(dt * rate)
        if (!i && String(value) !== frame.value) showFrame(value)
      })
      draw()
      request = requestAnimationFrame(tick)
    }
    function setPlaying(value: boolean) {
      cancelAnimationFrame(request)
      previous = 0
      playing = value
      play.innerHTML = icon(value ? 'pause' : 'play')
      play.title = value ? 'Tạm dừng' : 'Phát'
      play.setAttribute('aria-label', play.title)
      if (playing && !document.hidden) request = requestAnimationFrame(tick)
    }
    function change(name?: ClipName, at?: number) {
      if (name && !active) {
        // Clear any manual pose before the mixer records its original transforms.
        for (const rig of rigs) rig?.(0, false)
      }
      active = name
      clips.forEach(button => button.setAttribute('aria-pressed', String(button.dataset.clip === name)))
      frame.disabled = !name
      if (name) {
        slider.value = '0'
        frame.max = String(animations.clips[name].frames - 1)
        motions.forEach(motion => motion.play(name, at))
        showFrame(at ?? 0)
      } else {
        motions.forEach(motion => motion.stop())
        frame.value = '0'
        counter.textContent = 'Tư thế'
      }
      setPlaying(!!name && at === undefined)
      pose()
    }
    clipNames.forEach((name, i) => { clips[i]!.onclick = () => change(name) })
    play.onclick = () => active ? setPlaying(!playing) : change('idle')
    frame.oninput = () => { if (active) change(active, Number(frame.value)) }
    slow.onclick = () => {
      rate = rate === 1 ? .5 : 1
      slow.setAttribute('aria-pressed', String(rate !== 1))
      slow.textContent = rate === 1 ? '1×' : '0,5×'
    }
    document.addEventListener('visibilitychange', () => setPlaying(playing))
    function select(i: number) {
      current = i
      const model = models[i]!
      for (const [j, { card, num }] of labels.entries()) {
        card.setAttribute('aria-pressed', String(j === i))
        num.classList.toggle('chosen', j === i)
      }
      get('#height').textContent = model.bodyType.height.toFixed(2).replace('.', ',') + ' m'
      get('#joints b').textContent = model.bones + ' xương'
      get('#skills').textContent = model.skills.map(skill => skillNames[skill]).join(' · ')
      pick.disabled = model.role==='goalkeeper' || profile.role === model.role
      pick.innerHTML = model.role==='goalkeeper' ? 'Thủ môn AI' : pick.disabled ? icon('check') + ' Đang chọn' : 'Chọn cầu thủ ' + icon('arrow')
      draw()
    }
    let drag: { x: number; y: number; angle: number; pitch: number } | undefined
    canvas.onpointerdown = event => {
      if (!event.isPrimary) return
      const i = compact.matches ? current : Math.floor(event.offsetX / canvas.clientWidth * 3)
      if (!bodies[i]) return
      select(i)
      canvas.setPointerCapture(event.pointerId)
      drag = { x: event.clientX, y: event.clientY, angle: bodies[i].rotation.y, pitch }
    }
    canvas.onpointermove = event => {
      if (!drag || !event.isPrimary) return
      bodies[current]!.rotation.y = drag.angle + (event.clientX - drag.x) / 78
      pitch = Math.max(-.12, Math.min(.46, drag.pitch + (event.clientY-drag.y)/350))
      draw()
    }
    canvas.onlostpointercapture = () => { drag = undefined }
    get('#reset').onclick = reset
    slider.oninput = () => change()
    skeleton.onclick = () => {
      skeleton.setAttribute('aria-pressed', String(skeleton.getAttribute('aria-pressed') !== 'true'))
      pose()
    }
    pick.onclick = async () => {
      const role = models[current]!.role
      pick.disabled = true
      if (await saveProfile(profile.name, profile.audio, role, profile.custom)) {
        profile.role = role
        select(current)
      } else {
        get('.drag-hint').textContent = 'Trình duyệt chặn lưu trữ. Không thể lưu lựa chọn này.'
        select(current)
      }
    }
    new ResizeObserver(() => {
      renderer.setSize(stage.clientWidth, stage.clientHeight, false)
      draw()
    }).observe(stage)
    get('.selection').hidden = false
    get('.motion').hidden = !motions.length
    reset()
    select(current)
    loading.hidden = true
  } catch (error) {
    loading.textContent = error instanceof Error ? error.message : 'Không tải được đội hình.'
    get('.rig-tools').hidden = true
  }
}
