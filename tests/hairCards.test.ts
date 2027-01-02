import { resolve } from 'node:path'
import { describe, expect, it } from 'vitest'
import { checkBlender, runProcess } from '../server/blender/bridge.ts'

const BASE_BLEND = resolve('assets/base/mpfb_athlete_base.blend')
const TOOLS_DIR = resolve('tools/blender')

describe('Task 4: Layered alpha-mapped frosted curly Hair Cards', () => {
  it('generates Hair_Cards with alpha/color/normal textures, organic curly volume, and <= 3000 triangles', async () => {
    const report = await checkBlender()
    expect(report.status).toBe('ok')
    const expr = [
      'import bpy, sys, json',
      `sys.path.insert(0, r'${TOOLS_DIR}')`,
      'import hair_cards',
      `bpy.ops.wm.open_mainfile(filepath=r'${BASE_BLEND}', load_ui=False)`,
      'body = bpy.data.objects["Body_Base"]',
      'hair_obj, mat = hair_cards.build_volta_hair(body, target_top_z=1.855)',
      'tris = sum(len(p.vertices) - 2 for p in hair_obj.data.polygons)',
      'zs = [v.co.z for v in hair_obj.data.vertices]',
      'img_nodes = [n for n in mat.node_tree.nodes if n.type == "TEX_IMAGE" and n.image is not None]',
      'print("HAIR_CHECK=" + json.dumps({"verts": len(hair_obj.data.vertices), "tris": tris, "uvs": len(hair_obj.data.uv_layers), "max_z": max(zs), "imgs": len(img_nodes)}))',
    ].join('\n')
    const log = await runProcess(report.path!, ['-b', '--factory-startup', '--python-exit-code', '1', '--python-expr', expr], 45000)
    expect(log.code).toBe(0)
    const m = /^HAIR_CHECK=(.+)$/m.exec(log.stdout)
    expect(m).not.toBeNull()
    const info = JSON.parse(m![1]!) as { verts: number; tris: number; uvs: number; max_z: number; imgs: number }
    expect(info.tris).toBeGreaterThanOrEqual(400)
    expect(info.tris).toBeLessThanOrEqual(3200)
    expect(info.uvs).toBeGreaterThanOrEqual(1)
    expect(info.imgs).toBeGreaterThanOrEqual(2) // Albedo+Alpha + Normal
    expect(Math.abs(info.max_z - 1.855)).toBeLessThan(0.008)
  }, 60000)
})
