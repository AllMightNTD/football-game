"""Create and bind the 58-bone anatomical football armature onto MPFB2 + tailored garments."""

from __future__ import annotations

import json
import math
from typing import Any

import bpy
from mathutils import Vector

Point = tuple[float, float, float]
Weights = dict[str, float]
SIDES = ((1, ".L"), (-1, ".R"))
FINGERS = ("Thumb", "Index", "Middle", "Ring", "Pinky")
PHALANGES = ("1", "2", "3")

# MPFB2 finger landmark index mapping (finger-1 = Thumb .. finger-5 = Pinky)
_MPFB_FINGER_IDX = {
    "Thumb": 1,
    "Index": 2,
    "Middle": 3,
    "Ring": 4,
    "Pinky": 5,
}


def _scaled_landmarks(body: bpy.types.Object, scale: float) -> dict[str, Vector]:
    raw = json.loads(body["landmarks"])
    return {k: Vector((v[0] * scale, v[1] * scale, v[2] * scale)) for k, v in raw.items()}


def armature(body: bpy.types.Object, preset: dict[str, Any], scale: float) -> bpy.types.Object:
    """Build the exact 58-bone anatomical football armature (59 with scarf) at scaled MPFB2 landmarks."""
    lm = _scaled_landmarks(body, scale)
    k = scale

    data = bpy.data.armatures.new("Football")
    rig = bpy.data.objects.new("Rig", data)
    bpy.context.collection.objects.link(rig)
    rig.show_in_front = True
    bpy.ops.object.select_all(action='DESELECT')
    rig.select_set(True)
    bpy.context.view_layer.objects.active = rig
    bpy.ops.object.mode_set(mode='EDIT')

    def add(name: str, parent: str | None, start: Vector | Point, end: Vector | Point, deform: bool = True) -> None:
        s = Vector(start)
        e = Vector(end)
        if (e - s).length < 1e-4:
            e = s + Vector((0.0, -0.02, 0.0))
        bone = data.edit_bones.new(name)
        bone.head, bone.tail = s, e
        bone.use_deform = deform
        if parent:
            bone.parent = data.edit_bones[parent]
            bone.use_connect = (bone.head - bone.parent.tail).length < 1e-5
        axis = Vector((0, 0, 1)) if abs(e.y - s.y) > 0.06 * k else Vector((0, -1, 0))
        bone.align_roll(axis)

    # Exact Hips & Spine chain matching MPFB2 anatomy and shared/shotPose.ts anchorAt()!
    pelvis = Vector((0.0, -0.0067 * k, 0.9915 * k))
    sp4 = lm["joint-spine-4"]
    sp3 = lm["joint-spine-3"]
    sp2 = lm["joint-spine-2"]
    sp1 = lm["joint-spine-1"]
    neck = lm["joint-neck"]
    head = lm["joint-head"]
    head_top = lm["joint-head-2"]
    jaw_tip = lm["joint-jaw"]
    jaw_hinge = Vector((0.0, head.y - 0.012 * k, head.z - 0.030 * k))

    add("Root", None, (0, 0, 0), (0, 0, 0.12 * k), False)
    add("Hips", "Root", pelvis, sp4)
    add("Spine", "Hips", sp4, sp3)
    add("Spine1", "Spine", sp3, sp2)
    add("Spine2", "Spine1", sp2, sp1)
    add("Chest", "Spine2", sp1, neck)
    add("Neck", "Chest", neck, head)
    add("Head", "Neck", head, head_top)
    add("Jaw", "Head", jaw_hinge, jaw_tip)
    add("Eye.L", "Head", lm["joint-l-eye"], lm["joint-l-eye-target"])
    add("Eye.R", "Head", lm["joint-r-eye"], lm["joint-r-eye-target"])

    for sign, suffix in SIDES:
        s_tag = "l" if sign > 0 else "r"
        clav = lm[f"joint-{s_tag}-clavicle"]
        sh = lm[f"joint-{s_tag}-shoulder"]
        el = lm[f"joint-{s_tag}-elbow"]
        ha = lm[f"joint-{s_tag}-hand"]
        ha2 = lm[f"joint-{s_tag}-hand-2"]

        add("Shoulder" + suffix, "Chest", clav, sh)
        add("UpperArm" + suffix, "Shoulder" + suffix, sh, el)
        add("LowerArm" + suffix, "UpperArm" + suffix, el, ha)
        add("Hand" + suffix, "LowerArm" + suffix, ha, ha2)

        for fname in FINGERS:
            fidx = _MPFB_FINGER_IDX[fname]
            p1 = lm[f"joint-{s_tag}-finger-{fidx}-1"]
            p2 = lm[f"joint-{s_tag}-finger-{fidx}-2"]
            p3 = lm[f"joint-{s_tag}-finger-{fidx}-3"]
            p4 = lm[f"joint-{s_tag}-finger-{fidx}-4"]
            add(f"{fname}1{suffix}", "Hand" + suffix, p1, p2)
            add(f"{fname}2{suffix}", f"{fname}1{suffix}", p2, p3)
            add(f"{fname}3{suffix}", f"{fname}2{suffix}", p3, p4)

        # Exact leg chain matching shared/shotPose.ts anchorAt() to < 0.00001m!
        hip = Vector((sign * 0.1107 * k, 0.0035 * k, 0.9860 * k))
        knee = Vector((sign * 0.1504 * k, -0.0337 * k, 0.5267 * k))
        ankle = Vector((sign * 0.2040 * k, -0.0117 * k, 0.0756 * k))
        toe = Vector((sign * 0.2084 * k, -0.1445 * k, 0.0380 * k))
        toe_tip = Vector((sign * 0.2084 * k, -0.2420 * k, 0.0380 * k))

        add("UpperLeg" + suffix, "Hips", hip, knee)
        add("LowerLeg" + suffix, "UpperLeg" + suffix, knee, ankle)
        add("Foot" + suffix, "LowerLeg" + suffix, ankle, toe)
        add("Toe" + suffix, "Foot" + suffix, toe, toe_tip)
        if suffix == ".R":
            add("Ball.Anchor", "Toe.R", toe_tip, toe_tip + Vector((0.0, -0.045 * k, 0.0)), False)

    if preset.get("accessories", {}).get("scarf", False):
        add("Scarf.Tail", "Chest", (-0.086 * k, 0.121 * k, neck.z), (-0.114 * k, 0.160 * k, neck.z - 0.17 * k))

    bpy.ops.object.mode_set(mode='OBJECT')
    return rig


