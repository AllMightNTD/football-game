import { readFile } from 'node:fs/promises'
import { describe, expect, it } from 'vitest'
import { buildCharacters, digest, inspectGlb, loadSpec } from '../server/blender/characters.ts'
import { initialReport } from '../server/blender/bridge.ts'
import { characterSpec } from '../shared/character.ts'

const { spec, hash } = await loadSpec('shared/character.spec.json')

describe('character specification', () => {
  it('loads the roles and skill codes from the checked-in JSON', () => {
    expect(spec.presets.map(p => p.role).sort()).toEqual(['defender', 'goalkeeper', 'striker'])
    expect(hash).toMatch(/^[a-f0-9]{64}$/)
    expect(digest('changed')).not.toBe(hash)
  })

  it('rejects an extra color, invalid hex values and missing swatches', () => {
    for (const palette of [
      { ...spec.palette, gray: '#787878' }, { ...spec.palette, red: 'none' }, { ink: '#000000' },
    ]) expect(characterSpec.safeParse({ ...spec, palette }).success).toBe(false)
  })

  it('requires eight timed actions at 24 fps and a shorter sprint', () => {
    const { clips } = spec.animations
    for (const animations of [
      { fps: 30, clips }, { fps: 24, clips: { ...clips, hit: undefined } },
      { fps: 24, clips: { ...clips, sprint: { frames: 24, speed: 1 } } },
      { fps: 24, clips: { ...clips, dive: { frames: 32, speed: 0 } } },
    ]) expect(characterSpec.safeParse({ ...spec, animations }).success).toBe(false)
  })

  it('rejects duplicate roles, impossible sizes, invalid numbers and skill IDs', () => {
    const first = spec.presets[0]!
    for (const invalid of [
      { role: spec.presets[1]!.role }, { role: '../outside' },
      { bodyType: { ...first.bodyType, height: -1 } },
      { bodyType: { ...first.bodyType, legLength: 1.07 } },
      { team: { ...first.team, number: 100 } }, { skills: ['speedBurst', 'speedBurst'] },
      { skills: ['Sút xa'] }, { outfit: { ...first.outfit, shirtColor: 'cyan' } },
    ]) {
      const presets = [{ ...first, ...invalid }, ...spec.presets.slice(1)]
      expect(characterSpec.safeParse({ ...spec, presets }).success).toBe(false)
    }
  })
})

describe('skinned GLB assets', () => {
  it('rejects renamed joints, unbound meshes, missing weight/tangent/normal PBR attributes, and Hair_Cards BLEND regression', async () => {
    const preset = spec.presets[0]!
    const file = await readFile('assets/characters/' + preset.role + '.glb')
    const end = file.readUInt32LE(12) + 20
    for (const [before, after] of [
      ['"Ball.Anchor"', '"Ball.Missed"'],
      ['"skin":0', '"skin":5'],
      ['"WEIGHTS_0"', '"WEIGHTS_1"'],
      ['"JOINTS_0"', '"JOINTS_1"'],
      ['"TANGENT"', '"TANGENX"'],
      ['"normalTexture"', '"normalTexturX"'],
      ['"alphaMode":"MASK"', '"alphaMode":"BLEN"'],
      ['"inverseBindMatrices"', '"invalidBindMatrices"'],
    ] as const) {
      const invalid = Buffer.from(file)
      const json = file.toString('utf8', 20, end).replace(before, after)
      expect(json).not.toBe(file.toString('utf8', 20, end))
      expect(invalid.write(json, 20)).toBe(end - 20)
      expect(() => inspectGlb(invalid, preset, spec.animations)).toThrow()
    }
  })

  it('rejects a renamed action, timing drift and an unmatched final pose', async () => {
    const preset = spec.presets[0]!
    const file = await readFile('assets/characters/' + preset.role + '.glb')
    const end = file.readUInt32LE(12) + 20
    const json = file.toString('utf8', 20, end)
    const doc = JSON.parse(json)
    const renamed = Buffer.from(file)
    renamed.write(json.replace('"name":"kick"', '"name":"miss"'), 20)
    const inspect = (bytes: Buffer) => inspectGlb(bytes, preset, spec.animations)
    expect(() => inspect(renamed)).toThrow()
    const { samplers, channels } = doc.animations[0]
    const { input, output } = samplers[channels.find((c: {target: {path: string}}) =>
      c.target.path === 'translation').sampler]
    for (const [id, size, reason] of [[input, 4, 'nhịp phát'], [output, 12, 'Khung cuối']] as const) {
      const acc = doc.accessors[id]
      const view = doc.bufferViews[acc.bufferView]
      const last = end + 8 + (view.byteOffset ?? 0) + (acc.byteOffset ?? 0) + (acc.count - 1) * size
      const broken = Buffer.from(file)
      broken.writeFloatLE(file.readFloatLE(last) + .05, last)
      expect(() => inspect(broken)).toThrow(reason)
    }
  })

  it('supports the shipped models without Blender', async () => {
    const status = await buildCharacters(initialReport(true))
    expect(status.state).toBe('fallback')
    for (const preset of spec.presets) {
      const file = await readFile('assets/characters/' + preset.role + '.glb')
      const result = inspectGlb(file, preset, spec.animations)
      expect(result.bones).toBe(58 + Number(preset.accessories.scarf))
      expect(result.clips).toBe(8)
      expect(result.triangles).toBeGreaterThan(0)
      expect(result.bytes).toBeLessThan(3_500_000)
      expect(() => inspectGlb(file.subarray(0, file.length - 4), preset, spec.animations)).toThrow()
    }
  })

  it('tracks reference jersey texture in build cache key and disposes RoomEnvironment in pitchView', async () => {
    const charSrc = await readFile('server/blender/characters.ts', 'utf8')
    expect(charSrc).toContain('assets/reference/volta_jersey_flat.jpg')
    const pitchSrc = await readFile('client/src/pitch.ts', 'utf8')
    expect(pitchSrc).toMatch(/envScene\.dispose\(\)/)
  })
})
