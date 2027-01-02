import { createHash } from 'node:crypto'
import { mkdir, mkdtemp, readFile, rename, rm, writeFile } from 'node:fs/promises'
import { join, resolve } from 'node:path'
import { z } from 'zod'
import type { BlenderReport } from '../../shared/blender.ts'
import {
  characterSpec, clipNames, roles, type AnimationSpec, type BuildStatus, type Character,
  type CharacterCatalog, type CharacterModel,
} from '../../shared/character.ts'
import { runProcess } from './bridge.ts'
import { readConfig } from './discover.ts'
import { jointParents } from '../../shared/rig.ts'

const script = resolve('tools/blender/build_characters.py')
export const digest = (input: string | Buffer) => createHash('sha256').update(input).digest('hex')
const index = z.number().int().nonnegative()
const attributes = z.object({
  POSITION: index, NORMAL: index, TANGENT: index, TEXCOORD_0: index, JOINTS_0: index, WEIGHTS_0: index,
}).refine(value => new Set(Object.values(value)).size === 6, 'Trùng chỉ số thuộc tính mesh.')
const meshExtras = z.object({
  height: z.number(), number: z.number(), displayName: z.string(), role: z.enum(roles),
})
const materialSchema = z.object({
  name: z.string(),
  alphaMode: z.enum(['OPAQUE', 'MASK', 'BLEND']).optional(),
  alphaCutoff: z.number().optional(),
  normalTexture: z.object({ index }),
  pbrMetallicRoughness: z.object({
    baseColorTexture: z.object({ index }),
    metallicRoughnessTexture: z.object({ index }).optional(),
  }),
}).refine(
  m => (m.name === 'Hair_Cards' ? m.alphaMode === 'MASK' : m.pbrMetallicRoughness.metallicRoughnessTexture !== undefined),
  'Thiếu alphaMode MASK trên Hair_Cards hoặc metallicRoughnessTexture trên vật liệu PBR.',
)
const gltf = z.object({
  asset: z.object({ version: z.literal('2.0') }),
  nodes: z.array(z.object({
    name: z.string(), mesh: index.optional(), skin: index.optional(), extras: z.unknown().optional(),
    children: z.array(index).default([]), scale: z.array(z.number()).optional(),
    rotation: z.array(z.number()).optional(), matrix: z.array(z.number()).optional(),
  })),
  skins: z.array(z.object({ joints: z.array(index), inverseBindMatrices: index })).length(1),
  meshes: z.array(z.object({ primitives: z.array(z.object({
    attributes: attributes.safeExtend({ JOINTS_1: z.never().optional(), WEIGHTS_1: z.never().optional() }),
    indices: index, material: index,
    extensions: z.object({ KHR_draco_mesh_compression: z.object({ bufferView: index, attributes }) }),
  })).min(1).max(6) })).length(1),
  materials: z.array(materialSchema).min(1).max(6),
  accessors: z.array(z.object({
    count: index.positive(), type: z.string(), componentType: index, bufferView: index.optional(),
    byteOffset: index.default(0),
    min: z.array(z.number()).optional(), max: z.array(z.number()).optional(),
  })),
  bufferViews: z.array(z.object({
    byteLength: index.positive(), byteOffset: index.default(0), byteStride: index.optional(),
  })),
  animations: z.array(z.object({
    name: z.enum(clipNames),
    extras: z.object({ speed: z.number().positive() }),
    samplers: z.array(z.object({ input: index, output: index, interpolation: z.literal('LINEAR') })),
    channels: z.array(z.object({
      sampler: index, target: z.object({ node: index, path: z.enum(['rotation', 'translation']) }),
    })).nonempty(),
  })).length(clipNames.length),
})