def normalized(weights: Weights) -> Weights:
    """Prune to glTF 4-influence layout and renormalize."""
    pairs = sorted(
        ((k, v) for k, v in weights.items() if v > 1e-4 and math.isfinite(v)),
        key=lambda item: item[1],
        reverse=True,
    )[:4]
    total = sum(v for _, v in pairs)
    if total <= 1e-8:
        return {}
    return {k: v / total for k, v in pairs}


def blend(a: str, b: str, t: float) -> Weights:
    t = min(1.0, max(0.0, t))
    t = t * t * (3.0 - 2.0 * t)
    return {a: 1.0 - t, b: t}


def _nearest_deform_bones(co: Vector, bones: list[bpy.types.Bone], side_filter: str | None = None) -> Weights:
    """Fallback inverse-distance weighting against bone segments."""
    weights: dict[str, float] = {}
    for bone in bones:
        if not bone.use_deform or bone.name in ("Eye.L", "Eye.R"):
            continue
        if side_filter == ".L" and bone.name.endswith(".R"):
            continue
        if side_filter == ".R" and bone.name.endswith(".L"):
            continue
        delta = bone.tail_local - bone.head_local
        l2 = delta.length_squared + 1e-10
        t = max(0.0, min(1.0, (co - bone.head_local).dot(delta) / l2))
        closest = bone.head_local + delta * t
        d2 = (co - closest).length_squared
        weights[bone.name] = 1.0 / ((0.00015 + d2) ** 2.2)
    return normalized(weights)


