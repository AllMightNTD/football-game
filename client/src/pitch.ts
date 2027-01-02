import { loadModel } from './modelCache.ts'
import { poseLayer } from './poseLayer.ts'
import { isPassBarKind } from '../../shared/shots.ts'
import { PLAYER_COLORS, POWER_BAR, ROLE_TAGS } from '../../shared/tuning.ts'
import { CAMERA, chaseAxis, damping } from './camera.ts'
import { netMotion } from './net.ts'
import {
  ACESFilmicToneMapping, type BufferGeometry, DirectionalLight, HemisphereLight, InstancedMesh, MathUtils, Mesh,
  MeshStandardMaterial, PerspectiveCamera, PMREMGenerator, Scene, SkinnedMesh, Vector3, WebGLRenderer, WebGLRenderTarget,
} from 'three'
import { RoomEnvironment } from 'three/examples/jsm/environments/RoomEnvironment.js'
import { DRACOLoader } from 'three/examples/jsm/loaders/DRACOLoader.js'
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js'
import { clone } from 'three/examples/jsm/utils/SkeletonUtils.js'
import { type CharacterCatalog, type ClipName } from '../../shared/character.ts'
import { BALL, END, HZ, SIDE, TEAM_OUTFIELD, clamp, speed } from '../../shared/physics.ts'
import type { Practice } from '../../shared/training.ts'
import type { RoomState } from '../../shared/protocol.ts'
import { slidePose } from './rig.ts'
import { applyKitMaterial } from './playerMaterial.ts'
import { football, rotateBall } from './ball.ts'
import { createMotion } from './motion.ts'
import { buildVoltaCage, loadTurf, shadow } from './arena.ts'
import { budget, pixelScales, renderQueue } from './renderBudget.ts'

function yieldToBrowser() {
  return new Promise<void>(resolve => {
    const { port1, port2 } = new MessageChannel()
    port1.onmessage = () => { port1.close(); port2.close(); resolve() }
    port2.postMessage(0)
  })
}

function isSoftwareWebGL(gl: WebGL2RenderingContext): boolean {
  const dbg = gl.getExtension('WEBGL_debug_renderer_info')
  const raw = String(
    (dbg ? gl.getParameter(dbg.UNMASKED_RENDERER_WEBGL) : gl.getParameter(gl.RENDERER)) ?? '',
  )
  return /swiftshader|llvmpipe|software|basic render/i.test(raw)
}

