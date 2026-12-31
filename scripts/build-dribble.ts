import { existsSync } from 'node:fs'
import { copyFile, mkdir, mkdtemp, readFile, rename, rm, rmdir, stat } from 'node:fs/promises'
import { join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { AnimationMixer, Box3, LoopOnce, SkinnedMesh, Vector3, type Bone } from 'three'
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js'
import { checkBlender, runProcess } from '../server/blender/bridge.ts'
import { loadSpec } from '../server/blender/characters.ts'
import { readConfig } from '../server/blender/discover.ts'
import { parseMotion, type ActionId } from '../shared/dribble/motion.ts'
import { jointParents } from '../shared/rig.ts'

async function validate(stage: string, height: number) {
  if ((await stat(join(stage, 'player.blend'))).size < 1000) throw new Error('Thiếu nguồn Blender.')
  const data = parseMotion(JSON.parse(await readFile(join(stage, 'motion.json'), 'utf8')))
  const bytes = await readFile(join(stage, 'player.glb'))
  const { scene, animations } = await new GLTFLoader().parseAsync(
    bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.length), '')
  const bones = new Map<string, Bone>()
  const bounds = new Box3()
  scene.traverse(node => {
    if ((node as Bone).isBone) bones.set(node.userData.name ?? node.name, node as Bone)
    if (!(node as SkinnedMesh).isMesh) return
    if (!(node instanceof SkinnedMesh)) throw new Error('Có mesh ngoài cầu thủ trong GLB.')
    node.geometry.computeBoundingBox()
    bounds.union(node.geometry.boundingBox!)
  })
  if (Math.abs(bounds.min.y) > .001 || Math.abs(bounds.max.y - height) > .001) {
    throw new Error('Sai tỷ lệ cầu thủ.')
  }
  for (const [name, parent] of jointParents(false)) {
    const bone = bones.get(name)
    if (!bone || (parent && bone.parent !== bones.get(parent))) throw new Error('Sai xương ' + name)
  }
  if (animations.map(c => c.name).sort().join() !== Object.keys(data.clips).sort().join()) {
    throw new Error('Danh sách Action không khớp với motion.json.')
  }
  const mixer = new AnimationMixer(scene)
  for (const clip of animations) {
    const meta = data.clips[clip.name as ActionId]
    if (!clip.validate() || meta.startFrame !== 0 || Math.abs(clip.duration - meta.endFrame / 60) > 1e-5) {
      throw new Error('Sai thời lượng hoặc keyframe trong ' + clip.name)
    }
    const action = mixer.clipAction(clip).setLoop(LoopOnce, 1)
    action.clampWhenFinished = true
    action.play()
    for (const touch of meta.contacts) {
      mixer.setTime(clip.duration * touch.phase)
      const foot = bones.get('Foot.' + touch.foot)!
      const shoe = foot.localToWorld(new Vector3(...data.offsets[touch.foot][touch.surface]))
      if (shoe.distanceTo(new Vector3(...touch.shoe)) > .005) {
        throw new Error('Sai điểm chạm trong ' + clip.name)
      }
    }
    action.stop()
  }
}

// Atomic mkdir excludes other readers and publishers across processes.
// EEXIST is intentional. A stale lock may hold the only recoverable generation.
async function acquire(out: string) {
  const lock = join(out, '.publish.lock')
  await mkdir(lock)
  return lock
}

/** Load once and serve both dev URLs from this same snapshot. */
export async function readDribblePair(out: string) {
  const lock = await acquire(out)
  try {
    const glb = await readFile(join(out, 'player.glb'))
    const motion = await readFile(join(out, 'motion.json'))
    return { glb, motion }
  } finally {
    await rmdir(lock)
  }
}

async function publish(stage: string, out: string) {
  const lock = await acquire(out)
  const changes: { dest: string, backup?: string }[] = []
  let recovered = true
  try {
    for (const name of ['player.blend', 'player.glb', 'motion.json']) {
      const dest = join(out, name)
      const backup = existsSync(dest) ? join(lock, name) : undefined
      if (backup) await copyFile(dest, backup)
      await rename(join(stage, name), dest)
      changes.push({ dest, backup })
    }
  } catch (error) {
    const failures = []
    for (const { dest, backup } of changes) {
      try {
        if (backup) await copyFile(backup, dest)
        else await rm(dest)
      } catch (failure) { failures.push(failure) }
    }
    if (failures.length) {
      recovered = false
      throw new AggregateError([error, ...failures],
        `Khôi phục thủ công từ ${lock} vào ${out}. Chỉ xóa thư mục khóa sau khi khôi phục xong.`)
    }
    throw error
  } finally {
    if (recovered) await rm(lock, { recursive: true })
  }
}

export async function buildDribble(out: string): Promise<void> {
  const specPath = resolve('shared/character.spec.json')
  const { spec } = await loadSpec(specPath)
  const striker = spec.presets.find(p => p.role === 'striker')!
  const report = await checkBlender()
  if (report.status !== 'ok' || !report.path) throw new Error(report.message + '\n' + report.stderr)
  const { timeoutMs } = await readConfig()
  await mkdir(out, { recursive: true })
  const stage = await mkdtemp(join(resolve(out), '.build-'))
  try {
    const log = await runProcess(report.path, [
      '-b', '--factory-startup', '--python-exit-code', '1', '--python', resolve('tools/blender/dribble.py'),
      '--', '--spec', specPath, '--out', stage,
    ], timeoutMs)
    if (log.timedOut || log.code !== 0) throw new Error('Lỗi dựng animation.\n' + log.stdout + log.stderr)
    await validate(stage, striker.bodyType.height)
    await publish(stage, out)
  } finally {
    await rm(stage, { recursive: true, force: true })
  }
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  await buildDribble('assets/cache/dribble')
  console.log('Đã dựng và kiểm tra 6 Action trong assets/cache/dribble.')
}
