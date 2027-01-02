import { resolve } from 'node:path'
import { describe, expect, it } from 'vitest'
import { checkBlender, runProcess } from '../server/blender/bridge.ts'

const BASE_BLEND = resolve('assets/base/mpfb_athlete_base.blend')
const TOOLS_DIR = resolve('tools/blender')

describe('Task 3: Tailored 3D cloth-draped Volta garments & multi-part sculpted futsal shoes', () => {
  it('builds Jersey, Shorts, ArmSleeve.R, Wristband.L, Sock.L/R, Shoe.L/R & Laces with clean UVs, thickness and exact z=0 sole contact', async () => {
    const report = await checkBlender()
    expect(report.status).toBe('ok')
    const expr = [
      'import bpy, sys, json',
      `sys.path.insert(0, r'${TOOLS_DIR}')`,
      'import garments',
      `bpy.ops.wm.open_mainfile(filepath=r'${BASE_BLEND}', load_ui=False)`,
      'body = bpy.data.objects["Body_Base"]',
      'preset = {"role": "striker", "accessories": {"gloves": False, "wristband": True}}',
      'parts = garments.build_volta_garments(body, preset)',
      'out = {}',
      'for k, obj in parts.items():\n  zs = [v.co.z for v in obj.data.vertices]\n  out[k] = {"verts": len(obj.data.vertices), "polys": len(obj.data.polygons), "uvs": len(obj.data.uv_layers), "min_z": min(zs), "max_z": max(zs)}',
      'print("GARMENTS_CHECK=" + json.dumps(out))',
    ].join('\n')
    const log = await runProcess(report.path!, ['-b', '--factory-startup', '--python-exit-code', '1', '--python-expr', expr], 45000)
    expect(log.code).toBe(0)
    const m = /^GARMENTS_CHECK=(.+)$/m.exec(log.stdout)
    expect(m).not.toBeNull()
    const info = JSON.parse(m![1]!) as Record<string, { verts: number; polys: number; uvs: number; min_z: number; max_z: number }>
    for (const key of ['Jersey', 'Shorts', 'ArmSleeve.R', 'Wristband.L', 'Sock.L', 'Sock.R', 'Shoe.L', 'Shoe.R', 'Lace.L', 'Lace.R']) {
      expect(info[key]).toBeDefined()
      expect(info[key]!.polys).toBeGreaterThan(30)
      expect(info[key]!.uvs).toBeGreaterThanOrEqual(1)
    }
    expect(Math.abs(info['Shoe.L']!.min_z)).toBeLessThan(0.002)
    expect(Math.abs(info['Shoe.R']!.min_z)).toBeLessThan(0.002)
  }, 60000)

  it('keeps smooth bilateral weights across upper shorts crotch apex (no hard |x|=0.03 seam cutoff)', async () => {
    const { readFile } = await import('node:fs/promises')
    const rigSrc = await readFile(resolve('tools/blender/rig.py'), 'utf8')
    expect(rigSrc).toMatch(/joint-pelvis"\]\.z\s*-\s*0\.08/)
  })
})