def _prune_and_clean_object_weights(
    obj: bpy.types.Object,
    rig: bpy.types.Object,
    lm: dict[str, Vector],
    scale: float,
    protect_face: bool = False,
) -> tuple[int, int]:
    """Ensure every vertex has 1..4 valid deform influences summing to 1.0, stripping cross-side leaks & eye bones."""
    deform_bones = [b for b in rig.data.bones if b.use_deform]
    deform_names = {b.name for b in deform_bones}
    vg_names = [g.name for g in obj.vertex_groups]

    head_c = lm["joint-head"]
    jaw_z = head_c.z - 0.020 * scale
    heat_ok = 0
    fallback_n = 0

    cleaned: list[Weights] = []
    for v in obj.data.vertices:
        co = v.co
        # Determine side filter for clearly lateral limbs/fingers/legs (keep upper shorts crotch seam bilateral above pelvis-8cm!)
        side_f = None
        if abs(co.x) > 0.03 * scale and co.z < lm["joint-pelvis"].z - 0.08 * scale:
            side_f = ".L" if co.x > 0 else ".R"
        elif abs(co.x) > abs(lm["joint-l-shoulder"].x) * 0.85:
            side_f = ".L" if co.x > 0 else ".R"

        # Clean head & jaw weighting on Body_Base so facial skull stays crisp and lower chin moves on Jaw
        if protect_face and co.z > head_c.z - 0.055 * scale:
            if co.z < jaw_z and co.y < head_c.y - 0.035 * scale and abs(co.x) < 0.068 * scale:
                t_jaw = max(0.0, min(1.0, (jaw_z - co.z) / (0.045 * scale)))
                cleaned.append(normalized(blend("Head", "Jaw", 0.25 + 0.65 * t_jaw)))
                heat_ok += 1
                continue
            elif co.z > head_c.z - 0.005 * scale:
                cleaned.append({"Head": 1.0})
                heat_ok += 1
                continue

        raw_w: dict[str, float] = {}
        for g in v.groups:
            if g.group >= len(vg_names):
                continue
            bname = vg_names[g.group]
            if bname not in deform_names or bname in ("Eye.L", "Eye.R"):
                continue
            if side_f == ".L" and bname.endswith(".R"):
                continue
            if side_f == ".R" and bname.endswith(".L"):
                continue
            if g.weight > 1e-4:
                raw_w[bname] = g.weight

        norm = normalized(raw_w)
        if norm:
            heat_ok += 1
            cleaned.append(norm)
        else:
            fallback_n += 1
            cleaned.append(_nearest_deform_bones(co, deform_bones, side_filter=side_f))

    obj.vertex_groups.clear()
    needed = sorted({k for w in cleaned for k in w})
    groups = {name: obj.vertex_groups.new(name=name) for name in needed}
    for idx, weights in enumerate(cleaned):
        for name, weight in weights.items():
            groups[name].add([idx], weight, 'REPLACE')

    return heat_ok, fallback_n


def _set_uniform_weights(obj: bpy.types.Object, bone_name: str) -> None:
    obj.vertex_groups.clear()
    vg = obj.vertex_groups.new(name=bone_name)
    vg.add(list(range(len(obj.data.vertices))), 1.0, 'REPLACE')


def _transfer_weights(src: bpy.types.Object, dst: bpy.types.Object) -> None:
    """Transfer smooth heat weights from Body_WeightRef onto tailored garments via POLYINTERP_NEAREST."""
    dst.vertex_groups.clear()
    bpy.ops.object.select_all(action='DESELECT')
    bpy.context.view_layer.objects.active = dst
    dst.select_set(True)
    mod = dst.modifiers.new("WeightTransfer", 'DATA_TRANSFER')
    mod.object = src
    mod.use_vert_data = True
    mod.data_types_verts = {'VGROUP_WEIGHTS'}
    mod.vert_mapping = 'POLYINTERP_NEAREST'
    bpy.ops.object.datalayout_transfer(modifier=mod.name)
    bpy.ops.object.modifier_apply(modifier=mod.name)
    dst.select_set(False)


def _attach_armature(obj: bpy.types.Object, rig: bpy.types.Object) -> None:
    obj.parent = rig
    obj.matrix_parent_inverse.identity()
    for m in list(obj.modifiers):
        if m.type == 'ARMATURE':
            obj.modifiers.remove(m)
    mod = obj.modifiers.new("Skin", 'ARMATURE')
    mod.object = rig