export async function pitchView(canvas: HTMLCanvasElement, overlay: HTMLCanvasElement, state: Practice) {
  const compact = matchMedia('(pointer: coarse)').matches
  const context = canvas.getContext('webgl2', {
    antialias: false, alpha: false, powerPreference: 'high-performance',
  })
  if (!context) throw Error('Cần bật WebGL 2 để hiển thị sân 3D.')
  const softwareGpu = isSoftwareWebGL(context)
  const renderer = new WebGLRenderer({ canvas, context })
  renderer.toneMapping = ACESFilmicToneMapping
  renderer.toneMappingExposure = 1.06
  const queue = renderQueue(context, softwareGpu ? 20 : 60, softwareGpu ? 1 : 2, softwareGpu ? 45 : 0)
  renderer.info.autoReset = false
  const scene = new Scene()
  const camera = new PerspectiveCamera(CAMERA.fov, 1, .15, 190)

  // Real GPUs use PMREMGenerator RoomEnvironment IBL for natural PBR skin, cornea & fabric sheen;
  // software rasterizers skip cubemap IBL baking/sampling to stay responsive under multi-tab CPU rendering.
  let envTarget: WebGLRenderTarget | undefined
  if (!softwareGpu) {
    const pmrem = new PMREMGenerator(renderer)
    const envScene = new RoomEnvironment()
    envTarget = pmrem.fromScene(envScene, 0.04)
    envScene.dispose()
    pmrem.dispose()
    scene.environment = envTarget.texture
    scene.environmentIntensity = 0.52
  }

  // Clean floodlit evening Volta stadium lighting + cool street-arena rim (2 directional lights for fast PBR!)
  const keyLight = new DirectionalLight(0xf6f9ff, softwareGpu ? 2.05 : 1.92)
  keyLight.position.set(-12, 22, 10)
  const fillLight = new DirectionalLight(0x88dcff, softwareGpu ? 0.68 : 0.58)
  fillLight.position.set(14, 14, -14)
  const hemi = new HemisphereLight(0xeef4ff, 0x1b2b22, softwareGpu ? 1.18 : 0.96)
  scene.add(keyLight, fillLight, hemi)

  const response = await fetch('/models/catalog.json')
  if (!response.ok) throw Error('Chưa có bộ mẫu cầu thủ.')
  const { models, animations }: CharacterCatalog = await response.json()
  const decoder = new DRACOLoader().setDecoderPath('/draco/').setWorkerLimit(softwareGpu ? 1 : 2)
  const loader = new GLTFLoader().setDRACOLoader(decoder)
  const turfPromise = loadTurf(!compact)
  const fontPromise = document.fonts.load('700 18px "Be Vietnam Pro"')
  const assets: Awaited<ReturnType<typeof loadModel>>[] = []
  try {
    for (const m of models) {
      assets.push(await loadModel(loader, m.role, m.sha256))
      await yieldToBrowser()
    }
  } finally {
    decoder.dispose()
  }
  const [turf] = await Promise.all([turfPromise, fontPromise])

  const { arena: stadium, goalThreads } = buildVoltaCage(turf)
  const ripple = netMotion(goalThreads, matchMedia('(prefers-reduced-motion: reduce)').matches)
  const backdrop = new Scene()
  backdrop.add(stadium, keyLight.clone(), fillLight.clone(), hemi.clone())
  renderer.initTexture(turf)
  renderer.compile(backdrop, camera)
  await yieldToBrowser()

  const cache = new WebGLRenderTarget(1, 1)
  let cached = false, cachedView = '', still = 0
  let focus = 1, flight = 0
  const resets: (() => void)[] = []
  const skins = new Map<BufferGeometry, BufferGeometry>()

  function preparePlayer(player: Practice['players'][number]) {
    const index = models.findIndex(m => m.role === player.role)
    const model = models[index]!, asset = assets[index]!
    const body = clone(asset.scene)
    // Share a single Skeleton & boneTexture across all 4 SkinnedMesh primitives of a player (4x fewer GPU matrix uploads!)
    let sharedSkeleton: SkinnedMesh['skeleton'] | undefined
    body.traverse(obj => {
      if (!(obj instanceof SkinnedMesh)) return
      if (!sharedSkeleton) sharedSkeleton = obj.skeleton
      else obj.bind(sharedSkeleton, obj.bindMatrix)
    })
    const slide = slidePose(body)
    const layer = poseLayer(body)
    const motion = createMotion(body, asset.animations, animations)
    applyKitMaterial(body, model.outfit.shirtColor, player.team, !!player.keeper, skins, softwareGpu)
    const contact = shadow(1.42, .92)
    const cast = shadow(2.05, 1.15)
    cast.rotation.y = .62
    scene.add(body, contact, cast)
    let clip: ClipName | undefined
    resets.push(() => {
      layer.reset()
      motion.stop()
      clip = undefined
    })
    const center = new Vector3()
    return (p: typeof player, dt: number) => {
      center.set(p.x, .9, p.z).project(camera)
      body.visible = Math.abs(center.x) < 1.4 && Math.abs(center.y) < 1.7 && center.z < 1
      contact.visible = cast.visible = body.visible
      if (!body.visible) return
      layer.clear()
      const wind = !p.swing && p.charge && p.animation === 'idle'
      let drop = 0
      if (p.animation === 'dive' && !p.keeper) {
        if (clip !== 'dive') motion.stop()
        clip = 'dive'
        const weight = MathUtils.smoothstep(Math.min((34 - p.recovery) / 8, p.recovery / 15), 0, 1)
        slide(weight)
        drop = (model.bodyType.legLength - .2) * weight * weight
      } else if (wind) {
        clip = undefined
        motion.pose('kick', Math.min(3, p.charge * 8), dt)
      } else {
        const base = p.swing ? 'idle' : p.animation
        if (base !== clip) {
          clip = base
          motion.play(clip, clip === 'kick' ? 11 : clip === 'pass' ? 8 : clip === 'dive' ? 7 : undefined, true)
        }
        motion.advance(Math.min(dt, .085))
      }
      const lift = layer.sample(p, dt)
      const cut = p.burst && p.animation === 'sprint'
      const lean = cut ? -.24 : 0
      body.rotation.z += (lean - body.rotation.z) * (dt ? 1 - Math.exp(-21 * dt) : 1)
      body.position.set(p.x, lift - drop, p.z)
      const face = p.swing ? p.swing.aim : p.facing
      const angle = Math.atan2(face.x, face.z) - (clip === 'idle' && !p.swing ? .35 * face.x : 0)
      const diff = angle - body.rotation.y
      body.rotation.y += Math.atan2(Math.sin(diff), Math.cos(diff)) * (p.swing ? 1 : dt ? 1 - Math.exp(-21 * dt) : 1)
      contact.position.set(p.x, .022, p.z)
      cast.position.set(p.x + .40, .018, p.z - .30)
    }
  }

  const squad: ReturnType<typeof preparePlayer>[] = []
  for (const [slot, player] of state.players.entries()) {
    squad.push(preparePlayer(player))
    if (slot % 2 === 1) await yieldToBrowser()
  }
  skins.clear()

  const ball = football(), contact = shadow(.80, .62)
  ball.scale.setScalar(BALL)
  scene.add(ball, contact)

  const ctx = overlay.getContext('2d')!
  let width = 0, height = 0, positionX = 0, positionZ = 0
  const marker = new Vector3()
  const labels = state.players.map(() => ({ x: 0, y: 0, w: 0 }))
  let quality = softwareGpu ? budget.fast.start : budget.auto.start, elapsed = 0, frames = 0, stable = 0, warmup = .3

  function adapt(dt: number) {
    if (!dt || document.hidden) { elapsed = frames = stable = 0; return }
    if (warmup > 0) { warmup -= dt; return }
    elapsed += dt
    frames++
    if (elapsed < .9 || frames < 5) return
    const fps = frames / elapsed
    const before = quality
    stable = fps > 55 ? stable + 1 : 0
    if (fps < 23) quality = Math.max(.55, quality - .22)
    else if (fps < 48) quality = Math.max(Math.min(quality, .75), quality - (fps < 33 ? .18 : .10))
    else if (stable >= 6) { quality = Math.min(softwareGpu ? budget.fast.max : budget.auto.max, quality + .1); stable = 0 }
    quality = Math.round(quality * 100) / 100
    frames = elapsed = 0
    if (quality !== before) resize()
  }

  function resize() {
    width = Math.max(1, canvas.clientWidth)
    height = Math.max(1, canvas.clientHeight)
    const scale = pixelScales(width, height, devicePixelRatio, compact, softwareGpu ? 'fast' : 'auto', quality)
    renderer.setDrawingBufferSize(width, height, scale.scene)
    scene.background = null
    cache.setSize(1, 1)
    still = 0
    cached = false
    const w = Math.floor(width * scale.hud), h = Math.floor(height * scale.hud)
    if (overlay.width !== w) overlay.width = w
    if (overlay.height !== h) overlay.height = h
    ctx.setTransform(scale.hud, 0, 0, scale.hud, 0, 0)
  }

  resize()
  renderer.compile(scene, camera)
  await yieldToBrowser()

  function resetEffects() {
    for (const reset of resets) reset()
    ripple(undefined, 0, ball.position)
    if (state.impact && state.pause) ripple(state.impact, Math.max(0, 2 - state.pause / HZ), ball.position)
    cached = false
  }

  function render(dt: number, room?: { players: Pick<RoomState['players'][number], 'slot' | 'name' | 'online'>[] }, showOverheadBar = true) {
    renderer.info.reset()
    if (width !== canvas.clientWidth || height !== canvas.clientHeight) resize()
    const p = state.players[state.selected]!
    const b = state.ball
    const aspect = width / height
    const angle = MathUtils.degToRad(CAMERA.pitch)
    const sine = Math.sin(angle)
    const kick = state.effect
    const ownShot = state.lastTouch === state.selected && kick && (state.ticks - kick.tick < 85 || state.pause > 0)
    const airborne = b.y ?? 0
    const chase = !!state.pause || (!!ownShot && speed(b) > 10)
    const ease = damping(CAMERA.framing, dt)
    flight += (Number(chase) - flight) * ease
    const scale = 1 + CAMERA.sprintZoom * Math.min(1, speed(p) / 8) + CAMERA.shotZoom * flight
    focus += (scale - focus) * ease

    const baseline = 2 * CAMERA.distance * Math.tan(MathUtils.degToRad(CAMERA.fov / 2))
    const span = Math.max(11.5, baseline * aspect) * focus
    const half = span / 2
    const heightHalf = half / aspect
    const radius = Math.max(.9, half * .42)
    positionX = chaseAxis(positionX, p.x, b.x, b.vx, p.vx, END - 1.5, radius, flight, dt)
    positionZ = chaseAxis(positionZ, p.z, b.z, b.vz, p.vz, SIDE - 1.2, radius, flight, dt, CAMERA.zFollow)

    const range = heightHalf / Math.tan(MathUtils.degToRad(camera.fov / 2))
    const y = .72 + Math.min(.55, airborne * .22) * flight
    const centerZ = positionZ + CAMERA.foreground
    camera.aspect = aspect
    camera.position.set(positionX, y + range * sine, centerZ + range * Math.cos(angle))
    camera.lookAt(positionX, y, centerZ)
    camera.updateProjectionMatrix()
    camera.updateMatrixWorld()

    squad.forEach((draw, i) => draw(state.players[i]!, dt))
    ball.position.set(b.x, BALL + airborne, b.z)
    const changing = ripple(state.impact, dt, ball.position)
    rotateBall(ball, b, dt)
    contact.position.set(ball.position.x, .022, b.z)
    contact.scale.set(.80 + airborne * .12, 1, .62 + airborne * .11)

    const current = [positionX.toFixed(3), positionZ.toFixed(3), span.toFixed(3), camera.position.y.toFixed(3)].join('/')
    still = changing || cachedView !== current ? 0 : still + 1
    if (still < 5) {
      cached = false
      cachedView = current
      scene.background = null
      renderer.setClearColor(0x0d1520)
      renderer.render(backdrop, camera)
      renderer.autoClear = false
      renderer.clearDepth()
    } else if (!cached) {
      cache.setSize(canvas.width, canvas.height)
      renderer.setRenderTarget(cache)
      renderer.render(backdrop, camera)
      renderer.setRenderTarget(null)
      scene.background = cache.texture
      cached = true
    }
    renderer.render(scene, camera)
    queue.submitted()
    renderer.autoClear = true

    ctx.clearRect(0, 0, width, height)
    const project = (x: number, yPos: number, z: number) => {
      marker.set(x, yPos, z).project(camera)
      return { x: (marker.x + 1) * width / 2, y: (1 - marker.y) * height / 2 }
    }
    const r = Math.max(11, width / span * .54)

    // Subtle teammate press ring when holding Q
    if (state.pressMate !== undefined && state.players[state.pressMate]) {
      const mate = state.players[state.pressMate]!
      const at = project(mate.x, .02, mate.z)
      ctx.save()
      ctx.strokeStyle = 'rgba(255,255,255,0.55)'
      ctx.lineWidth = 1.6
      ctx.setLineDash([4, 4])
      ctx.beginPath()
      ctx.ellipse(at.x, at.y, r * 1.05, r * sine * 1.05, 0, 0, Math.PI * 2)
      ctx.stroke()
      ctx.restore()
    }

    // Controlled player clean Volta cursor (P1-P4 slot color, thin ground ring, zero neon glow)
    const cursorColor = PLAYER_COLORS[state.selected % TEAM_OUTFIELD]!
    const foot = project(p.x, 0, p.z)
    const head = project(p.x, 2.04, p.z)
    ctx.save()
    ctx.lineWidth = 1.8
    ctx.strokeStyle = cursorColor
    ctx.beginPath()
    ctx.ellipse(foot.x, foot.y, r * .94, r * sine * .94, 0, 0, Math.PI * 2)
    ctx.stroke()

    ctx.fillStyle = cursorColor
    ctx.beginPath()
    ctx.moveTo(head.x - 7, head.y - 12)
    ctx.lineTo(head.x + 7, head.y - 12)
    ctx.lineTo(head.x, head.y - 2)
    ctx.closePath()
    ctx.fill()

    // Subtle overhead 4-bar power gauge while actively charging a shot or pass
    const charging = showOverheadBar && p.barState === 'charging' && p.charge >= POWER_BAR.showThreshold && !!p.barKind
    if (charging) {
      const g = clamp(p.barValue, 0, 1)
      const isPass = isPassBarKind(p.barKind) || p.barKind === 'keeperThrow' || p.barKind === 'keeperPunt'
      const bw = 64, bh = 6
      const bx = head.x - bw / 2, by = head.y - 23
      ctx.fillStyle = 'rgba(8, 13, 22, 0.85)'
      ctx.fillRect(bx - 1, by - 1, bw + 2, bh + 2)
      ctx.fillStyle = isPass ? '#38d9a9' : g > .82 ? '#ef4444' : g > .55 ? '#f59e0b' : '#22c55e'
      ctx.fillRect(bx, by, bw * g, bh)
      ctx.fillStyle = 'rgba(8, 13, 22, 0.9)'
      for (const div of [.25, .5, .75]) ctx.fillRect(bx + bw * div - .5, by, 1, bh)
    }
    ctx.restore()

    // Minimal player name tags in multiplayer (human players only, crisp dark pill)
    if (room) {
      ctx.save()
      ctx.font = '700 11px "Be Vietnam Pro", sans-serif'
      ctx.textAlign = 'center'
      ctx.textBaseline = 'middle'
      let used = 0
      for (const seat of room.players) {
        const player = state.players[seat.slot]
        if (!player) continue
        const selected = seat.slot === state.selected
        const tag = `${ROLE_TAGS[seat.slot % TEAM_OUTFIELD]} · ${seat.online ? seat.name : 'Mất mạng'}`
        const pt = project(player.x, 2.24, player.z)
        if (pt.x < 0 || pt.x > width || pt.y < 0 || pt.y > height) continue
        const w = Math.min(120, ctx.measureText(tag).width + 14)
        let yPos = Math.max(14, pt.y - (selected ? 26 : 12))
        const xPos = Math.max(w / 2, Math.min(width - w / 2, pt.x))
        for (let j = 0; j < used; j++) {
          const other = labels[j]!
          if (Math.abs(xPos - other.x) < (w + other.w) / 2 + 3 && Math.abs(yPos - other.y) < 18) {
            yPos = other.y - 19
            j = -1
          }
        }
        if (yPos < 10) continue
        labels[used++] = { x: xPos, y: yPos, w }
        ctx.fillStyle = 'rgba(11, 16, 26, 0.78)'
        ctx.beginPath()
        ctx.roundRect(xPos - w / 2, yPos - 9, w, 17, 3)
        ctx.fill()
        ctx.fillStyle = selected ? PLAYER_COLORS[seat.slot % TEAM_OUTFIELD]! : '#eef2f7'
        ctx.fillText(tag, xPos, yPos, w - 8)
      }
      ctx.restore()
    }

    // FC Online 4 Volta Live Bottom-Center Translucent Radar
    const rw = Math.min(176, Math.max(120, width * .21))
    const rh = rw * (SIDE / END)
    const rx = (width - rw) / 2
    const ry = height - rh - 14
    ctx.save()
    ctx.translate(rx, ry)
    ctx.fillStyle = 'rgba(10, 15, 24, 0.62)'
    ctx.strokeStyle = 'rgba(235, 242, 250, 0.45)'
    ctx.lineWidth = 1
    ctx.fillRect(0, 0, rw, rh)
    ctx.strokeRect(0, 0, rw, rh)
    ctx.beginPath()
    ctx.moveTo(rw / 2, 0); ctx.lineTo(rw / 2, rh)
    ctx.stroke()
    ctx.strokeRect(0, rh * .22, rw * .14, rh * .56)
    ctx.strokeRect(rw * .86, rh * .22, rw * .14, rh * .56)
    ctx.beginPath()
    ctx.arc(rw / 2, rh / 2, rw * .085, 0, Math.PI * 2)
    ctx.stroke()

    for (const [i, actor] of state.players.entries()) {
      const px = rw * (.5 + actor.x / (2 * END))
      const py = rh * (.5 + actor.z / (2 * SIDE))
      const isSelected = i === state.selected
      ctx.fillStyle = actor.keeper
        ? (actor.team === 0 ? '#22c55e' : '#f59e0b')
        : (actor.team === 0 ? '#ef4444' : '#3b82f6')
      ctx.beginPath()
      ctx.arc(px, py, isSelected ? 3.8 : 3.0, 0, Math.PI * 2)
      ctx.fill()
      if (isSelected) {
        ctx.strokeStyle = '#ffffff'
        ctx.lineWidth = 1.4
        ctx.stroke()
      }
    }
    ctx.fillStyle = '#ffffff'
    ctx.beginPath()
    ctx.arc(rw * (.5 + b.x / (2 * END)), rh * (.5 + b.z / (2 * SIDE)), 2.5, 0, Math.PI * 2)
    ctx.fill()
    ctx.restore()
  }

  function dispose() {
    queue.dispose()
    cache.dispose()
    envTarget?.dispose()
    scene.environment = null
    scene.add(stadium)
    const released = new Set<object>()
    const release = (resource?: { dispose(): void } | null) => {
      if (!resource || released.has(resource)) return
      released.add(resource)
      resource.dispose()
    }
    scene.traverse(object => {
      if (!(object instanceof Mesh)) return
      release(object.geometry)
      for (const material of Array.isArray(object.material) ? object.material : [object.material]) {
        if (material instanceof MeshStandardMaterial) {
          release(material.map)
          release(material.normalMap)
          release(material.roughnessMap)
          release(material.aoMap)
        } else {
          release(material.map)
        }
        release(material)
      }
      if (object instanceof SkinnedMesh) release(object.skeleton)
      if (object instanceof InstancedMesh) release(object)
    })
    renderer.dispose()
    renderer.forceContextLoss()
  }

  return { render, resetEffects, models, dispose, adapt, canRender: queue.ready }
}
