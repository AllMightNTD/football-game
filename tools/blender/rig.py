"""Create and bind the detailed 35-bone anatomical football armature in metre coordinates."""

from __future__ import annotations

import math
from typing import TYPE_CHECKING

import bpy
from mathutils import Vector

if TYPE_CHECKING:
    from build_characters import Player

Point = tuple[float, float, float]
Weights = dict[str, float]
SIDES = ((1, ".L"), (-1, ".R"))
FINGERS = ("Thumb", "Index", "Middle", "Ring", "Pinky")


def arm_point(p: Player, sign: int, t: float) -> Point:
    """Sample the arm centre line, from shoulder (0) to wrist (1) and palm (>1)."""
    length = p.h * .302
    return (sign * (p.w * .91 + length * (.38 * t + .05 * min(t, .55))),
            -.088 * max(t - .48, 0), p.shoulder - .028 - length * t)


def leg_point(p: Player, sign: int, t: float) -> Point:
    """Sample the leg centre line from ground (0) to hip (1). Matches shared/shotPose.ts."""
    return (sign * (p.w * .44 + .052 * (1 - t)), -.023 * max(0, 1 - abs(t - .52) * 3), p.hip * t)


def finger_segment(p: Player, sign: int, name: str) -> tuple[Point, Point, float]:
    """Return anatomical (knuckle_base, fingertip, radius) for one of the 5 fingers."""
    wx, wy, wz = arm_point(p, sign, 1.00)
    px, py, pz = arm_point(p, sign, 1.12)
    # Unit vector along the natural forearm-to-palm axis
    dx, dy, dz = px - wx, py - wy, pz - wz
    dlen = math.hypot(dx, dy, dz) or 1.0
    ux, uy, uz = dx / dlen, dy / dlen, dz / dlen
    # Inward curl normal (pointing slightly toward the body midline and forward)
    in_x = -sign * .28
    in_y = -.18
    scale = p.h / 1.82
    if name == "Thumb":
        bx = wx + ux * .034 * scale - sign * .014 * scale
        by = wy - .030 * scale
        bz = wz + uz * .032 * scale
        tx = bx + (ux * .55 - sign * .36) * .054 * scale
        ty = by - .036 * scale
        tz = bz + uz * .044 * scale
        return (bx, by, bz), (tx, ty, tz), .0105 * scale

    # Four fingers spread cleanly along Y (Index at front -Y -> Pinky at rear +Y)
    layout = {
        "Index":  (-.027, .074, .0092, .000),
        "Middle": (-.008, .082, .0096, .003),
        "Ring":   ( .011, .075, .0090, .001),
        "Pinky":  ( .028, .058, .0078, -.004),
    }
    y_off, length, rad, drop = layout[name]
    bx = px + sign * .002 * scale
    by = py + y_off * scale
    bz = pz + drop * scale
    tx = bx + (ux + in_x * .38) * length * scale
    ty = by + (uy + in_y * .32) * length * scale
    tz = bz + uz * length * scale
    return (bx, by, bz), (tx, ty, tz), rad * scale