/** Inspect the actual binary samples. Draco only compresses the mesh buffers. */
function inspectClips(doc: z.infer<typeof gltf>, bin: Buffer, spec: AnimationSpec) {
  const joints = doc.skins[0]!.joints
  if (new Set(doc.animations.map(a => a.name)).size !== clipNames.length) {
    throw new Error('Tên clip bị trùng.')
  }
  for (const clip of doc.animations) {
    const fail = (reason: string) => new Error(clip.name + ' — ' + reason)
    const { frames, speed } = spec.clips[clip.name]
    if (Math.abs(clip.extras.speed - speed) > 1e-6) throw fail('Sai tốc độ phát.')
    function samples(id: number, width: 1 | 3 | 4) {
      const accessor = doc.accessors[id]
      const view = accessor?.bufferView === undefined ? undefined : doc.bufferViews[accessor.bufferView]
      const stride = view?.byteStride ?? width * 4
      if (!accessor || accessor.componentType !== 5126 || accessor.count !== frames + 1
          || accessor.type !== (width === 1 ? 'SCALAR' : 'VEC' + width)
          || !view || stride < width * 4 || view.byteOffset + view.byteLength > bin.length
          || accessor.byteOffset + stride * frames + width * 4 > view.byteLength) {
        throw fail('Dữ liệu khung hình không hợp lệ.')
      }
      const begin = view.byteOffset + accessor.byteOffset
      return (frame: number, component = 0) => {
        const value = bin.readFloatLE(begin + frame * stride + component * 4)
        if (!Number.isFinite(value)) throw fail('Giá trị không hữu hạn.')
        return value
      }
    }
    const targets = new Set<string>()
    const moving = new Set<string>()
    for (const { sampler, target } of clip.channels) {
      const joint = doc.nodes[target.node]?.name
      const track = clip.samplers[sampler]
      const width = target.path === 'rotation' ? 4 : 3
      if (!joint || !track || !joints.includes(target.node) || targets.has(joint)
          || (joint === 'Hips') !== (width === 3)) throw fail('Kênh xương không hợp lệ.')
      targets.add(joint)
      const time = samples(track.input, 1)
      const value = samples(track.output, width)
      for (let i = 0; i <= frames; i++) {
        if (Math.abs(time(i) - i / spec.fps) > 1e-5) throw fail('Sai nhịp phát.')
        let diff = 0, opposite = 0, norm = 0
        for (let k = 0; k < width; k++) {
          const v = value(i, k)
          diff += (v - value(0, k)) ** 2
          opposite += (v + value(0, k)) ** 2
          norm += v * v
        }
        if (width === 4) {
          if (Math.abs(norm - 1) > .001) throw fail('Quaternion không chuẩn hóa.')
          diff = Math.min(diff, opposite) // q and -q represent the same orientation.
        }
        if (diff > 1e-8) {
          if (i === frames) throw fail('Khung cuối lệch khung đầu tại ' + joint)
          moving.add(joint)
        }
      }
    }
    if (!moving.has('Hips') || !moving.has('Spine') || !moving.has('UpperLeg.R')
        || (clip.name === 'idle' && doc.nodes.some(n => n.name === 'Scarf.Tail') && !moving.has('Scarf.Tail'))) {
      throw fail('Thiếu chuyển động trên khung xương.')
    }
  }
}

