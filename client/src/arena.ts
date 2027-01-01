import {
  BoxGeometry, BufferAttribute, type BufferGeometry, CanvasTexture, CylinderGeometry, DoubleSide, Group,
  Mesh, MeshBasicMaterial, MeshStandardMaterial, PlaneGeometry, SRGBColorSpace,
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

/** Build a batched procedural FC Online 4 Volta Live street cage matching pitch dimensions exactly. */
export function buildVoltaCage(turf: Texture) {
  const arena = new Group()

  const apron = new Mesh(
    new PlaneGeometry(pitch.length + 34, pitch.width + 28).rotateX(-Math.PI / 2),
    new MeshStandardMaterial({ color: 0x161b24, roughness: .92, metalness: .04 }),
  )
  apron.position.y = -.015
  arena.add(apron)

  const court = new Mesh(
    new PlaneGeometry(pitch.length, pitch.width).rotateX(-Math.PI / 2),
    new MeshStandardMaterial({ map: turf, roughness: .88, metalness: .02 }),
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

  // End walls around goal mouths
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
    }
    const aboveGoalH = Math.max(.15, pitch.wallHeight - pitch.goalHeight)
    farGlass.push(box(.04, aboveGoalH, pitch.goalWidth, sign * (END + .04), pitch.goalHeight + aboveGoalH / 2, 0))
  }

  // White steel goal frames + rear supports
  for (const sign of [-1, 1] as const) {
    for (const zSign of [-1, 1] as const) {
      frames.push(new CylinderGeometry(pitch.post, pitch.post, pitch.goalHeight, 10).translate(sign * END, pitch.goalHeight / 2, zSign * MOUTH))
      posts.push(new CylinderGeometry(pitch.post * .65, pitch.post * .65, pitch.depth, 8).rotateZ(Math.PI / 2).translate(sign * (END + pitch.depth / 2), pitch.goalHeight, zSign * MOUTH))
      posts.push(new CylinderGeometry(pitch.post * .65, pitch.post * .65, pitch.depth, 8).rotateZ(Math.PI / 2).translate(sign * (END + pitch.depth / 2), .05, zSign * MOUTH))
    }
    frames.push(new CylinderGeometry(pitch.post, pitch.post, pitch.goalWidth + pitch.post * 2, 10).rotateX(Math.PI / 2).translate(sign * END, pitch.goalHeight, 0))
  }

  // Minimal floodlight towers at the four outer corners
  for (const xSign of [-1, 1] as const) {
    for (const zSign of [-1, 1] as const) {
      const px = xSign * (END + 3.2), pz = zSign * (SIDE + 3.2)
      posts.push(new CylinderGeometry(.14, .18, 11, 8).translate(px, 5.5, pz))
      lamps.push(box(1.5, .4, .35, px, 11, pz))
    }
  }

  arena.add(
    new Mesh(mergeGeometries(boards)!, new MeshStandardMaterial({ color: 0x18202c, roughness: .72, metalness: .18 })),
    new Mesh(mergeGeometries(trims)!, new MeshStandardMaterial({ color: 0xc8ff2e, roughness: .45, metalness: .1 })),
    new Mesh(mergeGeometries(posts)!, new MeshStandardMaterial({ color: 0x263142, roughness: .52, metalness: .45 })),
    new Mesh(mergeGeometries(frames)!, new MeshStandardMaterial({ color: 0xf4f7fb, roughness: .32, metalness: .22 })),
    new Mesh(mergeGeometries(lamps)!, new MeshBasicMaterial({ color: 0xf4f8ff })),
    new Mesh(mergeGeometries(farGlass)!, new MeshStandardMaterial({
      color: 0x94b8d8, roughness: .22, metalness: .1, transparent: true, opacity: .16, depthWrite: false, side: DoubleSide,
    })),
  )

  // Subdivided goal nets merged into a single BufferAttribute for netMotion spring physics
  const netParts: BufferGeometry[] = []
  for (const sign of [-1, 1] as const) {
    const back = new PlaneGeometry(pitch.goalWidth, pitch.goalHeight, 12, 6)
    back.rotateY(sign > 0 ? -Math.PI / 2 : Math.PI / 2)
    back.translate(sign * (END + pitch.depth), pitch.goalHeight / 2, 0)
    netParts.push(back)

    const roof = new PlaneGeometry(pitch.depth, pitch.goalWidth, 4, 10)
    roof.rotateX(Math.PI / 2)
    roof.translate(sign * (END + pitch.depth / 2), pitch.goalHeight, 0)
    netParts.push(roof)

    for (const zSign of [-1, 1] as const) {
      const cheek = new PlaneGeometry(pitch.depth, pitch.goalHeight, 4, 6)
      cheek.translate(sign * (END + pitch.depth / 2), pitch.goalHeight / 2, zSign * MOUTH)
      netParts.push(cheek)
    }
  }
  const goals = new Mesh(mergeGeometries(netParts)!, new MeshBasicMaterial({
    color: 0xe6edf6, wireframe: true, transparent: true, opacity: .45,
  }))
  goals.name = 'Goals'
  arena.add(goals)

  const goalThreads = goals.geometry.getAttribute('position') as BufferAttribute
  return { arena, goalThreads }
}