def armature(p: Player) -> bpy.types.Object:
    """Build detailed 35-bone anatomical football armature with Spine1, Jaw and 10 finger bones."""
    data = bpy.data.armatures.new("Football")
    rig = bpy.data.objects.new("Rig", data)
    bpy.context.collection.objects.link(rig)
    rig.show_in_front = True
    rig.select_set(True)
    bpy.context.view_layer.objects.active = rig
    bpy.ops.object.mode_set(mode='EDIT')

    def add(name: str, parent: str | None, start: Point, end: Point, deform: bool = True) -> None:
        bone = data.edit_bones.new(name)
        bone.head, bone.tail = start, end
        bone.use_deform = deform
        if parent:
            bone.parent = data.edit_bones[parent]
            bone.use_connect = (bone.head - bone.parent.tail).length < 1e-6
        bone.align_roll(Vector((0, 0, 1) if abs(end[1] - start[1]) > .08 else (0, -1, 0)))

    span = p.shoulder - p.hip
    pelvis = (0, 0, p.hip * .935)
    waist = (0, 0, p.hip + .048)
    mid_spine = (0, 0, p.hip + span * .36)
    upper_spine = (0, 0, p.hip + span * .70)
    collar = (0, 0, p.shoulder)
    jaw_pivot = (0, 0, p.chin + .035)

    add("Root", None, (0, 0, 0), (0, 0, .12), False)
    add("Hips", "Root", pelvis, waist)
    add("Spine", "Hips", waist, mid_spine)
    add("Spine1", "Spine", mid_spine, upper_spine)
    add("Chest", "Spine1", upper_spine, collar)
    add("Neck", "Chest", collar, jaw_pivot)
    add("Head", "Neck", jaw_pivot, (0, 0, p.h - .025))
    add("Jaw", "Head", (0, -.020, p.chin + p.head * .24), (0, -.092, p.chin + p.head * .04))

    for sign, suffix in SIDES:
        shoulder, elbow, wrist, hand = [arm_point(p, sign, t) for t in (0, .50, .98, 1.13)]
        add("Shoulder" + suffix, "Chest", (0, 0, p.shoulder - .022), shoulder)
        add("UpperArm" + suffix, "Shoulder" + suffix, shoulder, elbow)
        add("LowerArm" + suffix, "UpperArm" + suffix, elbow, wrist)
        add("Hand" + suffix, "LowerArm" + suffix, wrist, hand)
        for fname in FINGERS:
            base, tip, _ = finger_segment(p, sign, fname)
            add(fname + suffix, "Hand" + suffix, base, tip)

        hip, knee, ankle = [leg_point(p, sign, t) for t in (.935, .50, .124)]
        toe = (ankle[0], -.123, .045)
        add("UpperLeg" + suffix, "Hips", hip, knee)
        add("LowerLeg" + suffix, "UpperLeg" + suffix, knee, ankle)
        add("Foot" + suffix, "LowerLeg" + suffix, ankle, toe)
        add("Toe" + suffix, "Foot" + suffix, toe, (ankle[0], -.211, .045))
        if suffix == ".R":
            add("Ball.Anchor", "Toe.R", (ankle[0], -.211, .045), (ankle[0], -.255, .045), False)

    if p.acc["scarf"]:
        add("Scarf.Tail", "Chest", (-.086, .121, p.shoulder + .01), (-.114, .16, p.shoulder - .173))
    bpy.ops.object.mode_set(mode='OBJECT')
    return rig


def blend(a: str, b: str, t: float) -> Weights:
    """Smoothly interpolate the two sides of a joint."""
    t = min(1., max(0., t))
    t = t * t * (3 - 2 * t)
    return {a: 1 - t, b: t}


def normalized(weights: Weights) -> Weights:
    """Prune to glTF 4-influence layout and renormalize."""
    pairs = sorted(((k, v) for k, v in weights.items() if v > .0001 and math.isfinite(v)),
                   key=lambda item: item[1], reverse=True)[:4]
    total = sum(v for _, v in pairs)
    return {k: v / total for k, v in pairs}


def near_bones(co: Vector, bones: list[bpy.types.Bone]) -> Weights:
    """Fallback for a failed heat solve using distance to bone segments."""
    weights = {}
    for bone in bones:
        delta = bone.tail_local - bone.head_local
        t = (co - bone.head_local).dot(delta) / delta.length_squared
        closest = bone.head_local + delta * max(0., min(1., t))
        weights[bone.name] = 1 / (.0001 + (co - closest).length_squared) ** 2
    return normalized(weights)


def limb_weights(p: Player, rig: bpy.types.Object, obj: bpy.types.Object,
                 vertex: bpy.types.MeshVertex, kind: str, side: str, counts: dict) -> Weights:
    """Keep the heat solution on the correct limb and taper smoothly across elbow/knee."""
    arm = kind in ("Arm", "ArmSleeve")
    upper, lower = (("UpperArm" + side, "LowerArm" + side) if arm
                    else ("UpperLeg" + side, "LowerLeg" + side))
    t = ((p.shoulder - .028 - vertex.co.z) / (p.h * .302) if arm else 1 - vertex.co.z / p.hip)
    center = .50
    boundary = blend(upper, lower, .5 + (t - center) / .24)
    heat = normalized({obj.vertex_groups[g.group].name: g.weight for g in vertex.groups
                       if obj.vertex_groups[g.group].name in (upper, lower)})
    if heat:
        counts["heatVertices"] += 1
    else:
        counts["fallbackVertices"] += 1
        heat = near_bones(vertex.co, [rig.data.bones[upper], rig.data.bones[lower]])
    mix = .7 * max(0., 1 - abs(t - center) / .155)
    result = {k: (1 - mix) * v + mix * heat.get(k, 0.) for k, v in boundary.items()}
    if kind == "Pants" and t < .14:
        return blend("Hips", upper, (t + .025) / .165)
    if arm and t < .07:
        return blend("Shoulder" + side, upper, (t + .08) / .15)
    return result