export function inspectGlb(file: Buffer, preset: Character, animations: AnimationSpec): CharacterModel {
  const fail = (detail: string) => new Error(`${preset.role}.glb — ${detail}`)
  if (file.length >= 3_500_000 || file.length < 28 || file.toString('ascii', 0, 4) !== 'glTF'
      || file.readUInt32LE(4) !== 2 || file.readUInt32LE(8) !== file.length
      || file.toString('ascii', 16, 20) !== 'JSON') throw fail('Header hoặc kích thước GLB không hợp lệ.')
  const end = 20 + file.readUInt32LE(12)
  if (end + 8 >= file.length || file.readUInt32LE(end+4) !== 0x004e4942
      || end + 8 + file.readUInt32LE(end) !== file.length) throw fail('Thiếu dữ liệu nhị phân.')
  const doc = gltf.parse(JSON.parse(file.toString('utf8', 20, end)))
  const meshes = doc.nodes.filter(n => n.mesh !== undefined)
  const node = meshes[0]
  if (!node || meshes.length !== 1 || node.mesh !== 0 || node.skin !== 0) throw fail('Mesh thiếu skin.')
  const extras = meshExtras.parse(node.extras)
  if (node.name !== preset.role || extras.role !== preset.role
      || Math.abs(extras.height - preset.bodyType.height) > 0.0001
      || extras.number !== preset.team.number || extras.displayName !== preset.team.displayName) {
    throw fail('Thông tin cầu thủ khác spec.')
  }
  const skin = doc.skins[0]!
  const parents = jointParents(preset.accessories.scarf)
  const expected = new Map(skin.joints.map(id => [doc.nodes[id]?.name, id]))
  const inverse = doc.accessors[skin.inverseBindMatrices]
  const bindView = inverse?.bufferView === undefined ? undefined : doc.bufferViews[inverse.bufferView]
  if (skin.joints.length !== parents.size || inverse?.type !== 'MAT4' || inverse.componentType !== 5126
      || inverse.count !== parents.size || !bindView || bindView.byteLength < parents.size * 64
      || bindView.byteOffset + bindView.byteLength > file.length - end - 8) {
    throw fail('Sai số xương hoặc thiếu ma trận liên kết.')
  }
  for (const [name, parent] of parents) {
    const id = expected.get(name)
    if (id === undefined) throw fail('Thiếu xương ' + name)
    const owners = skin.joints.filter(other => doc.nodes[other]?.children.includes(id))
    if (parent ? owners.length !== 1 || owners[0] !== expected.get(parent) : owners.length !== 0) {
      throw fail('Sai quan hệ cha con của ' + name)
    }
  }
  for (const root of doc.nodes.filter((_, id) => !skin.joints.includes(id))) {
    if (root.matrix || root.scale?.some(v => Math.abs(v - 1) > 1e-5)
        || root.rotation?.some((v, i) => Math.abs(v - (i === 3 ? 1 : 0)) > 1e-5)) {
      throw fail('Chưa áp dụng transform gốc.')
    }
  }
  let minY = Infinity, maxY = -Infinity, triangles = 0
  for (const primitive of doc.meshes[0]!.primitives) {
    const pos = doc.accessors[primitive.attributes.POSITION]
    const joints = doc.accessors[primitive.attributes.JOINTS_0]
    const weights = doc.accessors[primitive.attributes.WEIGHTS_0]
    if (joints?.type !== 'VEC4' || weights?.type !== 'VEC4'
        || ![5121, 5123].includes(joints.componentType) || weights.componentType !== 5126
        || weights.count !== pos?.count || joints.count !== pos?.count) {
      throw fail('Mỗi đỉnh cần bộ chỉ số và trọng số VEC4.')
    }
    const indices = doc.accessors[primitive.indices]
    const view = doc.bufferViews[primitive.extensions.KHR_draco_mesh_compression.bufferView]
    if (!pos || !indices || indices.count % 3 || !doc.materials[primitive.material]
        || doc.accessors[primitive.attributes.NORMAL]?.count !== pos.count
        || !view || view.byteOffset + view.byteLength > file.length - end - 8
        || pos.min?.[1] === undefined || pos.max?.[1] === undefined) throw fail('Dữ liệu mesh hoặc Draco không hợp lệ.')
    triangles += indices.count / 3
    minY = Math.min(minY, pos.min[1])
    maxY = Math.max(maxY, pos.max[1])
  }
  const height = preset.bodyType.height
  if (Math.abs(minY) > .001 || Math.abs(maxY - height) > (preset.accessories.conicalHat ? .15 : .001)) {
    throw fail('Chiều cao hoặc mặt đất sai đơn vị.')
  }
  inspectClips(doc, file.subarray(end + 8), animations)
  return { ...preset, bones: skin.joints.length, clips: doc.animations.length,
    sha256: digest(file), bytes: file.length, triangles }
}

interface Source {
  specPath?: string
  root?: string
  force?: boolean
}

export async function loadSpec(path: string) {
  const raw = await readFile(path, 'utf8')
  const parsed = characterSpec.safeParse(JSON.parse(raw.replace(/^\uFEFF/, '')))
  if (!parsed.success) throw new Error(parsed.error.issues.map(issue =>
    issue.path.join('.') + ' — ' + issue.message).join('\n'))
  return { spec: parsed.data, hash: digest(raw) }
}

async function cachedBuild(cache: string, dest: string, key: string): Promise<CharacterCatalog | undefined> {
  try {
    const manifest = JSON.parse(await readFile(join(cache, 'manifest.json'), 'utf8'))
    if (manifest.key !== key) return
    const read = (name: string) => readFile(join(dest, name))
    const data = await read('catalog.json')
    if (manifest.files['catalog.json'] !== digest(data)) return
    for (const role of roles) {
      for (const file of [role + '.blend', role + '.glb']) {
        if (manifest.files[file] !== digest(await read(file))) return
      }
    }
    return JSON.parse(data.toString()) as CharacterCatalog
  } catch { return undefined }
}

