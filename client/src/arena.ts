import {
  BoxGeometry, BufferAttribute, CanvasTexture, CylinderGeometry, DoubleSide, Group,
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

/** Build a clean procedural FC Online 4 Volta Live street cage matching pitch dimensions exactly. */
export function buildVoltaCage(turf: Texture) {
  const arena = new Group()

  // Dark urban asphalt/concrete surround
  const apron = new Mesh(
    new PlaneGeometry(pitch.length + 34, pitch.width + 28).rotateX(-Math.PI / 2),
    new MeshStandardMaterial({ color: 0x161b24, roughness: .92, metalness: .04 }),
  )
  apron.position.y = -.015
  arena.add(apron)

  // Playing surface
  const court = new Mesh(
    new PlaneGeometry(pitch.length, pitch.width).rotateX(-Math.PI / 2),
    new MeshStandardMaterial({ map: turf, roughness: .88, metalness: .02 }),
  )
  court.name = 'Court'
  arena.add(court)

  const boardH = .95
  const glassH = pitch.wallHeight - boardH
  const thick = .14

  const boardMat = new MeshStandardMaterial({ color: 0x18202c, roughness: .72, metalness: .18 })
  const trimMat = new MeshStandardMaterial({ color: 0xc8ff2e, roughness: .45, metalness: .1 })
  const postMat = new MeshStandardMaterial({ color: 0x263142, roughness: .52, metalness: .45 })
  const farGlassMat = new MeshStandardMaterial({
    color: 0x94b8d8, roughness: .22, metalness: .1, transparent: true, opacity: .16, depthWrite: false, side: DoubleSide,
  })
  const nearGlassMat = new MeshStandardMaterial({
    color: 0x94b8d8, roughness: .22, metalness: .1, transparent: true, opacity: .06, depthWrite: false, side: DoubleSide,
  })

  // Far & near side walls (kickboard + crisp top accent line + glass upper panel)
  for (const sign of [-1, 1] as const) {
    const z = sign * (SIDE + thick / 2)
    const isNear = sign > 0
    const kickboard = new Mesh(new BoxGeometry(pitch.length + thick * 2, isNear ? .38 : boardH, thick), boardMat)
    kickboard.position.set(0, (isNear ? .38 : boardH) / 2, z)
    arena.add(kickboard)

    if (!isNear) {
      const trim = new Mesh(new BoxGeometry(pitch.length, .045, thick + .02), trimMat)
      trim.position.set(0, boardH - .03, z)
      arena.add(trim)
    }

    const glass = new Mesh(new BoxGeometry(pitch.length, isNear ? 1.1 : glassH, .04), isNear ? nearGlassMat : farGlassMat)
    glass.position.set(0, isNear ? .38 + .55 : boardH + glassH / 2, sign * (SIDE + .04))
    arena.add(glass)

    // Top steel rail & vertical stanchions along side walls
    if (!isNear) {
      const rail = new Mesh(new BoxGeometry(pitch.length + thick * 2, .06, .08), postMat)
      rail.position.set(0, pitch.wallHeight, z)
      arena.add(rail)
      for (let x = -END; x <= END; x += 4) {
        const stanchion = new Mesh(new BoxGeometry(.08, pitch.wallHeight, .09), postMat)
        stanchion.position.set(x, pitch.wallHeight / 2, z)
        arena.add(stanchion)
      }
    }
  }

  // End walls split cleanly around the goal mouth on both ends
  const wingLen = SIDE - MOUTH
  for (const sign of [-1, 1] as const) {
    const x = sign * (END + thick / 2)
    for (const zSign of [-1, 1] as const) {
      const centerZ = zSign * (MOUTH + wingLen / 2)
      const board = new Mesh(new BoxGeometry(thick, boardH, wingLen), boardMat)
      board.position.set(x, boardH / 2, centerZ)
      arena.add(board)

      const trim = new Mesh(new BoxGeometry(thick + .02, .045, wingLen), trimMat)
      trim.position.set(x, boardH - .03, centerZ)
      arena.add(trim)

      const glass = new Mesh(new BoxGeometry(.04, glassH, wingLen), farGlassMat)
      glass.position.set(sign * (END + .04), boardH + glassH / 2, centerZ)
      arena.add(glass)

      const rail = new Mesh(new BoxGeometry(.08, .06, wingLen), postMat)
      rail.position.set(x, pitch.wallHeight, centerZ)
      arena.add(rail)

      for (let z = MOUTH + 2; z <= SIDE; z += 4) {
        const stanchion = new Mesh(new BoxGeometry(.09, pitch.wallHeight, .08), postMat)
        stanchion.position.set(x, pitch.wallHeight / 2, zSign * z)
        arena.add(stanchion)
      }
    }
    // Upper header panel above the crossbar up to cage top
    const aboveGoalH = Math.max(.15, pitch.wallHeight - pitch.goalHeight)
    const header = new Mesh(new BoxGeometry(.04, aboveGoalH, pitch.goalWidth), farGlassMat)
    header.position.set(sign * (END + .04), pitch.goalHeight + aboveGoalH / 2, 0)
    arena.add(header)
  }

  // Crisp white steel goal frames
  const frameMat = new MeshStandardMaterial({ color: 0xf4f7fb, roughness: .32, metalness: .22 })
  const postGeo = new CylinderGeometry(pitch.post, pitch.post, pitch.goalHeight, 12)
  const barGeo = new CylinderGeometry(pitch.post, pitch.post, pitch.goalWidth + pitch.post * 2, 12).rotateX(Math.PI / 2)
  const backGeo = new CylinderGeometry(pitch.post * .65, pitch.post * .65, pitch.depth, 8).rotateZ(Math.PI / 2)
  for (const sign of [-1, 1] as const) {
    for (const zSign of [-1, 1] as const) {
      const post = new Mesh(postGeo, frameMat)
      post.position.set(sign * END, pitch.goalHeight / 2, zSign * MOUTH)
      arena.add(post)

      const topSupport = new Mesh(backGeo, postMat)
      topSupport.position.set(sign * (END + pitch.depth / 2), pitch.goalHeight, zSign * MOUTH)
      arena.add(topSupport)

      const bottomSupport = new Mesh(backGeo, postMat)
      bottomSupport.position.set(sign * (END + pitch.depth / 2), .05, zSign * MOUTH)
      arena.add(bottomSupport)
    }
    const crossbar = new Mesh(barGeo, frameMat)
    crossbar.position.set(sign * END, pitch.goalHeight, 0)
    arena.add(crossbar)
  }

  // Subdivided goal nets merged into a single BufferAttribute for netMotion spring physics
  const netParts = []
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
  const netGeo = mergeGeometries(netParts)!
  const netMat = new MeshBasicMaterial({
    color: 0xe6edf6, wireframe: true, transparent: true, opacity: .45,
  })
  const goals = new Mesh(netGeo, netMat)
  goals.name = 'Goals'
  arena.add(goals)

  // Minimal floodlight towers at the four outer corners of the street arena
  const poleGeo = new CylinderGeometry(.14, .18, 11, 8)
  const lampHeadGeo = new BoxGeometry(1.6, .42, .35)
  const lampGlowMat = new MeshBasicMaterial({ color: 0xf4f8ff })
  for (const xSign of [-1, 1] as const) {
    for (const zSign of [-1, 1] as const) {
      const px = xSign * (END + 3.2), pz = zSign * (SIDE + 3.2)
      const pole = new Mesh(poleGeo, postMat)
      pole.position.set(px, 5.5, pz)
      arena.add(pole)
      const head = new Mesh(lampHeadGeo, lampGlowMat)
      head.position.set(px, 11, pz)
      head.lookAt(0, 0, 0)
      arena.add(head)
    }
  }

  const goalThreads = goals.geometry.getAttribute('position') as BufferAttribute
  return { arena, goalThreads }
}
