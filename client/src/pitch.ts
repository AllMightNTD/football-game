import { loadModel } from './modelCache.ts'
import type { Quality } from './preferences.ts'
import { poseLayer } from './poseLayer.ts'
import { anchorAt } from '../../shared/shotPose.ts'
import { isPassBarKind, timings } from '../../shared/shots.ts'
import { ASSIST, POWER_BAR } from '../../shared/tuning.ts'
import { CAMERA, chaseAxis, damping, traceBall, type CameraMode } from './camera.ts'
import { skillFX } from './skillFX.ts'
import { netMotion } from './net.ts'
import {
  BufferAttribute, type BufferGeometry, DirectionalLight, HemisphereLight, InstancedMesh, MathUtils, Mesh, PerspectiveCamera, SkinnedMesh,
  OrthographicCamera, Scene, Vector3, WebGLRenderer, WebGLRenderTarget,
} from 'three'
import { DRACOLoader } from 'three/examples/jsm/loaders/DRACOLoader.js'
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js'
import { clone } from 'three/examples/jsm/utils/SkeletonUtils.js'
import { type CharacterCatalog, type ClipName } from '../../shared/character.ts'
import { BALL, END, HZ, SIDE, clamp, speed, type Point } from '../../shared/physics.ts'
import { passPreview, type Pass, type Practice } from '../../shared/training.ts'
import type { RoomState } from '../../shared/protocol.ts'
import { kickFX } from './kickFX.ts'
import { slidePose } from './rig.ts'
import { celShade } from './toon.ts'
import { football, rotateBall } from './ball.ts'
import { createMotion } from './motion.ts'
import { loadTurf, scenery, shadow } from './arena.ts'
import { budget, pixelScales, renderQueue } from './renderBudget.ts'

// Yield between upload/rig batches so the browser can paint the loading UI.
function yieldToBrowser() {
  return new Promise<void>(resolve=>{
    const {port1,port2}=new MessageChannel()
    port1.onmessage=()=>{port1.close();port2.close();resolve()}
    port2.postMessage(0)
  })
}