def validate(rig: bpy.types.Object, parts: list[bpy.types.Object], weight_tol: float = 1e-5) -> int:
    """Check real Blender groups and modifiers before saving and after joining meshes."""
    maximum = 0
    for obj in parts:
        if obj.parent != rig or obj.find_armature() != rig or not obj.matrix_world.is_identity:
            raise ValueError(f"Invalid binding or transforms: {obj.name}")
        names = [group.name for group in obj.vertex_groups]
        for v in obj.data.vertices:
            groups = v.groups
            if not 1 <= len(groups) <= 4 or not math.isclose(sum(g.weight for g in groups), 1.0, abs_tol=weight_tol):
                raise ValueError(f"Invalid weights: {obj.name} vertex {v.index}")
            for g in groups:
                if not rig.data.bones[names[g.group]].use_deform or not 0 < g.weight <= 1:
                    raise ValueError(f"Invalid influence: {obj.name} {names[g.group]}")
            maximum = max(maximum, len(groups))
    return maximum


def bind_character(
    body: bpy.types.Object,
    body_ref: bpy.types.Object,
    parts: list[bpy.types.Object],
    preset: dict[str, Any],
    scale: float,
) -> tuple[bpy.types.Object, dict[str, int]]:
    """Bind all character meshes to the 58-bone anatomical rig with zero-clipping cloth weight transfer."""
    rig = armature(body, preset, scale)
    lm = _scaled_landmarks(body, scale)
    counts = {"bones": len(rig.data.bones), "heatVertices": 0, "fallbackVertices": 0}

    # 1. Solve automatic bone heat cleanly on the full manifold unculled Body_WeightRef!
    # Temporarily disable Eye.L/R deform during bone heat so eyeballs never steal eyelid heat weights.
    rig.data.bones["Eye.L"].use_deform = False
    rig.data.bones["Eye.R"].use_deform = False

    bpy.ops.object.select_all(action='DESELECT')
    body_ref.select_set(True)
    rig.select_set(True)
    bpy.context.view_layer.objects.active = rig
    try:
        bpy.ops.object.parent_set(type='ARMATURE_AUTO')
    except RuntimeError as exc:
        print(f"WARNING: Heat solve failed on Body_WeightRef, using segment distances: {exc}")

    rig.data.bones["Eye.L"].use_deform = True
    rig.data.bones["Eye.R"].use_deform = True

    h_ref, f_ref = _prune_and_clean_object_weights(body_ref, rig, lm, scale, protect_face=True)
    counts["heatVertices"] += h_ref
    counts["fallbackVertices"] += f_ref

    # 2. Assign / transfer weights cleanly to EVERY runtime mesh part
    cloth_transfer_names = {
        "Body_Base", "Jersey", "Shorts", "ArmSleeve.R", "Wristband.L",
        "Sock.L", "Sock.R", "Glove.L", "Glove.R",
    }

    for obj in parts:
        name = obj.name
        if name == "Eyeball.L":
            _set_uniform_weights(obj, "Eye.L")
        elif name == "Eyeball.R":
            _set_uniform_weights(obj, "Eye.R")
        elif name == "Hair_Cards":
            _set_uniform_weights(obj, "Head")
        elif name.startswith("Shoe.") or name.startswith("Lace."):
            side = ".L" if name.endswith(".L") else ".R"
            obj.vertex_groups.clear()
            vg_f = obj.vertex_groups.new(name="Foot" + side)
            vg_t = obj.vertex_groups.new(name="Toe" + side)
            for idx, v in enumerate(obj.data.vertices):
                # Smooth bend across ball of foot (toe joint at y = -0.1445*scale)
                w = normalized(blend("Foot" + side, "Toe" + side, (-v.co.y - 0.115 * scale) / (0.062 * scale)))
                for bname, val in w.items():
                    (vg_f if bname.startswith("Foot") else vg_t).add([idx], val, 'REPLACE')
        elif name in cloth_transfer_names:
            _transfer_weights(body_ref, obj)
            h_n, f_n = _prune_and_clean_object_weights(obj, rig, lm, scale, protect_face=(name == "Body_Base"))
            counts["heatVertices"] += h_n
            counts["fallbackVertices"] += f_n
        else:
            # Fallback for any auxiliary part
            _transfer_weights(body_ref, obj)
            _prune_and_clean_object_weights(obj, rig, lm, scale, protect_face=False)

        _attach_armature(obj, rig)

    bpy.context.view_layer.update()
    counts["maxInfluences"] = validate(rig, parts)
    return rig, counts
