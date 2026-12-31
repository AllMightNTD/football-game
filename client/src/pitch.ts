import { skillFX } from './skillFX.ts'
import { netMotion } from './net.ts'
import {
  BufferAttribute, DirectionalLight, HemisphereLight, InstancedMesh, MathUtils, Mesh, PerspectiveCamera, SkinnedMesh,
  OrthographicCamera, Scene, Vector3, WebGLRenderer, WebGLRenderTarget,
} from 'three'
import { DRACOLoader } from 'three/examples/jsm/loaders/DRACOLoader.js'
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js'
import { clone } from 'three/examples/jsm/utils/SkeletonUtils.js'
import { type CharacterCatalog, type ClipName } from '../../shared/character.ts'
import { BALL, END, SIDE, clamp, speed } from '../../shared/physics.ts'
import type { Practice } from '../../shared/training.ts'
import type { RoomState } from '../../shared/protocol.ts'
import { kickFX } from './kickFX.ts'
import { slidePose } from './rig.ts'
import { celShade } from './toon.ts'
import { football } from './ball.ts'
import { createMotion } from './motion.ts'
import { scenery, shadow } from './arena.ts'

export async function pitchView(canvas: HTMLCanvasElement, overlay: HTMLCanvasElement, state: Practice) {
  const compact = matchMedia('(pointer: coarse)').matches
  const light = compact || devicePixelRatio < 1
  const context = canvas.getContext('webgl2', {
    antialias: !light, alpha:false, powerPreference:compact ? 'default' : 'high-performance',
  })
  if (!context) throw Error('Cần bật WebGL 2 để hiển thị sân 3D.')
  const renderer = new WebGLRenderer({ canvas, context })
  const scene = new Scene()
  const wide = new OrthographicCamera(-1,1,1,-1,.1,160)
  const follow = new PerspectiveCamera(27,1,.15,125)
  const sun = new DirectionalLight(0xffecd4,2.05)
  sun.position.set(-10,19,8)
  scene.add(sun, new HemisphereLight(0xfffbef,0xb5ceeb,1.58))
  const decoder = new DRACOLoader().setDecoderPath('/draco/').setWorkerLimit(2)
  const loader = new GLTFLoader().setDRACOLoader(decoder)
  const response = await fetch('/models/catalog.json')
  if (!response.ok) throw Error('Chưa có bộ mẫu cầu thủ. Kiểm tra Blender trên máy chủ.')
  const { models, animations }: CharacterCatalog = await response.json()
  const [field, assets] = await Promise.all([
    loader.loadAsync('/models/hanoi.glb'),
    Promise.all(models.map(m => loader.loadAsync('/models/' + m.role + '.glb?v=' + m.sha256))),
    document.fonts.load('900 24px "Be Vietnam Pro"'),
  ]).finally(() => decoder.dispose())
  const stadium = scenery(field.scene,light)
  const goals=stadium.getObjectByName('Goals') as Mesh
  const threads=goals.geometry.getAttribute('position')
  if (!(threads instanceof BufferAttribute)) throw Error('Dữ liệu lưới không tương thích')
  const ripple=netMotion(threads,matchMedia('(prefers-reduced-motion: reduce)').matches)
  const backdrop = new Scene()
  backdrop.add(stadium,sun.clone(),new HemisphereLight(0xfffbef,0xb5ceeb,1.58))
  // Reuse the stadium whenever the camera settles, also in the close-up view.
  const cache = new WebGLRenderTarget(1,1,{samples:light ? 0 : 2})
  let cached = false, cachedView = ''
  let focus = 1, zoom = 1, flight = 0
  function magnify(direction: number) {
    zoom = clamp(zoom * Math.exp(Math.sign(direction)*.105),.65,1.65)
  }
  const squad = state.players.map((player,slot) => {
    const index = models.findIndex(m => m.role === player.role)
    const model = models[index]!, asset = assets[index]!
    const body = clone(asset.scene)
    const slide = slidePose(body)
    const motion = createMotion(body, asset.animations, animations)
    celShade(body,model.outfit.shirtColor,player.team,slot===0 || slot===3)
    const contact = shadow(1.55,1.01)
    const cast = shadow(2.25,1.27)
    cast.rotation.y = .64
    scene.add(body, contact, cast)
    let clip: ClipName | undefined
    const center = new Vector3()
    return (p: typeof player, dt: number, camera: PerspectiveCamera | OrthographicCamera) => {
      center.set(p.x,.9,p.z).project(camera)
      body.visible = Math.abs(center.x)<1.4 && Math.abs(center.y)<1.7 && center.z<1
      contact.visible = cast.visible = body.visible
      if (!body.visible) return
      const wind = p.charge && p.animation === 'idle'
      let drop = 0
      if (p.animation === 'dive' && !p.keeper) {
        if (clip !== 'dive') motion.stop()
        clip = 'dive'
        const weight = MathUtils.smoothstep(Math.min((34-p.recovery)/8,p.recovery/15),0,1)
        slide(weight)
        drop = (model.bodyType.legLength-.2)*weight*weight
      } else if (p.windup || wind) {
        clip = undefined
        motion.pose('kick',p.windup ? 3+6*p.charge/1.3 : Math.min(7,p.charge*20),dt)
      } else {
        if (p.animation !== clip) {
          clip = p.animation
          motion.play(clip,clip === 'kick' ? 11 : clip === 'pass' ? 8 : clip==='dive' ? 7 : undefined,true)
        }
        motion.advance(Math.min(dt,.085))
      }
      const cut = p.burst && p.animation === 'sprint'
      const lean=cut ? -.27 : p.windup ? .16*p.charge/1.3 : 0
      body.rotation.z+=(lean-body.rotation.z)*(dt ? 1-Math.exp(-21*dt) : 1)
      body.position.set(p.x,-drop,p.z)
      const angle = Math.atan2(p.facing.x,p.facing.z) - (clip === 'idle' ? .41*p.facing.x : 0)
      const diff = angle - body.rotation.y
      body.rotation.y += Math.atan2(Math.sin(diff),Math.cos(diff)) * (dt ? 1-Math.exp(-21*dt) : 1)
      contact.position.set(p.x,.025,p.z)
      cast.position.set(p.x+.43,.02,p.z-.32)
    }
  })
  const ball = football(), contact = shadow(.82,.64)
  ball.scale.setScalar(BALL)
  scene.add(ball,contact)
  const ctx = overlay.getContext('2d')!
  const drawKick = kickFX(ctx)
  const drawSkills=skillFX(ctx)
  let width = 0, height = 0, positionX = 0, positionZ = 0
  const marker = new Vector3()
  const axis = new Vector3()
  const outlines:SkinnedMesh[]=[]
  scene.traverse(o=>{ if (o instanceof SkinnedMesh && o.parent instanceof SkinnedMesh) outlines.push(o) })
  let quality = 1, elapsed = 0, frames = 0, stable = 0
  function adapt(dt:number) {
    // Ignore intentional frame limits, tab changes and the initial shader compilation.
    if (!dt || document.hidden) { elapsed = frames = stable = 0; return }
    elapsed += dt
    frames++
    if (elapsed<.95 || frames<5) return
    const fps = frames/elapsed
    const before = quality
    stable = fps>55 ? stable+1 : 0
    if (fps<14) quality=Math.max(.48,quality-.27)
    else if (fps<38) quality = Math.max(Math.min(quality,.7),quality-(fps<22 ? .3 : .15))
    else if (stable>=4) { quality = Math.min(1,quality+.15); stable=0 }
    frames = elapsed = 0
    if (quality!==before) {
      // Keep the base skin and HUD. Skip the extra contour draw on slow GPUs.
      for (const line of outlines) line.visible=quality>.55
      resize()
    }
  }
  function resize() {
    width = Math.max(1, canvas.clientWidth)
    height = Math.max(1, canvas.clientHeight)
    const scale = Math.min(devicePixelRatio,compact ? 1.25 : 1.65,Math.sqrt(3_600_000/(width*height)))
    // Only the 3D drawing buffer changes resolution. HUD text and effects stay sharp.
    renderer.setPixelRatio(scale*quality)
    renderer.setSize(width,height,false)
    cached = false
    cache.samples = !light && quality===1 ? 2 : 0
    overlay.width = width * scale
    overlay.height = height * scale
    ctx.setTransform(scale,0,0,scale,0,0)
  }
  resize()
  function render(dt: number, close: boolean, room?: RoomState) {
    if (width !== canvas.clientWidth || height !== canvas.clientHeight) resize()
    const p = state.players[state.selected]!
    const b = state.ball
    const aspect = width/height
    const portrait = aspect < .96
    const angle = MathUtils.degToRad(close ? 28 : 49)
    const sine = Math.sin(angle)
    const camera = close ? follow : wide
    // A long strike temporarily follows the ball. Off-ball LAN players keep their own view.
    const kick = state.effect
    const ownShot = state.lastTouch === state.selected && kick && (state.ticks-kick.tick < 95 || state.pause>0)
    const airborne = b.y ?? 0
    const chase = !!state.pause || (!!ownShot && speed(b)>10)
    const ease = dt ? 1-Math.exp(-7*dt) : 1
    flight += (Number(chase)-flight)*ease
    const scale = zoom*(1+.12*Math.min(1,speed(p)/8)+.22*flight)
    focus += (scale-focus)*ease
    const span = close ? Math.max(8.4,Math.min(18,8.3*aspect))*focus
      : portrait ? 17.5 : Math.max(46.5, 21.2*aspect)
    const half = span/2
    const heightHalf = half/aspect
    const radius = close ? Math.max(.7,half*.45) : 0
    const ahead = (pos: number, player: number, ball: number, v: number, runner: number, limit: number) => {
      const local = player + clamp((ball-player)*.42+runner*.15,-radius,radius)
      const target = clamp(local+(ball+v*.116-local)*flight,-limit,limit)
      const pan = dt ? 1-Math.exp(-11*dt) : 1
      return pos + (target-pos)*pan
    }
    positionX = ahead(positionX,p.x,b.x,b.vx,p.vx,close ? END-1 : Math.max(0,END+2.15-half))
    positionZ = ahead(positionZ,p.z,b.z,b.vz,p.vz,close ? SIDE-1.12 : Math.max(0,SIDE+1.7-heightHalf/sine))
    if (close) {
      const range = heightHalf / Math.tan(MathUtils.degToRad(follow.fov/2))
      const y = .74+Math.min(.68,airborne*.27)*flight
      follow.aspect = aspect
      follow.position.set(positionX,y+range*sine,positionZ+range*Math.cos(angle))
      follow.lookAt(positionX,y,positionZ)
    } else {
      wide.left = -half
      wide.right = half
      wide.top = heightHalf
      wide.bottom = -heightHalf
      wide.position.set(positionX,64*sine,positionZ+64*Math.cos(angle))
      wide.lookAt(positionX,0,positionZ)
    }
    camera.updateProjectionMatrix()
    camera.updateMatrixWorld()
    squad.forEach((draw,i) => draw(state.players[i]!,dt,camera))
    ball.position.set(b.x,BALL+airborne,b.z)
    const changing=ripple(state.impact,dt,ball.position)
    if (speed(b)) ball.rotateOnWorldAxis(axis.set(b.vz,0,-b.vx).normalize(),speed(b)*dt/BALL)
    contact.position.set(ball.position.x,.024,b.z)
    contact.scale.set(.82+airborne*.14,1,.64+airborne*.13)
    const current = [close,positionX.toFixed(3),positionZ.toFixed(3),span.toFixed(3),camera.position.y.toFixed(3)].join('/')
    // Draw directly while panning. Only resolve an extra multisampled texture once still.
    if (changing || cachedView !== current) {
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
      for (const [slot, player] of state.players.entries()) {
        const seat = room.players.find(member => member.slot === slot)
        if (!seat && width < 900) continue
        const selected = slot === state.selected
        const name = player.keeper ? 'TM · AI' : !seat ? 'Máy' : seat.online ? seat.name : 'Mất mạng'
        const point = project(player.x,2.18,player.z)
        const w = Math.min(117,ctx.measureText(name).width+18)
        const y = point.y - (selected ? (state.charge ? 38 : 26) : 10)
        const x = Math.max(w/2, Math.min(width-w/2,point.x))
        if (point.x < 0 || point.x > width) continue
        ctx.fillStyle = selected ? '#ffdf36' : player.team ? '#103b83ec' : '#9a2025ed'
        ctx.beginPath()
        ctx.roundRect(x-w/2,y-10,w,19,5)
        ctx.fill()
        ctx.fillStyle = selected ? '#10243b' : '#fff'
        ctx.fillText(name,x,y,w-10)
      }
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
    if (state.charge) {
      ctx.fillStyle = '#061727'
      ctx.fillRect(head.x-30,head.y-22,60,7)
      ctx.fillStyle = state.charge >= 1.28 ? '#ff7141' : '#ffdf36'
      ctx.fillRect(head.x-29,head.y-21,58*state.charge/1.3,5)
    }
    ctx.restore()
    drawSkills(state,project,width/span)
    drawKick(state,project,width/span)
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
    cache.dispose()
    scene.add(stadium)
    scene.traverse(object => {
      if (!(object instanceof Mesh)) return
      object.geometry.dispose()
      for (const material of Array.isArray(object.material) ? object.material : [object.material]) {
        material.map?.dispose()
        material.dispose()
      }
      if (object instanceof SkinnedMesh) object.skeleton.dispose()
      if (object instanceof InstancedMesh) object.dispose()
    })
    renderer.dispose()
    renderer.forceContextLoss()
  }
  return { render, models, dispose, magnify, adapt }
}
