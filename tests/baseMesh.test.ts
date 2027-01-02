import { existsSync } from 'node:fs'
import { resolve } from 'node:path'
import { describe, expect, it } from 'vitest'
import { checkBlender, runProcess } from '../server/blender/bridge.ts'

const BASE_BLEND = resolve('assets/base/mpfb_athlete_base.blend')

describe('Task 2: CC0 realistic anatomical human base mesh (MPFB2)', () => {
  it('generates assets/base/mpfb_athlete_base.blend with quad anatomy, eyeballs, UVs, and exact 1.82m ground contact', async () => {
    expect(existsSync(BASE_BLEND)).toBe(true)
    const report = await checkBlender()
    expect(report.status).toBe('ok')
    const expr = [
      'import bpy, json',
      `bpy.ops.wm.open_mainfile(filepath=r'${BASE_BLEND}', load_ui=False)`,
      'body = bpy.data.objects["Body_Base"]',
      'el = bpy.data.objects["Eyeball.L"]',
      'er = bpy.data.objects["Eyeball.R"]',
      'zs = [v.co.z for v in body.data.vertices]',
      'quads = sum(1 for p in body.data.polygons if len(p.vertices) == 4)',
      'joints = json.loads(body["landmarks"])',
      'print("BASE_CHECK=" + json.dumps({"verts": len(body.data.vertices), "quads": quads, "uvs": len(body.data.uv_layers), "min_z": min(zs), "max_z": max(zs), "eye_l": len(el.data.vertices), "eye_r": len(er.data.vertices), "joints": len(joints)}))',
    ].join('; ')
    const log = await runProcess(report.path!, ['-b', '--factory-startup', '--python-exit-code', '1', '--python-expr', expr], 20000)
    expect(log.code).toBe(0)
    const match = /^BASE_CHECK=(.+)$/m.exec(log.stdout)
    expect(match).not.toBeNull()
    const info = JSON.parse(match![1]!) as {
      verts: number; quads: number; uvs: number; min_z: number; max_z: number; eye_l: number; eye_r: number; joints: number
    }
    expect(info.quads).toBeGreaterThanOrEqual(8000)
    expect(info.uvs).toBeGreaterThanOrEqual(1)
    expect(Math.abs(info.min_z)).toBeLessThan(0.002)
    expect(Math.abs(info.max_z - 1.82)).toBeLessThan(0.008)
    expect(info.eye_l).toBeGreaterThan(60)
    expect(info.eye_r).toBeGreaterThan(60)
    expect(info.joints).toBeGreaterThanOrEqual(45)
  }, 30000)
})
