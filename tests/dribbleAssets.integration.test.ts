import { mkdir, mkdtemp, readFile, rename, rm, stat, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { AnimationMixer, Box3, LoopOnce, SkinnedMesh, Vector3, type Bone } from 'three'
import { GLTFLoader, type GLTF } from 'three/examples/jsm/loaders/GLTFLoader.js'
import { beforeAll, expect, it, vi } from 'vitest'
import { buildDribble, readDribblePair } from '../scripts/build-dribble.ts'
import { loadSpec } from '../server/blender/characters.ts'
import { parseMotion, type ActionId, type Foot, type MotionSet, type Surface } from '../shared/dribble/motion.ts'

let glb: GLTF, meta: MotionSet
const bones = new Map<string, Bone>()
const feet = ['L', 'R'] as const

// Interrupt publication at a deterministic filesystem boundary, after real replacements.
vi.mock('node:fs/promises', async importOriginal => {
  const fs = await importOriginal<typeof import('node:fs/promises')>()
  return { ...fs, rename: vi.fn(fs.rename) }
})

beforeAll(async () => {
  const out = await mkdtemp(join(tmpdir(), 'phui-dribble-'))
  try {
    await buildDribble(out)
    expect((await stat(join(out, 'player.blend'))).size).toBeGreaterThan(1000)
    meta = parseMotion(JSON.parse(await readFile(join(out, 'motion.json'), 'utf8')))
    const bytes = await readFile(join(out, 'player.glb'))
    glb = await new GLTFLoader().parseAsync(bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.length), '')
    glb.scene.traverse(node => {
      if ((node as Bone).isBone) bones.set(node.userData.name ?? node.name, node as Bone)
    })
  } finally {
    await rm(out, { recursive: true, force: true })
  }
}, 130000)

function pose(id: ActionId) {
  const mixer = new AnimationMixer(glb.scene)
  const clip = glb.animations.find(c => c.name === id)!
  const action = mixer.clipAction(clip).setLoop(LoopOnce, 1)
  action.clampWhenFinished = true
  action.play()
  return (frame: number) => {
    action.paused = false
    mixer.setTime(Math.min(frame / 60, clip.duration))
    glb.scene.updateMatrixWorld(true)
  }
}

function position(name: string) {
  return bones.get(name)!.getWorldPosition(new Vector3())
}

function shoe(foot: Foot, surface: Surface) {
  return bones.get('Foot.' + foot)!.localToWorld(new Vector3(...meta.offsets[foot][surface]))
}

it('retains the previous player when the matching metadata path cannot be replaced', async () => {
  const out = await mkdtemp(join(tmpdir(), 'phui-dribble-publish-'))
  try {
    await writeFile(join(out, 'player.glb'), 'old GLB')
    await writeFile(join(out, 'player.blend'), 'old source')
    await mkdir(join(out, 'motion.json'))
    await expect(buildDribble(out)).rejects.toThrow()
    expect((await readFile(join(out, 'player.glb'))).equals(Buffer.from('old GLB'))).toBe(true)
    expect(await readFile(join(out, 'player.blend'), 'utf8')).toBe('old source')
    expect((await stat(join(out, 'motion.json'))).isDirectory()).toBe(true)
  } finally {
    await rm(out, { recursive: true, force: true })
  }
}, 130000)

it('excludes readers during replacement and readers and writers after failed recovery', async () => {
  const out = await mkdtemp(join(tmpdir(), 'phui-dribble-recovery-'))
  const lock = join(out, '.publish.lock')
  const glbPath = join(out, 'player.glb')
  const jsonPath = join(out, 'motion.json')
  const fs = await vi.importActual<typeof import('node:fs/promises')>('node:fs/promises')
  let blocked = false
  try {
    await writeFile(glbPath, 'old GLB')
    await writeFile(join(out, 'player.blend'), 'old source')
    await writeFile(jsonPath, 'old motion')
    vi.mocked(rename).mockImplementation(async (from, to) => {
      if (to !== jsonPath) return fs.rename(from, to)
      // GLB has already changed and motion.json is still old. Make rollback fail
      // by changing the GLB destination into a directory.
      try { await readDribblePair(out) } catch (e) { blocked = (e as NodeJS.ErrnoException).code === 'EEXIST' }
      await fs.rename(glbPath, join(out, 'new.glb'))
      await mkdir(glbPath)
      throw new Error('motion.json unavailable')
    })
    await expect(buildDribble(out)).rejects.toThrow(lock)
    expect(blocked).toBe(true)
    vi.mocked(rename).mockReset()
    expect(await readFile(join(lock, 'player.glb'), 'utf8')).toBe('old GLB')
    expect(await readFile(join(lock, 'player.blend'), 'utf8')).toBe('old source')
    await expect(readDribblePair(out)).rejects.toMatchObject({ code: 'EEXIST' })
    await expect(buildDribble(out)).rejects.toMatchObject({ code: 'EEXIST' })
    expect(await readFile(join(lock, 'player.glb'), 'utf8')).toBe('old GLB')
    await rm(glbPath, { recursive: true })
    await fs.rename(join(lock, 'player.glb'), glbPath)
    await rm(lock, { recursive: true })
    const pair = await readDribblePair(out)
    expect(pair.glb.toString()).toBe('old GLB')
    expect(pair.motion.toString()).toBe('old motion')
  } finally {
    vi.mocked(rename).mockReset()
    await rm(out, { recursive: true, force: true })
  }
}, 130000)