export async function pitchView(canvas: HTMLCanvasElement, overlay: HTMLCanvasElement, state: Practice, preset:Quality="auto") {
  const compact = matchMedia('(pointer: coarse)').matches
  const light = compact || devicePixelRatio < 1 || preset==='fast'
  const context = canvas.getContext('webgl2', {
    antialias: !light && preset==='high', alpha:false, powerPreference:compact ? 'default' : 'high-performance',
  })
  if (!context) throw Error('Cần bật WebGL 2 để hiển thị sân 3D.')
  const renderer = new WebGLRenderer({ canvas, context })
  const queue=renderQueue(context)
  renderer.info.autoReset=false
  const scene = new Scene()
  const wide = new OrthographicCamera(-1,1,1,-1,.1,220)
  const follow = new PerspectiveCamera(CAMERA.fov,1,.15,190)
  const sun = new DirectionalLight(0xffecd4,2.05)
  sun.position.set(-10,19,8)
  scene.add(sun, new HemisphereLight(0xfffbef,0xb5ceeb,1.58))
  const response = await fetch('/models/catalog.json')
  if (!response.ok) throw Error('Chưa có bộ mẫu cầu thủ. Kiểm tra Blender trên máy chủ.')
  const { models, animations }: CharacterCatalog = await response.json()
  const decoder = new DRACOLoader().setDecoderPath('/draco/').setWorkerLimit(1)
  const loader = new GLTFLoader().setDRACOLoader(decoder)
  const [field, assets, turf] = await Promise.all([
    loadModel(loader,'hanoi',response.headers.get('X-Field-Hash')??''),
    Promise.all(models.map(m => loadModel(loader,m.role,m.sha256))),
    loadTurf(!light && preset==='high'),
    document.fonts.load('900 24px "Be Vietnam Pro"'),
  ]).finally(() => decoder.dispose())
  const stadium = scenery(field.scene,turf)
  const goals=stadium.getObjectByName('Goals') as Mesh
  const threads=goals.geometry.getAttribute('position')
  if (!(threads instanceof BufferAttribute)) throw Error('Dữ liệu lưới không tương thích')
  const ripple=netMotion(threads,matchMedia('(prefers-reduced-motion: reduce)').matches)
  const backdrop = new Scene()
  backdrop.add(stadium,sun.clone(),new HemisphereLight(0xfffbef,0xb5ceeb,1.58))
  renderer.initTexture(turf)
  renderer.compile(backdrop,follow)
  await yieldToBrowser()
  // Reuse the stadium whenever the camera settles, also in the close-up view.
  // Single-sample only. Multisampling the backdrop duplicates full-size
  // colour and depth buffers even while the camera is moving.
  const cache = new WebGLRenderTarget(1,1)
  let cached = false, cachedView = '', still=0
  let focus = 1, zoom = 1, flight = 0, powerFocus = 0, shake = 0, lastShotTick = -1
  let camMode: CameraMode = 'tele'
  function setCameraMode(mode: CameraMode) {
    camMode = mode
    cached = false
  }
  function magnify(direction: number) {
    zoom = clamp(zoom * Math.exp(Math.sign(direction)*.105),CAMERA.zoomMin,CAMERA.zoomMax)
  }
  const resets:(()=>void)[]=[]
  const skins=new Map<BufferGeometry,BufferGeometry>()
  function preparePlayer(player:Practice['players'][number],slot:number) {
    const index = models.findIndex(m => m.role === player.role)
    const model = models[index]!, asset = assets[index]!
    const body = clone(asset.scene)
    const slide = slidePose(body)
    const layer=poseLayer(body)
    const motion = createMotion(body, asset.animations, animations)
    celShade(body,model.outfit.shirtColor,player.team,slot===0 || slot===3,skins)
    const contact = shadow(1.55,1.01)
    const cast = shadow(2.25,1.27)
    cast.rotation.y = .64
    scene.add(body, contact, cast)
    let clip: ClipName | undefined
    resets.push(()=>{
      layer.reset()
      motion.stop()
      clip=undefined
    })
    const center = new Vector3()
    return (p: typeof player, dt: number, camera: PerspectiveCamera | OrthographicCamera) => {
      center.set(p.x,.9,p.z).project(camera)
      body.visible = Math.abs(center.x)<1.4 && Math.abs(center.y)<1.7 && center.z<1
      contact.visible = cast.visible = body.visible
      if (!body.visible) return
      layer.clear()
      const wind = !p.swing && p.charge && p.animation === 'idle'
      let drop = 0
      if (p.animation === 'dive' && !p.keeper) {
        if (clip !== 'dive') motion.stop()
        clip = 'dive'
        const weight = MathUtils.smoothstep(Math.min((34-p.recovery)/8,p.recovery/15),0,1)
        slide(weight)
        drop = (model.bodyType.legLength-.2)*weight*weight
      } else if (wind) {
        clip = undefined
        motion.pose('kick',Math.min(3,p.charge*8),dt)
      } else {
        const base=p.swing?'idle':p.animation
        if (base !== clip) {
          clip = base
          motion.play(clip,clip === 'kick' ? 11 : clip === 'pass' ? 8 : clip==='dive' ? 7 : undefined,true)
        }
        motion.advance(Math.min(dt,.085))
      }
      const lift=layer.sample(p,dt)
      const cut = p.burst && p.animation === 'sprint'
      const lean=cut ? -.27 : 0
      body.rotation.z+=(lean-body.rotation.z)*(dt ? 1-Math.exp(-21*dt) : 1)
      body.position.set(p.x,lift-drop,p.z)
      const face = p.swing ? p.swing.aim : p.facing
      const angle = Math.atan2(face.x,face.z) - (clip === 'idle' && !p.swing ? .41*face.x : 0)
      const diff = angle - body.rotation.y
      body.rotation.y += Math.atan2(Math.sin(diff),Math.cos(diff)) * (p.swing ? 1 : dt ? 1-Math.exp(-21*dt) : 1)
      contact.position.set(p.x,.025,p.z)
      cast.position.set(p.x+.43,.02,p.z-.32)
    }
  }
  const squad:ReturnType<typeof preparePlayer>[]=[]
  for(const [slot,player] of state.players.entries()) {
    squad.push(preparePlayer(player,slot))
    if (slot%2===1) await yieldToBrowser()
  }
  skins.clear()
  const ball = football(), contact = shadow(.82,.64)
  ball.scale.setScalar(BALL)
  scene.add(ball,contact)
  const ctx = overlay.getContext('2d')!
  const reduceMotion=matchMedia('(prefers-reduced-motion: reduce)')
  let drawKick = kickFX(ctx)
  let drawSkills=skillFX(ctx)
  let width = 0, height = 0, positionX = 0, positionZ = 0
  const marker = new Vector3()
  // Keep the selected name anchored when two or more players contest the ball.
  const labels=state.players.map(()=>({x:0,y:0,w:0}))
  const outlines:SkinnedMesh[]=[]
  scene.traverse(o=>{ if (o instanceof SkinnedMesh && o.parent instanceof SkinnedMesh) outlines.push(o) })
  let quality = budget[preset].start, elapsed = 0, frames = 0, stable = 0
  let warmup=.3
  function updateQuality() {
    for (const line of outlines) line.visible=quality>.55 && preset!=='fast'
    resize()
  }
  function setPreset(next:Quality) {
    preset=next
    quality=budget[next].start
    elapsed=frames=stable=0
    updateQuality()
  }
  function adapt(dt:number) {
    // Ignore intentional frame limits, tab changes and the initial shader compilation.
    if (preset==='high' || !dt || document.hidden) { elapsed = frames = stable = 0; return }
    if (warmup>0) { warmup-=dt; return }
    elapsed += dt
    frames++
    if (elapsed<.9 || frames<5) return
    const fps = frames/elapsed
    const before = quality
    stable = fps>55 ? stable+1 : 0
    if (fps<23) quality=Math.max(.48,quality-.27)
    else if (fps<48) quality = Math.max(Math.min(quality,.7),quality-(fps<33 ? .22 : .12))
    else if (stable>=6) { quality = Math.min(budget[preset].max,quality+.1); stable=0 }
    // Snap to whole percentages so 99.999... and 100 do not resize the same surface twice.
    quality = Math.round(quality*100)/100
    frames = elapsed = 0
    if (quality!==before) {
      // Keep the base skin and HUD. Skip the extra contour draw on slow GPUs.
      updateQuality()
    }
  }
  function resize() {
    width = Math.max(1, canvas.clientWidth)
    height = Math.max(1, canvas.clientHeight)
    const scale=pixelScales(width,height,devicePixelRatio,compact,preset,quality)
    // Updating pixelRatio and size separately used to resize the GPU twice.
    renderer.setDrawingBufferSize(width,height,scale.scene)
    scene.background=null
    cache.setSize(1,1)
    still=0
    cached = false
    const w=Math.floor(width*scale.hud),h=Math.floor(height*scale.hud)
    if(overlay.width!==w) overlay.width=w
    if(overlay.height!==h) overlay.height=h
    ctx.setTransform(scale.hud,0,0,scale.hud,0,0)
  }
  updateQuality()
  renderer.compile(scene,follow)
  await yieldToBrowser()
  // A seek may jump out of a swing or a goal. No trails, pose blending or net
  // oscillation from the previous time should carry over to the new position.
  function resetEffects() {
    for (const reset of resets) reset()
    drawKick=kickFX(ctx)
    drawSkills=skillFX(ctx)
    ripple(undefined,0,ball.position)
    if (state.impact && state.pause) ripple(state.impact,Math.max(0,2-state.pause/HZ),ball.position)
    cached=false
  }
  function render(dt: number, close: boolean, room?: {players:Pick<RoomState['players'][number],'slot'|'name'|'online'>[]},followBall=false,passAim?:Point,previewKind:Pass='pass') {
    renderer.info.reset()
    if (width !== canvas.clientWidth || height !== canvas.clientHeight) resize()
    const p = state.players[state.selected]!
    const b = state.ball
    const aspect = width/height
    const portrait = aspect < .96
    const cam = CAMERA.presets[camMode]
    if (follow.fov !== cam.fov) follow.fov = cam.fov
    const angle = MathUtils.degToRad(close ? cam.pitch : CAMERA.widePitch)
    const sine = Math.sin(angle)
    const camera = close ? follow : wide
    // A long strike temporarily follows the ball. Off-ball LAN players keep their own view.
    const kick = state.effect
    const ownShot = state.lastTouch === state.selected && kick && (state.ticks-kick.tick < 95 || state.pause>0)
    const airborne = b.y ?? 0
    const chase = followBall || !!state.pause || (!!ownShot && speed(b)>10)
    const ease = damping(CAMERA.framing,dt)
    flight += (Number(chase)-flight)*ease
    const powering = close && ((p.barState === 'charging' && p.barKind === 'power') || (p.swing?.kind === 'power' && p.windup > 0))
    powerFocus += (Number(powering) - powerFocus) * damping(8.5, dt)
    if (kick && kick.tick !== lastShotTick) {
      lastShotTick = kick.tick
      if (!reduceMotion.matches && (kick.kind === 'power' || kick.power > 34)) shake = 1
    }
    if (shake > 0) shake = Math.max(0, shake - dt * 4.5)
    const scale = zoom*(1+cam.sprintZoom*Math.min(1,speed(p)/8)+cam.shotZoom*flight+CAMERA.powerZoom*powerFocus)
    focus += (scale-focus)*ease
    const baseline=2*cam.distance*Math.tan(MathUtils.degToRad(cam.fov/2))
    const span = close ? Math.max(10.5,baseline*aspect)*focus
      : portrait ? 24 : Math.max(63, 29*aspect)
    const half = span/2
    const heightHalf = half/aspect
    const radius = close ? Math.max(.9,half*.42) : 0
    positionX=chaseAxis(positionX,p.x,b.x,b.vx,p.vx,close ? END-2 : Math.max(0,END+2.5-half),radius,flight,dt)
    positionZ=chaseAxis(positionZ,p.z,b.z,b.vz,p.vz,close ? SIDE-1.5 : Math.max(0,SIDE+2-heightHalf/sine),radius,flight,dt,close ? cam.zFollow : 1)
    const jitter = shake > 0 ? Math.sin(state.ticks * 2.1) * shake * .18 : 0
    if (close) {
      const range = heightHalf / Math.tan(MathUtils.degToRad(follow.fov/2))
      const y = .74+Math.min(.68,airborne*.27)*flight
      // Put the selected player's feet near mid-screen, clear of the lower HUD.
      const centerZ=positionZ+CAMERA.foreground*Math.min(1,focus)
      follow.aspect = aspect
      follow.position.set(positionX+jitter,y+range*sine+jitter*.5,centerZ+range*Math.cos(angle))
      follow.lookAt(positionX,y,centerZ)
    } else {
      wide.left = -half
      wide.right = half
      wide.top = heightHalf
      wide.bottom = -heightHalf
      wide.position.set(positionX,78*sine,positionZ+78*Math.cos(angle))
      wide.lookAt(positionX,0,positionZ)
    }
    camera.updateProjectionMatrix()
    camera.updateMatrixWorld()
    squad.forEach((draw,i) => draw(state.players[i]!,dt,camera))
    ball.position.set(b.x,BALL+airborne,b.z)
    const changing=ripple(state.impact,dt,ball.position)
    rotateBall(ball,b,dt)
    contact.position.set(ball.position.x,.024,b.z)
    contact.scale.set(.82+airborne*.14,1,.64+airborne*.13)
    const current = [close,positionX.toFixed(3),positionZ.toFixed(3),span.toFixed(3),camera.position.y.toFixed(3)].join('/')
    // Brief pauses during camera movement don't warrant a full-size target.
    still=changing || cachedView!==current ? 0 : still+1
    if (still<5) {
      cached = false
      cachedView = current
      scene.background = null
      renderer.setClearColor(0x85cdd8)
      renderer.render(backdrop,camera)
      renderer.autoClear = false
      renderer.clearDepth()
    } else if (!cached) {
      cache.setSize(canvas.width,canvas.height)
      renderer.setRenderTarget(cache)
      renderer.render(backdrop,camera)
      renderer.setRenderTarget(null)
      scene.background = cache.texture
      cached = true
    }
    renderer.render(scene,camera)
    queue.submitted()
    renderer.autoClear = true

    ctx.clearRect(0,0,width,height)
    function project(x: number, y: number, z: number) {
      marker.set(x,y,z).project(camera)
      return { x: (marker.x+1)*width/2, y: (1-marker.y)*height/2 }
    }
    const r = Math.max(12,width/span*(close ? .57 : .79))
    if (room) {
      ctx.save()
      ctx.font = '700 ' + (width < 980 ? 10 : 12) + 'px "Be Vietnam Pro", sans-serif'
      ctx.textAlign = 'center'
      ctx.textBaseline = 'middle'
      let used=0
      for (let i=0;i<state.players.length;i++) {
        const slot=i===0?state.selected:i===state.selected?0:i
        const player=state.players[slot]!
        const seat = room.players.find(member => member.slot === slot)
        if (!seat && width < 900) continue
        const selected = slot === state.selected
        const name = player.keeper ? 'TM · AI' : !seat ? 'Máy' : seat.online ? seat.name : 'Mất mạng'
        const point = project(player.x,2.18,player.z)
        const w = Math.min(117,ctx.measureText(name).width+18)
        let y = point.y - (selected ? (state.charge || player.barFeedback ? 44 : 26) : 10)
        const x = Math.max(w/2, Math.min(width-w/2,point.x))
        if (point.x < 0 || point.x > width || point.y < 0 || point.y > height) continue
        y=Math.max(11,y)
        // Stack labels above nearby names. Restart on each move for a cluster of three.
        for (let j=0;j<used;j++) {
          const other=labels[j]!
          if (Math.abs(x-other.x)<(w+other.w)/2+3 && Math.abs(y-other.y)<21) {
            y=other.y-22
            j=-1
          }
        }
        if (y<10) continue
        const label=labels[used++]!
        label.x=x
        label.y=y
        label.w=w
        ctx.fillStyle = selected ? '#ffdf36' : player.team ? '#103b83ec' : '#9a2025ed'
        ctx.beginPath()
        ctx.roundRect(x-w/2,y-10,w,19,5)
        ctx.fill()
        ctx.fillStyle = selected ? '#10243b' : '#fff'
        ctx.fillText(name,x,y,w-10)
      }
      ctx.restore()
    }
    const receiver=kick?.receiver
    const active=ASSIST.enabled && ASSIST.marker && receiver && kick.team===p.team && state.ticks<=receiver.until ? receiver : undefined
    const preview=!active && passAim ? passPreview(state,state.selected,passAim,!room,previewKind) : undefined
    const target=active ?? preview
    if (target) {
      const mate=state.players[target.slot]!
      const at=project(mate.x,.02,mate.z)
      ctx.save()
      ctx.strokeStyle=ctx.shadowColor=target.blocked?'#ff6939':'#54ffda'
      ctx.shadowBlur=active?6:4
      ctx.lineWidth=active?3:2.5
      if (!active) ctx.setLineDash([7,5])
      const k=active?1.22:1.16
      ctx.beginPath()
      ctx.ellipse(at.x,at.y,r*k,r*sine*k,0,0,2*Math.PI)
      ctx.stroke()
      ctx.restore()
    }
    if (state.pressMate!==undefined && state.players[state.pressMate]) {
      const mate=state.players[state.pressMate]!
      const at=project(mate.x,.02,mate.z)
      ctx.save()
      ctx.strokeStyle='#7cd8ff'
      ctx.lineWidth=2
      ctx.setLineDash([5,4])
      ctx.beginPath()
      ctx.ellipse(at.x,at.y,r*1.12,r*sine*1.12,0,0,2*Math.PI)
      ctx.stroke()
      ctx.restore()
    }
    const foot = project(p.x,0,p.z)
    const head = project(p.x,close ? 2.02 : 2.27,p.z)
    ctx.save()
    ctx.shadowColor = '#001724ad'
    ctx.shadowBlur = 3
    ctx.lineWidth = 2.5
    ctx.strokeStyle = ctx.fillStyle = '#ffdf36'
    ctx.beginPath()
    ctx.ellipse(foot.x,foot.y,r,r*sine,0,p.animation==='dive' ? -.57 : 0,
      p.animation==='dive' ? Math.PI+.57 : Math.PI*2)
    ctx.stroke()
    ctx.beginPath()
    ctx.moveTo(head.x-8,head.y-11)
    ctx.lineTo(head.x+8,head.y-11)
    ctx.lineTo(head.x,head.y)
    ctx.fill()
    if (POWER_BAR.enabled) {
      const charging = p.barState === 'charging' && p.charge >= POWER_BAR.showThreshold && !!p.barKind
      const showingFeedback = !charging && p.barFeedback > 0 && !!p.barKind
      if (charging || showingFeedback) {
        const g = clamp(charging ? p.barValue : p.barReleasedValue, 0, 1)
        const grade = p.timedGrade
        const isPass = isPassBarKind(p.barKind) || p.barKind === 'keeperThrow' || p.barKind === 'keeperPunt'
        const blink = showingFeedback && (grade === 'green' || (!grade && !isPass && p.barZone === 'sweet')) && Math.floor(p.barFeedback / 3) % 2 === 0
        const hudMode = POWER_BAR.position === 'hud'
        const anchor = state.heldBy >= 0 && state.players[state.heldBy]!.team === p.team
          ? project(state.players[state.heldBy]!.x, close ? 2.02 : 2.27, state.players[state.heldBy]!.z)
          : head
        const bw = hudMode ? 128 : 80, bh = hudMode ? 12 : 10
        const bx = hudMode ? 18 : anchor.x - bw / 2
        const by = hudMode ? height - 74 : anchor.y - 28
        ctx.fillStyle = grade === 'green' ? '#4eff8a' : grade === 'red' ? '#ff4444' : blink ? '#e8ff9c' : '#061727'
        ctx.beginPath()
        ctx.roundRect(bx - 2, by - 2, bw + 4, bh + 4, 4)
        ctx.fill()
        // FCO 4-bar track background + smooth fill (cyan-green for pass/cross, green-gold-red for shots).
        ctx.fillStyle = '#0c2438'
        ctx.fillRect(bx, by, bw, bh)
        const grad = ctx.createLinearGradient(bx, 0, bx + bw, 0)
        if (isPass) {
          grad.addColorStop(0, '#3be0c9')
          grad.addColorStop(.55, '#52ea8a')
          grad.addColorStop(.82, '#f7d136')
          grad.addColorStop(1, '#ff8636')
        } else {
          grad.addColorStop(0, '#3ce66e')
          grad.addColorStop(.52, '#f7d136')
          grad.addColorStop(.78, '#ff8d29')
          grad.addColorStop(1, '#e62e36')
        }
        ctx.fillStyle = grade === 'green' ? '#52ff88' : grade === 'red' ? '#ff4242' : grad
        ctx.fillRect(bx, by, bw * g, bh)
        // Three segment ticks dividing the gauge into 4 FCO power bars.
        ctx.fillStyle = '#061727dd'
        for (const div of [.25, .5, .75]) ctx.fillRect(bx + bw * div - .6, by, 1.2, bh)
        // Leading edge cap.
        const nx = bx + bw * g
        ctx.fillStyle = '#ffffff'
        ctx.fillRect(nx - 1.5, by - 2, 3, bh + 4)
        const lx = bx + bw / 2
        if (showingFeedback && (grade === 'green' || grade === 'red')) {
          ctx.font = '800 10px "Be Vietnam Pro", sans-serif'
          ctx.textAlign = 'center'
          ctx.fillStyle = grade === 'green' ? '#6dff9b' : '#ff6b6b'
          ctx.fillText(grade === 'green' ? 'GREEN!' : 'TRỄ!', lx, by - 6)
        } else if (showingFeedback && !isPass && p.barZone === 'high') {
          ctx.font = '800 10px "Be Vietnam Pro", sans-serif'
          ctx.textAlign = 'center'
          ctx.fillStyle = '#ff7b6b'
          ctx.fillText('QUÁ LỰC', lx, by - 6)
        }
      }
    } else if (state.charge) {
      ctx.fillStyle = '#061727'
      ctx.fillRect(head.x-30,head.y-22,60,7)
      ctx.fillStyle = state.charge >= 1.28 ? '#ff7141' : '#ffdf36'
      ctx.fillRect(head.x-29,head.y-21,58*state.charge/1.3,5)
    }
    ctx.restore()
    // Short exposure streak sampled from the same right toe track as the impulse.
    if (!reduceMotion.matches) for (const player of state.players) {
      const a=player.swing
      if (!a || a.kind!=='power' || Math.abs(a.frame-timings.power.contact)>6) continue
      ctx.save()
      ctx.lineCap='round'
      for (let n=4;n>=0;n--) {
        const tip=anchorAt(player.role,{...a,frame:a.frame-n})
        const q=project(player.x+a.aim.x*tip.z+a.aim.z*tip.x,tip.y,player.z+a.aim.z*tip.z-a.aim.x*tip.x)
        if (n!==4) {
          ctx.lineWidth=(1-n/5)*r*.29
          ctx.strokeStyle='rgba(229,179,255,'+(.55-n*.13)+')'
          ctx.lineTo(q.x,q.y); ctx.stroke()
        }
        ctx.beginPath();ctx.moveTo(q.x,q.y)
      }
      ctx.restore()
    }
    drawSkills(state,project,width/span)
    drawKick(state,project,width/span)
    const at=project(ball.position.x,ball.position.y,ball.position.z)
    const br=Math.abs(project(ball.position.x+BALL,ball.position.y,b.z).x-at.x)
    const crowded=state.players.some(actor=>{
      if (actor.z<b.z-.12 || actor.z>b.z+3.5) return false
      const base=project(actor.x,0,actor.z)
      return Math.abs(base.x-at.x)<br*2.5 && at.y<=base.y+br && at.y>=project(actor.x,2,actor.z).y-br
    })
    if (crowded || Math.abs(b.x)>END-.85 || b.z>SIDE-.95) traceBall(ctx,at,br)
    if (close || portrait) {
      const w = Math.min(154,width*.31), h = w*.5
      ctx.save()
      ctx.translate(width-w-14, width <= 680 ? 107 : height < 460 ? 64 : 85)
      ctx.fillStyle = '#001c26a8'
      ctx.strokeStyle = '#fff9'
      ctx.lineWidth = 1
      ctx.fillRect(0,0,w,h)
      ctx.strokeRect(0,0,w,h)
      ctx.strokeRect(0,0,w/2,h)
      ctx.strokeRect(0,h*.22,w*.126,h*.56)
      ctx.strokeRect(w*.874,h*.22,w*.126,h*.56)
      ctx.beginPath()
      ctx.arc(w/2,h/2,w*.083,0,Math.PI*2)
      ctx.stroke()
      for (const [i,obj] of [...state.players,b].entries()) {
        ctx.fillStyle = obj === b ? '#fff' : state.selected === i ? '#ffdf36' : state.players[i]!.team===0 ? '#ff5446' : '#57baff'
        ctx.beginPath()
        ctx.arc(w*(.5+obj.x/(2*END)),h*(.5+obj.z/(2*SIDE)),obj === b ? 2.6 : 3.5,0,Math.PI*2)
        ctx.fill()
      }
      ctx.restore()
    }
  }
  function dispose() {
    queue.dispose()
    cache.dispose()
    scene.add(stadium)
    const released=new Set<object>()
    function release(resource?:{dispose():void}) {
      if(!resource || released.has(resource)) return
      released.add(resource)
      resource.dispose()
    }
    scene.traverse(object => {
      if (!(object instanceof Mesh)) return
      release(object.geometry)
      for (const material of Array.isArray(object.material) ? object.material : [object.material]) {
        release(material.map)
        release(material)
      }
      if (object instanceof SkinnedMesh) release(object.skeleton)
      if (object instanceof InstancedMesh) release(object)
    })
    renderer.dispose()
    renderer.forceContextLoss()
  }
  return { render, resetEffects, models, dispose, magnify, adapt, setPreset, setCameraMode, canRender:queue.ready,
    memory:renderer.info.memory,
    get percent(){return Math.round(quality*100)},
    get calls(){return renderer.info.render.calls} }
}