export async function buildCharacters(report: BlenderReport, options: Source = {}): Promise<BuildStatus> {
  const root = resolve(options.root ?? 'assets')
  const cache = join(root, 'cache')
  const dest = join(root, 'characters')
  let stage: string | undefined
  try {
    if (report.status !== 'ok' || !report.path) throw new Error(report.message)
    const { spec, hash } = await loadSpec(options.specPath ?? 'shared/character.spec.json')
    const key = digest([
      hash,
      digest(await readFile(script)),
      digest(await readFile('tools/blender/rig.py')),
      digest(await readFile('tools/blender/motion.py')),
      digest(await readFile('tools/blender/garments.py')),
      digest(await readFile('tools/blender/hair_cards.py')),
      digest(await readFile('tools/blender/bake_pbr.py')),
      digest(await readFile('assets/base/mpfb_athlete_base.blend')),
      digest(await readFile('assets/reference/volta_jersey_flat.jpg')),
      report.version,
    ].join('|'))
    if (!options.force) {
      const cached = await cachedBuild(cache, dest, key)
      if (cached) return { state: 'cached', message: 'Đã kiểm tra 3 mẫu trong cache.', builtAt: cached.builtAt }
    }
    await mkdir(cache, { recursive: true })
    stage = await mkdtemp(join(cache, 'players-'))
    const input = join(stage, 'spec.json')
    await writeFile(input, JSON.stringify(spec))
    const { timeoutMs } = await readConfig()
    const log = await runProcess(report.path, [
      '-b', '--factory-startup', '--python-exit-code', '1', '--python', script,
      '--', '--spec', input, '--out', stage,
    ], timeoutMs)
    report.stdout += '\n' + log.stdout
    report.stderr += log.stderr
    report.warnings.push(...(log.stdout + '\n' + log.stderr).split(/\r?\n/).filter(s => /warning/i.test(s)))
    if (log.timedOut) throw new Error('Quá thời gian dựng cầu thủ.')
    if (log.code !== 0 || !log.stdout.includes('PHUI_MODELS=')) {
      throw new Error('Blender chưa hoàn thành xuất model. Kiểm tra log.')
    }
    const catalog: CharacterCatalog = {
      builtAt: new Date().toISOString(), specHash: hash, animations: spec.animations, models: [],
    }
    const files: Record<string, string> = {}
    for (const preset of spec.presets) {
      const glb = preset.role + '.glb'
      const blend = preset.role + '.blend'
      const model = inspectGlb(await readFile(join(stage, glb)), preset, spec.animations)
      const source = await readFile(join(stage, blend))
      if (source.length < 1000) throw new Error('File Blender trống — ' + blend)
      files[glb] = model.sha256
      files[blend] = digest(source)
      catalog.models.push(model)
    }
    const data = JSON.stringify(catalog, null, 2)
    await writeFile(join(stage, 'catalog.json'), data)
    files['catalog.json'] = digest(data)
    const manifest = { key, specHash: hash, builtAt: catalog.builtAt, blender: report.version, files, log }
    await writeFile(join(stage, 'manifest.json'), JSON.stringify(manifest, null, 2))
    // Publish only once all three pairs have passed inspection. Write the manifest last.
    await mkdir(dest, { recursive: true })
    for (const name of Object.keys(files)) await rename(join(stage, name), join(dest, name))
    await rename(join(stage, 'manifest.json'), join(cache, 'manifest.json'))
    return { state: 'built', message: 'Đã xuất 3 GLB nén Draco, mỗi cầu thủ có 8 clip.', builtAt: catalog.builtAt }
  } catch (error) {
    const detail = error instanceof Error ? error.message : String(error)
    try {
      const previous: CharacterCatalog = JSON.parse(await readFile(join(dest, 'catalog.json'), 'utf8'))
      if (previous.models.length !== roles.length) throw new Error()
      for (const role of roles) {
        const file = await readFile(join(dest, role + '.glb'))
        if (digest(file) !== previous.models.find(model => model.role === role)?.sha256) throw new Error()
      }
      return { state: 'fallback', builtAt: previous.builtAt, message: 'Đang dùng GLB có sẵn. ' + detail }
    } catch {
      return { state: 'failed', message: detail }
    }
  } finally {
    if (stage) await rm(stage, { recursive: true, force: true })
  }
}
