import {
  BoxGeometry, BufferAttribute, type BufferGeometry, CanvasTexture, CylinderGeometry, DoubleSide, Group,
  Mesh, MeshBasicMaterial, MeshStandardMaterial, PlaneGeometry, RepeatWrapping, SRGBColorSpace,
  TextureLoader, type Texture,
} from 'three'
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js'
import { END, MOUTH, SIDE, pitch } from '../../shared/physics.ts'
import standard from './turf-2048.webp'
import detailed from './turf-4096.webp'

function paint(width: number, height: number, draw: (ctx: CanvasRenderingContext2D) => void) {
  const canvas = document.createElement('canvas')
  canvas.width = width
  canvas.height = height
  draw(canvas.getContext('2d')!)
  const map = new CanvasTexture(canvas)
  map.colorSpace = SRGBColorSpace
  map.anisotropy = 4
  return map
}

export async function loadTurf(high: boolean) {
  const map = await new TextureLoader().loadAsync(high ? detailed : standard)
  map.colorSpace = SRGBColorSpace
  map.anisotropy = high ? 4 : 2
  return map
}

const shade = paint(64, 64, ctx => {
  const g = ctx.createRadialGradient(32, 32, 1, 32, 32, 32)
  g.addColorStop(0, '#00081290')
  g.addColorStop(.52, '#020b1644')
  g.addColorStop(1, '#020b1600')
  ctx.fillStyle = g
  ctx.fillRect(0, 0, 64, 64)
})
const shadowMat = new MeshBasicMaterial({ map: shade, transparent: true, depthWrite: false })
const plane = new PlaneGeometry(1, 1).rotateX(-Math.PI / 2)

export function shadow(width: number, depth: number) {
  const obj = new Mesh(plane, shadowMat)
  obj.scale.set(width, 1, depth)
  obj.position.y = .018
  return obj
}

function box(w: number, h: number, d: number, x: number, y: number, z: number): BufferGeometry {
  return new BoxGeometry(w, h, d).translate(x, y, z)
}

/** Procedural alpha-mapped diamond twine net texture (1×1 tile = ~0.16m mesh cell). */
function netTexture() {
  const map = paint(64, 64, ctx => {
    ctx.clearRect(0, 0, 64, 64)
    ctx.strokeStyle = 'rgba(241, 246, 252, 0.92)'
    ctx.lineWidth = 4.2
    ctx.lineCap = 'square'
    ctx.beginPath()
    // Crisp diamond stadium net cords
    ctx.moveTo(32, 0); ctx.lineTo(64, 32); ctx.lineTo(32, 64); ctx.lineTo(0, 32); ctx.closePath()
    ctx.stroke()
    // Small twine knots at intersections
    ctx.fillStyle = '#ffffff'
    for (const [x, y] of [[32, 0], [64, 32], [32, 64], [0, 32]] as const) {
      ctx.beginPath()
      ctx.arc(x, y, 3.2, 0, Math.PI * 2)
      ctx.fill()
    }
  })
  map.wrapS = RepeatWrapping
  map.wrapT = RepeatWrapping
  return map
}

/** Procedural dark broadcast FC ONLINE · VOLTA LIVE perimeter LED board texture. */
function ledBannerTexture() {
  const map = paint(1024, 96, ctx => {
    ctx.fillStyle = '#0a0f18'
    ctx.fillRect(0, 0, 1024, 96)
    // Subtle top & bottom accent rails
    ctx.fillStyle = '#c8ff2e'
    ctx.fillRect(0, 0, 1024, 6)
    ctx.fillStyle = '#1b2638'
    ctx.fillRect(0, 90, 1024, 6)
    // Faint vertical LED module seams
    ctx.fillStyle = 'rgba(255,255,255,0.035)'
    for (let x = 0; x < 1024; x += 64) ctx.fillRect(x, 6, 2, 84)

    ctx.textBaseline = 'middle'
    ctx.textAlign = 'center'
    const segments = [
      { x: 170, main: 'FC ONLINE', sub: '', color: '#f8fafc' },
      { x: 512, main: 'VOLTA LIVE', sub: '5V5', color: '#c8ff2e' },
      { x: 854, main: 'STREET ARENA', sub: '', color: '#e2e8f0' },
    ]
    for (const seg of segments) {
      ctx.font = '900 34px "Be Vietnam Pro", system-ui, sans-serif'
      ctx.fillStyle = seg.color
      ctx.fillText(seg.main, seg.x - (seg.sub ? 26 : 0), 50)
      if (seg.sub) {
        ctx.fillStyle = '#c8ff2e'
        ctx.fillRect(seg.x + 88, 32, 54, 32)
        ctx.font = '900 20px "Be Vietnam Pro", system-ui, sans-serif'
        ctx.fillStyle = '#0a0f18'
        ctx.fillText(seg.sub, seg.x + 115, 49)
      }
    }
    // Crisp divider diamonds
    ctx.fillStyle = '#38bdf8'
    for (const dx of [336, 688]) {
      ctx.save()
      ctx.translate(dx, 50)
      ctx.rotate(Math.PI / 4)
      ctx.fillRect(-5, -5, 10, 10)
      ctx.restore()
    }
  })
  map.wrapS = RepeatWrapping
  map.wrapT = RepeatWrapping
  return map
}

