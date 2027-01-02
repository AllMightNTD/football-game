"""Generate the frozen CC0 realistic athletic male base mesh using MPFB2 in Blender 5.3."""

from __future__ import annotations

import importlib
import json
import math
import os
import sys
from pathlib import Path

import bmesh
import bpy
from mathutils import Vector


def _import_mpfb(suffix: str, attr: str):
    for name in list(sys.modules):
        if name.endswith(suffix):
            return getattr(importlib.import_module(name), attr)
    raise RuntimeError(f"MPFB2 extension not loaded (missing {suffix}). Install via: blender --online-mode --command extension install mpfb --enable")


def _vg_centroid_and_radius(obj: bpy.types.Object, vg_name: str) -> tuple[list[float], float] | None:
    vg = obj.vertex_groups.get(vg_name)
    if vg is None:
        return None
    idx = vg.index
    pts = [v.co.copy() for v in obj.data.vertices if any(g.group == idx and g.weight > 0.5 for g in v.groups)]
    if not pts:
        return None
    center = sum(pts, Vector((0.0, 0.0, 0.0))) / len(pts)
    radius = sum((p - center).length for p in pts) / len(pts)
    return [center.x, center.y, center.z], radius


def _extract_vg_copy(src: bpy.types.Object, vg_name: str, new_name: str) -> bpy.types.Object:
    """Duplicate only faces belonging to vg_name into a clean standalone guide mesh."""
    copy_mesh = src.data.copy()
    copy_obj = bpy.data.objects.new(new_name, copy_mesh)
    bpy.context.collection.objects.link(copy_obj)
    vg = src.vertex_groups.get(vg_name)
    if vg is None:
        return copy_obj
    idx = vg.index
    keep = {v.index for v in src.data.vertices if any(g.group == idx and g.weight > 0.5 for g in v.groups)}
    bm = bmesh.new()
    bm.from_mesh(copy_mesh)
    bm.verts.ensure_lookup_table()
    to_del = [v for v in bm.verts if v.index not in keep]
    if to_del:
        bmesh.ops.delete(bm, geom=to_del, context='VERTS')
    bm.to_mesh(copy_mesh)
    bm.free()
    copy_mesh.update()
    return copy_obj


def _make_eyeball(name: str, center: Vector, radius: float) -> bpy.types.Object:
    """Build a smooth UV sphere oriented with its pole facing -Y (forward gaze) for crisp iris/cornea mapping."""
    bpy.ops.mesh.primitive_uv_sphere_add(segments=24, ring_count=16, radius=radius, location=(0, 0, 0))
    eye = bpy.context.active_object
    eye.name = name
    eye.data.name = name
    # Rotate sphere +90 deg around X so the north pole (+Z) points directly forward along -Y!
    eye.rotation_euler = (math.pi / 2.0, 0.0, 0.0)
    eye.location = center
    bpy.ops.object.transform_apply(location=True, rotation=True, scale=True)
    for poly in eye.data.polygons:
        poly.use_smooth = True
    return eye