it('exports the striker at preset scale, without the reference ball, with both toes facing +Z', async () => {
  const { spec } = await loadSpec('shared/character.spec.json')
  const bounds = new Box3()
  glb.scene.traverse(node => {
    expect(node.name).not.toMatch(/reference/i)
    if (!(node as SkinnedMesh).isMesh) return
    expect(node).toBeInstanceOf(SkinnedMesh)
    const mesh = node as SkinnedMesh
    mesh.geometry.computeBoundingBox()
    bounds.union(mesh.geometry.boundingBox!)
  })
  expect(bounds.min.y).toBeCloseTo(0, 4)
  expect(bounds.max.y).toBeCloseTo(spec.presets.find(p => p.role === 'striker')!.bodyType.height, 4)
  pose('Idle')(0)
  expect(position('Foot.L').x).toBeGreaterThan(position('Foot.R').x)
  for (const foot of feet) {
    const ankle = position('Foot.' + foot)
    expect(position('Toe.' + foot).z).toBeGreaterThan(ankle.z)
    expect(shoe(foot, 'toe').z).toBeGreaterThan(position('Toe.' + foot).z)
    expect(Math.abs(shoe(foot, 'inside').x)).toBeLessThan(Math.abs(shoe(foot, 'outside').x))
  }
})

it('keeps Root in place, closes only the loops and matches all six clip lengths', () => {
  expect(glb.animations.map(c => c.name).sort()).toEqual(Object.keys(meta.clips).sort())
  for (const c of glb.animations) {
    const id = c.name as ActionId
    const data = meta.clips[id]
    expect(data.startFrame).toBe(0)
    expect(c.duration).toBeCloseTo(data.endFrame / 60, 5)
    const sample = pose(id)
    sample(0)
    const first = [...bones.values()].map(b => b.quaternion.clone())
    for (let frame = 1; frame <= data.endFrame; frame++) {
      sample(frame)
      const root = position('Root')
      expect(Math.hypot(root.x, root.z), id).toBeLessThanOrEqual(.001)
      for (const side of feet) expect(shoe(side, 'sole').y, id).toBeGreaterThanOrEqual(-.001)
    }
    const error = Math.max(...[...bones.values()].map((b, i) => b.quaternion.angleTo(first[i]!)))
    if (data.loop) expect(error, id).toBeLessThanOrEqual(Math.PI / 180)
    else expect(error, id).toBeGreaterThan(Math.PI / 180)
  }
})

it('reconstructs inside touches on the animated feet, with a mirrored cut and follow-through', () => {
  const timings = {
    Idle: [120], Dribble: [44, 0, 22], SprintStart: [30, 12],
    SprintDribble: [60, 0, 30], CutLeft: [36, 16], CutRight: [36, 16],
  }
  for (const data of Object.values(meta.clips)) {
    const sample = pose(data.clip)
    expect([data.endFrame, ...data.contacts.map(c => c.phase * data.endFrame)]).toEqual(timings[data.clip])
    for (const touch of data.contacts) {
      sample(touch.phase * data.endFrame)
      expect(touch.surface).toBe('inside')
      expect(shoe(touch.foot, touch.surface).distanceTo(new Vector3(...touch.shoe))).toBeLessThanOrEqual(.005)
      expect(touch.shoe[2]).toBeGreaterThan(.2)
    }
  }
  expect(meta.clips.CutLeft.contacts[0]).toMatchObject({ foot: 'R', surface: 'inside' })
  expect(meta.clips.CutRight.contacts[0]!.foot).toBe('L')
  const left = pose('CutLeft'), right = pose('CutRight')
  for (const frame of [8, 16, 22, 36]) {
    left(frame)
    const point = position('Foot.L')
    if (frame === 36) expect(point.x).toBeGreaterThan(.25)
    right(frame)
    expect(position('Foot.R').distanceTo(point.setX(-point.x))).toBeLessThan(.001)
  }
  expect(meta.clips.SprintDribble.contacts[0]!.shoe[2]).toBeGreaterThan(meta.clips.Dribble.contacts[0]!.shoe[2])
})

it('hands the sprint push to the receiving stride without a jump', () => {
  pose('SprintStart')(30)
  const end = [...bones.keys()].map(name => position(name))
  pose('SprintDribble')(18)
  for (const [i, point] of end.entries()) {
    expect(point.distanceTo(position([...bones.keys()][i]!))).toBeLessThan(.001)
  }
})

it.each([
  ['Idle', 0, 0, [['L', 0, 120], ['R', 0, 120]]],
  ['Dribble', 2.1, 1.54, [['L', 0, 8], ['R', 22, 30]]],
  ['SprintDribble', 6, 6, [['L', 0, 6], ['R', 30, 36]]],
  ['SprintStart', 3.3, 0, [['L', 4, 15]]],
  ['CutLeft', 1.95, 0, [['L', 8, 22]]],
  ['CutRight', 1.95, 0, [['R', 8, 22]]],
] as const)('keeps the %s support sole still at reference speed', (id, speed, stride, plants) => {
  const data = meta.clips[id]
  const sample = pose(id)
  expect(data.footLocks).toHaveLength(plants.length)
  for (const [foot, start, end] of plants) {
    expect(data.footLocks).toContainEqual({
      foot, startPhase: start / data.endFrame, endPhase: end / data.endFrame,
    })
    sample(start)
    const anchor = shoe(foot, 'sole').setY(0)
    for (let i = 0; i <= end - start; i++) {
      sample(start + i)
      const sole = shoe(foot, 'sole')
      sole.z += i * speed / 60
      expect(sole.distanceTo(anchor), foot + (start + i)).toBeLessThanOrEqual(.001)
    }
  }
  expect(data.referenceSpeedMps).toBeCloseTo(speed, 4)
  expect(data.cycleDistanceM).toBeCloseTo(stride, 4)
})
