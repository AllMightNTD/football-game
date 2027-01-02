import { resolve } from 'node:path'
import { describe, expect, it } from 'vitest'
import { checkBlender, runProcess } from '../server/blender/bridge.ts'

const BASE_BLEND = resolve('assets/base/mpfb_athlete_base.blend')
const TOOLS_DIR = resolve('tools/blender')

describe('Task 5: High-Res PBR Texture Projection & Baking', () => {
  it('generates Skin_Face, Hair_Cards, Volta_Kit, and Futsal_Shoes PBR materials with Albedo, Normal Map, and Roughness variance', async () => {
    const report = await checkBlender()
    expect(report.status).toBe('ok')
    const expr = [
      'import bpy, sys, json, numpy as np',
      `sys.path.insert(0, r'${TOOLS_DIR}')`,
      'import garments, hair_cards, bake_pbr',
      `bpy.ops.wm.open_mainfile(filepath=r'${BASE_BLEND}', load_ui=False)`,
      'body = bpy.data.objects["Body_Base"]',
      'eyes = [bpy.data.objects["Eyeball.L"], bpy.data.objects["Eyeball.R"]]',
      'preset = {"role": "striker", "number": 10, "gloves": False, "height": 1.82}',
      'parts = garments.build_volta_garments(body, preset)',
      'hair_obj, hair_mat = hair_cards.build_volta_hair(body, target_top_z=1.855, tex_size=512)',
      'parts["Hair_Cards"] = hair_obj',
      'parts["Body_Base"] = body',
      'parts["Eyeball.L"] = eyes[0]',
      'parts["Eyeball.R"] = eyes[1]',
      'mats = bake_pbr.bake_character_pbr(parts, preset, hair_mat=hair_mat, tex_size=512)',
      'out = {}',
      'for name in ("Skin_Face", "Hair_Cards", "Volta_Kit", "Futsal_Shoes"):',
      '    m = mats[name]',
      '    nt = m.node_tree',
      '    bsdf = next(n for n in nt.nodes if n.type == "BSDF_PRINCIPLED")',
      '    has_albedo = bsdf.inputs["Base Color"].is_linked',
      '    has_normal = bsdf.inputs["Normal"].is_linked',
      '    has_rough = bsdf.inputs["Roughness"].is_linked or name == "Hair_Cards"',
      '    imgs = [n.image for n in nt.nodes if n.type == "TEX_IMAGE" and n.image is not None]',
      '    stds = []',
      '    alpha_std = 0.0',
      '    for im in imgs:',
      '        arr = np.empty(im.size[0] * im.size[1] * 4, dtype=np.float32)',
      '        im.pixels.foreach_get(arr)',
      '        rgba = arr.reshape(-1, 4)',
      '        stds.append(float(rgba[:, :3].std()))',
      '        if "Albedo" in im.name and name == "Hair_Cards":',
      '            alpha_std = float(rgba[:, 3].std())',
      '    out[name] = {"albedo": has_albedo, "normal": has_normal, "rough": has_rough, "imgs": len(imgs), "min_std": min(stds) if stds else 0.0, "max_std": max(stds) if stds else 0.0, "alpha_std": alpha_std, "cull": bool(m.use_backface_culling)}',
      'print("PBR_CHECK=" + json.dumps(out))',
    ].join('\n')
    const log = await runProcess(report.path!, ['-b', '--factory-startup', '--python-exit-code', '1', '--python-expr', expr], 90000)
    expect(log.code).toBe(0)
    const match = /^PBR_CHECK=(.+)$/m.exec(log.stdout)
    expect(match).not.toBeNull()
    const info = JSON.parse(match![1]!) as Record<string, { albedo: boolean; normal: boolean; rough: boolean; imgs: number; min_std: number; max_std: number; alpha_std: number; cull: boolean }>
    for (const name of ['Skin_Face', 'Hair_Cards', 'Volta_Kit', 'Futsal_Shoes']) {
      const m = info[name]!
      expect(m.albedo).toBe(true)
      expect(m.normal).toBe(true)
      expect(m.rough).toBe(true)
      expect(m.imgs).toBeGreaterThanOrEqual(2)
      expect(m.min_std).toBeGreaterThan(0.008)
      expect(m.max_std).toBeGreaterThan(0.03)
      if (name === 'Hair_Cards') expect(m.alpha_std).toBeGreaterThan(0.15)
      // Hair_Cards is DoubleSide (cull=false), all opaque materials MUST be FrontSide (cull=true)
      expect(m.cull).toBe(name !== 'Hair_Cards')
    }
  }, 100000)
})