def build_base_mesh(out_blend: Path, target_height: float = 1.818) -> dict:
    # Start clean scene keeping installed extensions enabled
    bpy.ops.wm.read_homefile(use_empty=True)
    scene = bpy.context.scene
    scene.unit_settings.system = 'METRIC'
    scene.unit_settings.scale_length = 1.0

    HumanService = _import_mpfb("mpfb.services.humanservice", "HumanService")
    TargetService = _import_mpfb("mpfb.services.targetservice", "TargetService")
    LocationService = _import_mpfb("mpfb.services.locationservice", "LocationService")

    # Realistic athletic 22-year-old mixed-heritage male footballer proportions matching reference photo
    macro = {
        "gender": 1.0,
        "age": 0.44,
        "muscle": 0.80,
        "weight": 0.42,
        "proportions": 0.65,
        "height": 0.65,
        "cupsize": 0.5,
        "firmness": 0.85,
        "race": {"asian": 0.10, "caucasian": 0.42, "african": 0.48},
    }
    human = HumanService.create_human(
        mask_helpers=True,
        detailed_helpers=True,
        extra_vertex_groups=True,
        feet_on_ground=True,
        scale=0.1,
        macro_detail_dict=macro,
    )

    # Apply anatomical facial & physique morph targets matching the reference athlete
    targets_root = Path(LocationService.get_mpfb_data("targets"))
    morphs = [
        ("chin/chin-bones-incr.target.gz", 0.42),
        ("chin/chin-prominent-incr.target.gz", 0.18),
        ("head/head-rectangular.target.gz", 0.22),
        ("head/head-fat-decr.target.gz", 0.36),
        ("cheek/l-cheek-bones-incr.target.gz", 0.44),
        ("cheek/r-cheek-bones-incr.target.gz", 0.44),
        ("eyebrows/eyebrows-trans-down.target.gz", 0.28),
        ("mouth/mouth-cupidsbow-incr.target.gz", 0.32),
        ("nose/nose-flaring-incr.target.gz", 0.16),
        ("torso/measure-shoulder-dist-incr.target.gz", 0.28),
        ("torso/measure-hips-circ-decr.target.gz", 0.15),
    ]
    for rel, weight in morphs:
        path = targets_root / rel
        if path.exists():
            TargetService.load_target(human, str(path), weight=weight)

    TargetService.bake_targets(human)
    bpy.context.view_layer.update()

    # Record exact anatomical joint centroids & eye socket specs BEFORE removing helper geometry
    raw_landmarks: dict[str, list[float]] = {}
    eye_specs: dict[str, tuple[list[float], float]] = {}
    for vg in human.vertex_groups:
        if vg.name.startswith("joint-"):
            res = _vg_centroid_and_radius(human, vg.name)
            if res is not None:
                raw_landmarks[vg.name] = res[0]
        elif vg.name in ("helper-l-eye", "helper-r-eye"):
            res = _vg_centroid_and_radius(human, vg.name)
            if res is not None:
                eye_specs[vg.name] = res

    # Extract scalp hair cap guide BEFORE removing helpers
    scalp_guide = _extract_vg_copy(human, "helper-hair", "Scalp_Guide")
    tights_guide = _extract_vg_copy(human, "helper-tights", "Tights_Guide")

    # Strip HelperGeometry & JointCubes from the main body mesh so ONLY clean anatomical body quads remain
    for mod in list(human.modifiers):
        human.modifiers.remove(mod)
    body_vg = human.vertex_groups.get("body")
    body_idx = body_vg.index
    keep_verts = {v.index for v in human.data.vertices if any(g.group == body_idx and g.weight > 0.5 for g in v.groups)}

    bm = bmesh.new()
    bm.from_mesh(human.data)
    bm.verts.ensure_lookup_table()
    to_remove = [v for v in bm.verts if v.index not in keep_verts]
    if to_remove:
        bmesh.ops.delete(bm, geom=to_remove, context='VERTS')
    bm.to_mesh(human.data)
    bm.free()

    # Clear helper/joint vertex groups from Body_Base so mesh stays lightweight and clean
    for vg in list(human.vertex_groups):
        if vg.name not in ("body", "Left", "Right", "Mid"):
            human.vertex_groups.remove(vg)

    # Normalize exact standing height & sole contact z = 0.000 across body, guides, landmarks & eyes
    zs = [v.co.z for v in human.data.vertices]
    min_z, max_z = min(zs), max(zs)
    cur_h = max_z - min_z
    scale = target_height / cur_h

    def xform(pt: Vector) -> Vector:
        return Vector((pt.x * scale, pt.y * scale, (pt.z - min_z) * scale))

    for obj in (human, scalp_guide, tights_guide):
        for v in obj.data.vertices:
            v.co = xform(v.co)
        obj.data.update()
        for poly in obj.data.polygons:
            poly.use_smooth = True

    landmarks: dict[str, list[float]] = {}
    for k, pt in raw_landmarks.items():
        v = xform(Vector(pt))
        landmarks[k] = [round(v.x, 6), round(v.y, 6), round(v.z, 6)]

    # Build anatomical Eyeball.L and Eyeball.R seated precisely inside the sculpted eye sockets
    eyeballs = []
    for key, ename in (("helper-l-eye", "Eyeball.L"), ("helper-r-eye", "Eyeball.R")):
        center_raw, rad_raw = eye_specs[key]
        c = xform(Vector(center_raw))
        r = rad_raw * scale * 0.96
        eyeballs.append(_make_eyeball(ename, c, r))

    human.name = "Body_Base"
    human.data.name = "Body_Base"
    human["landmarks"] = json.dumps(landmarks)
    human["height"] = target_height

    # Clean out unused temporary data blocks & hide helper guides from viewport render
    scalp_guide.hide_render = True
    tights_guide.hide_render = True

    out_blend.parent.mkdir(parents=True, exist_ok=True)
    bpy.ops.wm.save_as_mainfile(filepath=str(out_blend), compress=True, copy=True)

    final_zs = [v.co.z for v in human.data.vertices]
    quads = sum(1 for p in human.data.polygons if len(p.vertices) == 4)
    return {
        "verts": len(human.data.vertices),
        "quads": quads,
        "min_z": min(final_zs),
        "max_z": max(final_zs),
        "landmarks": len(landmarks),
    }


def main() -> None:
    out_blend = Path(sys.argv[sys.argv.index("--") + 1]) if "--" in sys.argv else Path("assets/base/mpfb_athlete_base.blend")
    stats = build_base_mesh(out_blend.resolve())
    print("BASE_BUILT=" + json.dumps(stats), flush=True)


if __name__ == "__main__":
    main()