function scalePlaneUV(geom: BufferGeometry, repeatU: number, repeatV: number) {
  const uv = geom.getAttribute('uv') as BufferAttribute
  for (let i = 0; i < uv.count; i++) {
    uv.setXY(i, uv.getX(i) * repeatU, uv.getY(i) * repeatV)
  }
  return geom
}

/** Build a batched procedural FC Online 4 Volta Live street cage matching pitch dimensions exactly. */
export function buildVoltaCage(turf: Texture) {
  const arena = new Group()

  const apron = new Mesh(
    new PlaneGeometry(pitch.length + 38, pitch.width + 32).rotateX(-Math.PI / 2),
    new MeshStandardMaterial({ color: 0x131923, roughness: .90, metalness: .06 }),
  )
  apron.position.y = -.015
  arena.add(apron)

  const court = new Mesh(
    new PlaneGeometry(pitch.length, pitch.width).rotateX(-Math.PI / 2),
    new MeshStandardMaterial({ map: turf, roughness: .84, metalness: .02 }),
  )
  court.name = 'Court'
  arena.add(court)

  const boardH = .95
  const glassH = pitch.wallHeight - boardH
  const thick = .14

  const boards: BufferGeometry[] = []
  const trims: BufferGeometry[] = []
  const posts: BufferGeometry[] = []
  const farGlass: BufferGeometry[] = []
  const frames: BufferGeometry[] = []
  const lamps: BufferGeometry[] = []
  const ledPanels: BufferGeometry[] = []

  // Side walls (far full height, near lowered for unobstructed broadcast camera)
  for (const sign of [-1, 1] as const) {
    const z = sign * (SIDE + thick / 2)
    const isNear = sign > 0
    const h = isNear ? .38 : boardH
    boards.push(box(pitch.length + thick * 2, h, thick, 0, h / 2, z))
    if (!isNear) {
      trims.push(box(pitch.length, .045, thick + .02, 0, boardH - .03, z))
      farGlass.push(box(pitch.length, glassH, .04, 0, boardH + glassH / 2, sign * (SIDE + .04)))
      posts.push(box(pitch.length + thick * 2, .06, .08, 0, pitch.wallHeight, z))
      for (let x = -END; x <= END; x += 4) {
        posts.push(box(.08, pitch.wallHeight, .09, x, pitch.wallHeight / 2, z))
      }
      // Continuous broadcast LED banner across inner face of far kickboard
      const farLed = scalePlaneUV(new PlaneGeometry(pitch.length - .2, boardH - .08), 4, 1)
      farLed.translate(0, boardH / 2, -SIDE + .012)
      ledPanels.push(farLed)
    }
  }

  // Near glass panel kept separate with ultra-low opacity for clean broadcast view
  const nearGlass = new Mesh(
    box(pitch.length, 1.1, .04, 0, .38 + .55, SIDE + .04),
    new MeshStandardMaterial({
      color: 0x94b8d8, roughness: .22, metalness: .1, transparent: true, opacity: .05, depthWrite: false, side: DoubleSide,
    }),
  )
  arena.add(nearGlass)

  // End walls around goal mouths + LED wing panels
  const wingLen = SIDE - MOUTH
  for (const sign of [-1, 1] as const) {
    const x = sign * (END + thick / 2)
    for (const zSign of [-1, 1] as const) {
      const centerZ = zSign * (MOUTH + wingLen / 2)
      boards.push(box(thick, boardH, wingLen, x, boardH / 2, centerZ))
      trims.push(box(thick + .02, .045, wingLen, x, boardH - .03, centerZ))
      farGlass.push(box(.04, glassH, wingLen, sign * (END + .04), boardH + glassH / 2, centerZ))
      posts.push(box(.08, .06, wingLen, x, pitch.wallHeight, centerZ))
      for (let z = MOUTH + 2; z <= SIDE; z += 4) {
        posts.push(box(.09, pitch.wallHeight, .08, x, pitch.wallHeight / 2, zSign * z))
      }
      const endLed = scalePlaneUV(new PlaneGeometry(wingLen - .2, boardH - .08), 1, 1)
      endLed.rotateY(sign > 0 ? -Math.PI / 2 : Math.PI / 2)
      endLed.translate(sign * (END - .012), boardH / 2, centerZ)
      ledPanels.push(endLed)
    }
    const aboveGoalH = Math.max(.15, pitch.wallHeight - pitch.goalHeight)
    farGlass.push(box(.04, aboveGoalH, pitch.goalWidth, sign * (END + .04), pitch.goalHeight + aboveGoalH / 2, 0))
  }

  // Dark street-arena outer surround terraces behind far & end walls (batched, zero extra draw calls)
  boards.push(box(pitch.length + 14, 3.6, .6, 0, 1.8, -SIDE - 5.2))
  posts.push(box(pitch.length + 14, .16, .7, 0, 3.65, -SIDE - 5.2))
  for (const sign of [-1, 1] as const) {
    boards.push(box(.6, 3.6, pitch.width + 10, sign * (END + 6.2), 1.8, 0))
    posts.push(box(.7, .16, pitch.width + 10, sign * (END + 6.2), 3.65, 0))
  }

  // White steel goal frames + rear stanchions
  for (const sign of [-1, 1] as const) {
    for (const zSign of [-1, 1] as const) {
      frames.push(new CylinderGeometry(pitch.post, pitch.post, pitch.goalHeight, 12).translate(sign * END, pitch.goalHeight / 2, zSign * MOUTH))
      posts.push(new CylinderGeometry(pitch.post * .62, pitch.post * .62, pitch.depth, 8).rotateZ(Math.PI / 2).translate(sign * (END + pitch.depth / 2), pitch.goalHeight, zSign * MOUTH))
      posts.push(new CylinderGeometry(pitch.post * .62, pitch.post * .62, pitch.depth, 8).rotateZ(Math.PI / 2).translate(sign * (END + pitch.depth / 2), .05, zSign * MOUTH))
      posts.push(new CylinderGeometry(pitch.post * .55, pitch.post * .55, pitch.goalHeight, 8).translate(sign * (END + pitch.depth), pitch.goalHeight / 2, zSign * MOUTH))
    }
    frames.push(new CylinderGeometry(pitch.post, pitch.post, pitch.goalWidth + pitch.post * 2, 12).rotateX(Math.PI / 2).translate(sign * END, pitch.goalHeight, 0))
  }

  // Stadium floodlight towers at the four outer corners
  for (const xSign of [-1, 1] as const) {
    for (const zSign of [-1, 1] as const) {
      const px = xSign * (END + 3.6), pz = zSign * (SIDE + 3.6)
      posts.push(new CylinderGeometry(.14, .18, 11.5, 8).translate(px, 5.75, pz))
      lamps.push(box(1.8, .44, .38, px, 11.5, pz))
    }
  }

  arena.add(
    new Mesh(mergeGeometries(boards)!, new MeshStandardMaterial({ color: 0x151c27, roughness: .74, metalness: .16 })),
    new Mesh(mergeGeometries(trims)!, new MeshStandardMaterial({ color: 0xc8ff2e, roughness: .42, metalness: .1 })),
    new Mesh(mergeGeometries(posts)!, new MeshStandardMaterial({ color: 0x263244, roughness: .50, metalness: .45 })),
    new Mesh(mergeGeometries(frames)!, new MeshStandardMaterial({ color: 0xf6f9fc, roughness: .28, metalness: .22 })),
    new Mesh(mergeGeometries(lamps)!, new MeshBasicMaterial({ color: 0xf4f8ff })),
    new Mesh(mergeGeometries(ledPanels)!, new MeshBasicMaterial({ map: ledBannerTexture() })),
    new Mesh(mergeGeometries(farGlass)!, new MeshStandardMaterial({
      color: 0x94b8d8, roughness: .22, metalness: .1, transparent: true, opacity: .15, depthWrite: false, side: DoubleSide,
    })),
  )

  // Subdivided goal nets with realistic alpha-mapped diamond twine texture (preserves netMotion vertex ripple)
  const cell = .17
  const netParts: BufferGeometry[] = []
  for (const sign of [-1, 1] as const) {
    const back = scalePlaneUV(
      new PlaneGeometry(pitch.goalWidth, pitch.goalHeight, 12, 6),
      pitch.goalWidth / cell, pitch.goalHeight / cell,
    )
    back.rotateY(sign > 0 ? -Math.PI / 2 : Math.PI / 2)
    back.translate(sign * (END + pitch.depth), pitch.goalHeight / 2, 0)
    netParts.push(back)

    const roof = scalePlaneUV(
      new PlaneGeometry(pitch.depth, pitch.goalWidth, 4, 10),
      pitch.depth / cell, pitch.goalWidth / cell,
    )
    roof.rotateX(Math.PI / 2)
    roof.translate(sign * (END + pitch.depth / 2), pitch.goalHeight, 0)
    netParts.push(roof)

    for (const zSign of [-1, 1] as const) {
      const cheek = scalePlaneUV(
        new PlaneGeometry(pitch.depth, pitch.goalHeight, 4, 6),
        pitch.depth / cell, pitch.goalHeight / cell,
      )
      cheek.translate(sign * (END + pitch.depth / 2), pitch.goalHeight / 2, zSign * MOUTH)
      netParts.push(cheek)
    }
  }
  const goals = new Mesh(mergeGeometries(netParts)!, new MeshBasicMaterial({
    map: netTexture(), transparent: true, alphaTest: .12, opacity: .88, side: DoubleSide, depthWrite: false,
  }))
  goals.name = 'Goals'
  arena.add(goals)

  const goalThreads = goals.geometry.getAttribute('position') as BufferAttribute
  return { arena, goalThreads }
}
