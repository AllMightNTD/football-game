"""Build photorealistic game-ready 3D Volta Live footballers (MPFB2 + tailored garments + Hair Cards + PBR + 58-bone rig)."""

from __future__ import annotations

import argparse
import json
import struct
import sys
from pathlib import Path

import bpy
from mathutils import Vector

sys.dont_write_bytecode = True
THIS_DIR = Path(__file__).resolve().parent
ROOT_DIR = THIS_DIR.parents[1]
BASE_BLEND = ROOT_DIR / "assets" / "base" / "mpfb_athlete_base.blend"
sys.path.insert(0, str(THIS_DIR))

import bake_pbr
import garments
import hair_cards
import motion
import rig


def _patch_glb_hair_alpha_mask(glb_path: Path) -> None:
    """Set Hair_Cards material alphaMode='MASK', alphaCutoff=0.42 in the glTF 2.0 JSON chunk."""
    raw = glb_path.read_bytes()
    json_len = struct.unpack_from("<I", raw, 12)[0]
    json_end = 20 + json_len
    doc = json.loads(raw[20:json_end].decode("utf-8"))
    changed = False
    for mat in doc.get("materials", []):
        if mat.get("name") == "Hair_Cards":
            mat["alphaMode"] = "MASK"
            mat["alphaCutoff"] = 0.42
            changed = True
    if not changed:
        return
    new_json = json.dumps(doc, separators=(",", ":")).encode("utf-8")
    pad = (-len(new_json)) % 4
    new_json += b" " * pad
    bin_chunk = raw[json_end:]
    total_len = 20 + len(new_json) + len(bin_chunk)
    header = struct.pack("<4sIII4s", b"glTF", 2, total_len, len(new_json), b"JSON")
    glb_path.write_bytes(header + new_json + bin_chunk)


def _decimate_mesh(obj: bpy.types.Object, ratio: float, protect_z_above: float | None = None) -> None:
    """Clean UV-preserving collapse decimation targeting the 12K-16K game-ready triangle budget."""
    if obj is None or obj.type != "MESH" or len(obj.data.polygons) < 120:
        return
    vg_name = None
    if protect_z_above is not None:
        vg_name = "__ProtectDetail"
        vg = obj.vertex_groups.new(name=vg_name)
        protected = [v.index for v in obj.data.vertices if v.co.z >= protect_z_above or abs(v.co.x) >= 0.47]
        if protected:
            vg.add(protected, 1.0, 'REPLACE')
    bpy.ops.object.select_all(action='DESELECT')
    obj.select_set(True)
    bpy.context.view_layer.objects.active = obj
    mod = obj.modifiers.new("GameRetopo", 'DECIMATE')
    mod.decimate_type = 'COLLAPSE'
    mod.ratio = ratio
    mod.use_collapse_triangulate = False
    if vg_name is not None:
        mod.vertex_group = vg_name
        mod.invert_vertex_group = True
    bpy.ops.object.modifier_apply(modifier=mod.name)
    if vg_name is not None and vg_name in obj.vertex_groups:
        obj.vertex_groups.remove(obj.vertex_groups[vg_name])
    obj.select_set(False)
    for p in obj.data.polygons:
        p.use_smooth = True


def _scale_all_meshes(objs: list[bpy.types.Object], scale: float, z_shift: float) -> None:
    """Apply exact uniform scale & ground shift directly in mesh vertex space (identity world transforms!)."""
    for obj in objs:
        if obj.type != "MESH":
            continue
        for v in obj.data.vertices:
            v.co.x *= scale
            v.co.y *= scale
            v.co.z = (v.co.z + z_shift) * scale
        obj.data.update()