def region_weights(p: Player, kind: str, side: str, co: Vector) -> Weights:
    """Assign precise anatomical vertex weights across spine, jaw, fingers, kit and cleats."""
    if kind == "Head":
        # Articulate lower chin/jaw subtly on the Jaw bone while keeping skull rigid on Head
        if co.z < p.chin + p.head * .21 and co.y < -p.head * .08:
            t = max(0., min(1., (p.chin + p.head * .21 - co.z) / (p.head * .14)))
            return blend("Head", "Jaw", .30 + .55 * t)
        return {"Head": 1}
    if kind in {"Ear", "Eye", "Highlight", "Brow", "Smile", "Nose", "Hair",
                "Nape", "Sideburn", "Fringe", "Quiff", "NonLa"}:
        return {"Head": 1}
    if kind == "ScarfTail":
        return {"Scarf.Tail": 1}
    if kind in {"Scarf", "Collar", "Star", "Tank", "Number"}:
        return {"Chest": 1}
    if kind == "Neck":
        return blend("Chest", "Neck", (co.z - p.shoulder) / .045)
    if kind in {"Waist", "Hem"}:
        return {"Hips": 1}
    if kind == "Shirt":
        t = (co.z - p.hip) / (p.shoulder - p.hip)
        if t < .18:
            return blend("Hips", "Spine", (t - .04) / .14)
        if t < .50:
            return blend("Spine", "Spine1", (t - .18) / .32)
        return blend("Spine1", "Chest", (t - .50) / .24)
    if kind == "Sleeve":
        return blend("Shoulder" + side, "UpperArm" + side, (p.shoulder + .016 - co.z) / (.16 * p.h * .302))
    if kind == "Wristband":
        return {"LowerArm" + side: 1}
    if kind in {"Glove", "Hand"}:
        return {"Hand" + side: 1}
    if kind in FINGERS:
        return {kind + side: 1}
    if kind == "Sock":
        return {"LowerLeg" + side: 1}
    if kind in {"Footwear", "Sole", "Lace", "Boot", "Sandal"}:
        return blend("Foot" + side, "Toe" + side, (-co.y - .102) / .066)
    raise ValueError(f"Unknown part {kind}")


def validate(rig: bpy.types.Object, parts: list[bpy.types.Object]) -> int:
    """Check real Blender groups and modifiers before saving and after joining meshes."""
    maximum = 0
    for obj in parts:
        if obj.parent != rig or obj.find_armature() != rig or not obj.matrix_world.is_identity:
            raise ValueError(f"Invalid binding or transforms: {obj.name}")
        names = [group.name for group in obj.vertex_groups]
        for v in obj.data.vertices:
            groups = v.groups
            if not 1 <= len(groups) <= 4 or not math.isclose(sum(g.weight for g in groups), 1., abs_tol=1e-5):
                raise ValueError(f"Invalid weights: {obj.name} vertex {v.index}")
            for g in groups:
                if not rig.data.bones[names[g.group]].use_deform or not 0 < g.weight <= 1:
                    raise ValueError(f"Invalid influence: {obj.name} {names[g.group]}")
            maximum = max(maximum, len(groups))
    return maximum


def bind(p: Player) -> tuple[bpy.types.Object, dict]:
    """Run Blender bone heat on bendable limbs, then constrain or repair per vertex."""
    rig = armature(p)
    counts = {"bones": len(rig.data.bones), "heatVertices": 0, "fallbackVertices": 0}
    limbs = {kind + side for kind in ("Arm", "ArmSleeve", "Leg", "Pants") for _, side in SIDES}
    for obj in p.parts:
        obj.select_set(obj.name in limbs)
    try:
        bpy.ops.object.parent_set(type='ARMATURE_AUTO')
    except RuntimeError as exc:
        print(f"WARNING: Heat solve failed, using segment distances: {exc}")
    for obj in p.parts:
        kind = "ScarfTail" if obj.name.startswith("Scarf.Tail") else obj.name.split(".")[0]
        side = next(("." + piece for piece in obj.name.split(".") if piece in ("L", "R")), "")
        values = []
        for vertex in obj.data.vertices:
            if obj.name in limbs:
                weights = limb_weights(p, rig, obj, vertex, kind, side, counts)
            elif obj.name.startswith("Pants.Trim"):
                weights = {("UpperLeg" if p.kit["pants"] == "shorts" else "LowerLeg") + side: 1}
            else:
                weights = region_weights(p, kind, side, vertex.co)
            values.append(normalized(weights))
        obj.vertex_groups.clear()
        obj.parent = rig
        if not any(m.type == 'ARMATURE' for m in obj.modifiers):
            obj.modifiers.new("Skin", 'ARMATURE').object = rig
        groups = {name: obj.vertex_groups.new(name=name) for name in sorted({k for w in values for k in w})}
        for i, weights in enumerate(values):
            for name, weight in weights.items():
                groups[name].add([i], weight, 'REPLACE')
    bpy.context.view_layer.update()
    counts["maxInfluences"] = validate(rig, p.parts)
    return rig, counts
