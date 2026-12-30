import { expect, it } from 'vitest'
import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { checkBlender, parseProbe } from '../server/blender/bridge.ts'
import { validateRigs } from '../server/blender/validate.ts'
import { buildCharacters, inspectGlb, loadSpec } from '../server/blender/characters.ts'
import { buildProps, inspectPitch } from '../server/blender/props.ts'

it('builds and caches the street and loads its fallback independently', async () => {
  const report = await checkBlender()
  const root = await mkdtemp(join(tmpdir(), 'phui-pitch-'))
  try {
    const result = await buildProps(report, false, root)
    expect(result.state, report.stderr).toBe('built')
    inspectPitch(await readFile(join(root, 'props', 'hanoi.glb')))
    expect(await buildProps(report, false, root)).toMatchObject({ state: 'cached', builtAt: result.builtAt })
    expect((await buildProps({ ...report, status: 'skipped' }, false, root)).state).toBe('fallback')
  } finally {
    await rm(root, { recursive: true, force: true })
  }
}, 130000)

it('runs a real background bpy probe with the detected Blender installation', async () => {
  const result = await checkBlender()
  expect(result.status, result.message + '\n' + result.stderr).toBe('ok')
  expect(parseProbe(result.stdout).version).toBe(result.version)
}, 130000)

it('builds real players, reopens Blender sources and invalidates the cache on changes', async () => {
  const report = await checkBlender()
  expect(report.status, report.message).toBe('ok')
  const root = await mkdtemp(join(tmpdir(), 'phui-models-'))
  try {
    const specPath = join(root, 'spec.json')
    const { spec } = await loadSpec('shared/character.spec.json')
    await writeFile(specPath, JSON.stringify(spec))
    const build = () => buildCharacters(report, { root, specPath })
    const result = await build()
    expect(result.state, result.message + report.stderr).toBe('built')
    const output = join(root, 'characters')
    for (const preset of spec.presets) {
      const file = await readFile(join(output, preset.role + '.glb'))
      const model = inspectGlb(file, preset, spec.animations)
      expect(model.clips).toBe(8)
      expect(model.triangles).toBeGreaterThan(100)
      expect(model.bones).toBe(preset.accessories.scarf ? 24 : 23)
    }
    const results = await validateRigs(report.path!, output)
    expect(results).toHaveLength(6)
    expect(results.every(r => r.maxInfluences <= 4 && r.poseChecks >= 8)).toBe(true)
    expect(await build()).toMatchObject({ state: 'cached', builtAt: result.builtAt })
    spec.presets[0]!.team.number = 88
    spec.animations.clips.kick = { frames: 30, speed: .8 }
    await writeFile(specPath, JSON.stringify(spec))
    expect((await build()).state).toBe('built')
    const changed = join(output, spec.presets[0]!.role + '.glb')
    const bytes = await readFile(changed)
    inspectGlb(bytes, spec.presets[0]!, spec.animations)
    await writeFile(specPath, '{}')
    expect((await build()).state).toBe('fallback')
    expect((await readFile(changed)).equals(bytes)).toBe(true)
    await writeFile(specPath, JSON.stringify(spec))
    await writeFile(changed, 'truncated')
    expect((await build()).state).toBe('built')
    inspectGlb(await readFile(changed), spec.presets[0]!, spec.animations)
  } finally {
    await rm(root, { recursive: true, force: true })
  }
}, 340000)