def build_role(preset: dict, animations: dict, out: Path, tex_size: int = 1024) -> dict:
    """Build, rig, animate, validate, and export one photorealistic Volta footballer role (.blend + Draco .glb)."""
    role = preset["role"]
    target_h = float(preset["bodyType"]["height"])
    acc = preset.get("accessories", {})
    is_gk = bool(acc.get("gloves", False))

    # 1. Load clean frozen CC0 MPFB2 athlete base mesh
    bpy.ops.wm.open_mainfile(filepath=str(BASE_BLEND), load_ui=False)
    bpy.context.preferences.filepaths.save_version = 0
    bpy.context.preferences.filepaths.file_preview_type = 'NONE'
    scene = bpy.context.scene
    scene.unit_settings.system = 'METRIC'
    scene.unit_settings.scale_length = 1.0

    for helper in ("Scalp_Guide", "Tights_Guide"):
        if helper in bpy.data.objects:
            bpy.data.objects.remove(bpy.data.objects[helper], do_unlink=True)

    body = bpy.data.objects["Body_Base"]
    eye_l = bpy.data.objects["Eyeball.L"]
    eye_r = bpy.data.objects["Eyeball.R"]

    # Keep a full unculled manifold copy strictly for clean automatic bone-heat solving & weight transfer!
    body_ref_mesh = body.data.copy()
    body_ref_mesh.name = "Body_WeightRef_Mesh"
    body_ref = bpy.data.objects.new("Body_WeightRef", body_ref_mesh)
    bpy.context.collection.objects.link(body_ref)

    # 2. Tailor 3D garments & sculpted multi-part futsal shoes (and GK gloves if keeper)
    parts_map = garments.build_volta_garments(body, preset)

    # 3. Build layered alpha-mapped frosted curly Hair Cards (512x512 RGBA PNG cuts GLB by >800 KB while staying 5x supersampled!)
    hair_seed = 10 if role == "striker" else (4 if role == "defender" else 1)
    hair_obj, hair_mat = hair_cards.build_volta_hair(body, target_top_z=1.855, tex_size=512, seed=hair_seed)

    # 4. Cull completely hidden body faces under opaque garments to eliminate skin poke-through & cut tris
    lm_raw = {k: Vector(v) for k, v in json.loads(body["landmarks"]).items()}
    garments.cull_occluded_body(body, lm_raw, has_comp_sleeve=not is_gk, has_gloves=is_gk)

    parts_map["Body_Base"] = body
    parts_map["Eyeball.L"] = eye_l
    parts_map["Eyeball.R"] = eye_r
    parts_map["Hair_Cards"] = hair_obj

    # 5. Bake & assign all 4 high-res PBR materials (Skin_Face, Hair_Cards, Volta_Kit, Futsal_Shoes)
    pbr_preset = {
        "role": role,
        "number": int(preset["team"]["number"]),
        "accessories": acc,
        "height": target_h,
    }
    bake_pbr.bake_character_pbr(parts_map, pbr_preset, hair_mat=hair_mat, tex_size=tex_size)

    # 5b. Uniform UV-preserving decimation across all islands (NEVER vertex-group inverted, which starves isolated knee islands!)
    _decimate_mesh(body, ratio=0.52, protect_z_above=None)
    _decimate_mesh(eye_l, ratio=0.30)
    _decimate_mesh(eye_r, ratio=0.30)
    for gname, r_dec in (("Jersey", 0.44), ("Shorts", 0.44), ("ArmSleeve.R", 0.46), ("Sock.L", 0.46), ("Sock.R", 0.46), ("Glove.L", 0.50), ("Glove.R", 0.50), ("Shoe.L", 0.72), ("Shoe.R", 0.72)):
        if gname in parts_map:
            _decimate_mesh(parts_map[gname], ratio=r_dec)

    # Guard against accidental island collapse: both bare knees MUST retain dense anatomical skin vertices!
    knee_l_v = sum(1 for v in body.data.vertices if v.co.x > 0.04 and 0.42 <= v.co.z <= 0.62)
    knee_r_v = sum(1 for v in body.data.vertices if v.co.x < -0.04 and 0.42 <= v.co.z <= 0.62)
    if knee_l_v < 80 or knee_r_v < 80:
        raise ValueError(f"{role}: knee mesh collapsed after decimation (L={knee_l_v}, R={knee_r_v})")

    # 6. Normalize exact ground contact (min_z = 0.000000) and exact preset height (max_z = target_h)
    runtime_parts = list(parts_map.values())
    all_z = [v.co.z for o in runtime_parts for v in o.data.vertices]
    raw_min_z = min(all_z)
    raw_max_z = max(all_z)
    scale = target_h / max(1e-6, raw_max_z - raw_min_z)
    _scale_all_meshes(runtime_parts + [body_ref], scale=scale, z_shift=-raw_min_z)

    bpy.context.view_layer.update()
    check_z = [v.co.z for o in runtime_parts for v in o.data.vertices]
    if abs(min(check_z)) > 1e-4 or abs(max(check_z) - target_h) > 1e-4:
        raise ValueError(f"{role}: height normalization error min={min(check_z):.6f} max={max(check_z):.6f} target={target_h:.6f}")

    # 7. Bind to 58-bone anatomical armature & transfer smooth heat weights to all garments!
    scene["character"] = json.dumps(preset, ensure_ascii=False)
    armature_obj, stats = rig.bind_character(body, body_ref, runtime_parts, preset, scale=scale)

    # Delete temporary manifold weight reference cleanly before saving .blend
    bpy.data.objects.remove(body_ref, do_unlink=True)
    if body_ref_mesh.users == 0:
        bpy.data.meshes.remove(body_ref_mesh)

    armature_obj["binding"] = json.dumps(stats)
    armature_obj["tips"] = {b.name: b.length for b in armature_obj.data.bones if not b.children and b.use_deform}

    # 8. Bake all 8 24fps football actions driving all 58 bones
    motion.bake(target_h, armature_obj, animations)

    # Save clean editable source .blend with packed PBR maps and separate garments
    bpy.ops.wm.save_as_mainfile(filepath=str(out / f"{role}.blend"), compress=True, copy=True)

    # 9. Merge into 1 multi-material SkinnedMesh (4 PBR primitives: Skin_Face, Hair_Cards, Volta_Kit, Futsal_Shoes)
    bpy.ops.object.select_all(action='DESELECT')
    for part in runtime_parts:
        part.select_set(True)
    bpy.context.view_layer.objects.active = body
    bpy.ops.object.join()
    merged = bpy.context.active_object
    rig.validate(armature_obj, [merged])

    merged.name = role
    merged.data.name = role
    merged["displayName"] = preset["team"]["displayName"]
    merged["number"] = int(preset["team"]["number"])
    merged["role"] = role
    merged["height"] = target_h
    merged["skills"] = ",".join(preset["skills"])

    # Remove unused orphan images (e.g. reference flat-lay JPEG) so they don't bloat the GLB!
    for img in list(bpy.data.images):
        if img.users == 0:
            bpy.data.images.remove(img)

    # 10. Export Draco-compressed glTF 2.0 GLB with tangents + PBR Albedo/Normal/Roughness!
    glb_path = out / f"{role}.glb"
    bpy.ops.export_scene.gltf(
        filepath=str(glb_path),
        export_format='GLB',
        export_apply=True,
        export_tangents=True,
        export_image_format='JPEG',
        export_image_quality=80,
        export_animations=True,
        export_animation_mode='ACTIONS',
        export_frame_range=False,
        export_anim_single_armature=True,
        export_force_sampling=True,
        export_optimize_animation_size=True,
        export_optimize_animation_keep_anim_armature=False,
        export_extras=True,
        export_yup=True,
        export_skins=True,
        export_all_influences=False,
        export_def_bones=False,
        export_draco_mesh_compression_enable=True,
        export_draco_mesh_compression_level=6,
        export_draco_position_quantization=14,
        export_draco_texcoord_quantization=12,
        export_draco_generic_quantization=14,
    )

    # Enforce glTF 2.0 core alphaMode='MASK' (alphaCutoff=0.42) on Hair_Cards so WebGL2 & EEVEE
    # never suffer BLEND depth-sorting occlusion of outer frosted curls behind the inner dark cap!
    _patch_glb_hair_alpha_mask(glb_path)

    tris = sum(len(p.vertices) - 2 for p in merged.data.polygons)
    return {
        "role": role,
        "height": target_h,
        "parts": len(runtime_parts),
        "vertices": len(merged.data.vertices),
        "triangles": tris,
        "clips": len(bpy.data.actions),
        **stats,
    }


def main() -> None:
    parser = argparse.ArgumentParser()
    parser.add_argument("--spec", required=True, type=Path)
    parser.add_argument("--out", required=True, type=Path)
    args = parser.parse_args(sys.argv[sys.argv.index("--") + 1:])
    spec = json.loads(args.spec.read_text(encoding="utf-8-sig"))
    out = args.out.resolve()
    out.mkdir(parents=True, exist_ok=True)
    generated = []
    for preset in spec["presets"]:
        if preset["role"] not in ("goalkeeper", "defender", "striker"):
            raise ValueError("Unsupported role")
        generated.append(build_role(preset, spec["animations"], out, tex_size=1024))
    print("PHUI_MODELS=" + json.dumps(generated), flush=True)


if __name__ == "__main__":
    main()
