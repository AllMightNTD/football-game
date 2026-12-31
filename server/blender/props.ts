import { mkdir, mkdtemp, readFile, rename, rm, writeFile } from 'node:fs/promises'
import { join, resolve } from 'node:path'
import type { BlenderReport } from '../../shared/blender.ts'
import type { BuildStatus } from '../../shared/character.ts'
import { pitch } from '../../shared/physics.ts'
import { runProcess } from './bridge.ts'
import { digest } from './characters.ts'
import { readConfig } from './discover.ts'

const script = resolve('tools/blender/build_props.py')
const files = ['hanoi.glb', 'hanoi.blend']
const parts = ['Court', 'Street', 'Goals', 'Stool', 'Tree', 'Flag', 'Lamp', 'Scooter']

export function inspectPitch(file: Buffer) {
  if (file.toString('ascii',0,4) !== 'glTF' || file.readUInt32LE(4) !== 2 ||
      file.readUInt32LE(8) !== file.length || file.toString('ascii',16,20) !== 'JSON') {
    throw Error('Tệp sân GLB không hợp lệ.')
  }
  const end = file.readUInt32LE(12) + 20
  if (file.readUInt32LE(end+4) !== 0x004e4942 || end + 8 + file.readUInt32LE(end) !== file.length) {
    throw Error('Thiếu dữ liệu GLB của sân.')
  }
  const doc = JSON.parse(file.toString('utf8', 20, end))
  for (const name of parts) {
    const node = doc.nodes.find((n: {name: string}) => n.name === name)
    const prim = doc.meshes[node?.mesh]?.primitives
    if (prim?.length !== 1 || !prim[0].extensions?.KHR_draco_mesh_compression
        || prim[0].attributes.COLOR_0 === undefined) throw Error('Thiếu mesh Draco hoặc màu của ' + name)
    const attr = doc.accessors[prim[0].attributes.POSITION]
    const matchesPitch = Math.abs(attr.max[0] - pitch.length/2) <= .001 && Math.abs(attr.max[2] - pitch.width/2) <= .001
    const matchesBase = Math.abs(attr.max[0] - 20) <= .001 && Math.abs(attr.max[2] - 10) <= .001
    if (name === 'Court' && ((!matchesPitch && !matchesBase) || Math.abs(attr.max[1]) > .001)) {
      throw Error('Kích thước sân khác cấu hình vật lý.')
    }
  }
}

export async function buildProps(report: BlenderReport, force = false, root = 'assets'): Promise<BuildStatus> {
  const cache = resolve(root, 'cache'), dest = resolve(root, 'props')
  const manifest = join(cache, 'props.json')
  let stage: string | undefined
  try {
    if (!report.path || report.status !== 'ok') throw Error(report.message)
    const config = JSON.stringify(pitch)
    const key = digest(config + digest(await readFile(script)) + report.version)
    if (!force) {
      try {
        const data = JSON.parse(await readFile(manifest, 'utf8'))
        if (key === data.key && (await Promise.all(files.map(async name =>
          digest(await readFile(join(dest, name))) === data.files[name]))).every(Boolean)) {
          return { state: 'cached', builtAt: data.builtAt, message: 'Đã kiểm tra sân và vật dụng trong cache.' }
        }
      } catch { /* Missing or damaged cache. Rebuild from source. */ }
    }
    await mkdir(cache, { recursive: true })
    stage = await mkdtemp(join(cache, 'pitch-'))
    const input = join(stage, 'field.json')
    await writeFile(input, config)
    const log = await runProcess(report.path, [
      '-b', '--factory-startup', '--python-exit-code', '1', '--python', script,
      '--', '--field', input, '--out', stage,
    ], (await readConfig()).timeoutMs)
    report.stdout += '\n' + log.stdout
    report.stderr += log.stderr
    if (log.timedOut) throw Error('Quá thời gian dựng sân trong Blender.')
    if (log.code !== 0 || !log.stdout.includes('PHUI_PITCH=')) throw Error('Lỗi khi dựng sân trong Blender.')
    const glb = await readFile(join(stage,'hanoi.glb'))
    inspectPitch(glb)
    const source = await readFile(join(stage,'hanoi.blend'))
    if (source.length < 1000) throw Error('Tệp Blender của sân trống.')
    const builtAt = new Date().toISOString()
    const hashes = { 'hanoi.glb': digest(glb), 'hanoi.blend': digest(source) }
    await writeFile(join(stage,'props.json'), JSON.stringify({ key, builtAt, pitch, files: hashes, log }, null, 2))
    await mkdir(dest, { recursive: true })
    for (const name of files) await rename(join(stage, name), join(dest, name))
    await rename(join(stage, 'props.json'), manifest)
    return { state: 'built', builtAt, message: 'Đã dựng sân Hà Nội và xuất GLB nén Draco.' }
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error)
    try {
      inspectPitch(await readFile(join(dest, 'hanoi.glb')))
      return { state: 'fallback', message: 'Đang dùng sân có sẵn. ' + message }
    } catch { return { state: 'failed', message } }
  } finally {
    if (stage) await rm(stage, { recursive: true, force: true })
  }
}
