"""Reopen Blender and Draco files, verify 58-bone skin bindings and exercise real pose deformation."""

import argparse
import json
import math
import sys
from pathlib import Path

import bpy
from mathutils import Matrix, Vector

sys.dont_write_bytecode = True
sys.path.insert(0, str(Path(__file__).resolve().parent))
from rig import validate


def require(ok: bool, message: str) -> None:
    if not ok:
        raise ValueError(message)


def positions(parts: list[bpy.types.Object]) -> list[Vector]:
    """Read evaluated mesh vertices after armature deformation, in world coordinates."""
    bpy.context.view_layer.update()
    graph = bpy.context.evaluated_depsgraph_get()
    result = []
    for obj in parts:
        evaluated = obj.evaluated_get(graph)
        result.extend(evaluated.matrix_world @ v.co for v in evaluated.data.vertices)
    return result


def check_actions(rig: bpy.types.Object, parts: list[bpy.types.Object], spec: dict, filename: str) -> None:
    """Exercise actual skinned vertices in both the source and the reimported GLB."""
    scene = bpy.context.scene
    require(scene.render.fps / scene.render.fps_base == spec["fps"], "Wrong frame rate")
    require(set(bpy.data.actions.keys()) == set(spec["clips"]), f"{filename}: missing actions")
    for track in rig.animation_data.nla_tracks:
        track.mute = True
    for name, settings in spec["clips"].items():
        action = bpy.data.actions[name]
        rig.animation_data.action = action
        last = settings["frames"]
        require(tuple(action.frame_range) == (0, last), f"{filename}: {name} duration")
        scene.frame_set(0)
        start = positions(parts)
        plant = rig.pose.bones["Foot.L"].head.copy()
        moved = False
        for frame in (last // 4, last // 2, 3 * last // 4, last):
            scene.frame_set(frame)
            current = positions(parts)
            diff = max((a - b).length for a, b in zip(start, current))
            require(min(v.z for v in current) > -.005, f"{filename}: {name} below ground at {frame}")
            if name in ("kick", "pass"):
                support = rig.pose.bones["Foot.L"].head
                require((support - plant).xy.length < .001, f"{filename}: planted foot drift at {frame}")
            if frame == last:
                require(diff < .0002, f"{filename}: {name} loop error {diff}")
            elif diff > .01:
                moved = True
        require(moved, f"{filename}: {name} has no deformation")
    rig.animation_data_clear()
    for bone in rig.pose.bones:
        bone.matrix_basis = Matrix.Identity(4)
    bpy.context.view_layer.update()


def verify(path: Path, preset: dict, spec: dict) -> dict:
    """Check each file independently, including every vertex of the decompressed 58-bone skin."""
    source = path.suffix == ".blend"
    if source:
        bpy.ops.wm.open_mainfile(filepath=str(path), load_ui=False)
    else:
        bpy.ops.wm.read_factory_settings(use_empty=True)
        bpy.ops.import_scene.gltf(filepath=str(path))
    scene = bpy.context.scene
    rigs = [o for o in scene.objects if o.type == 'ARMATURE']
    widgets = {bone.custom_shape for rig in rigs for bone in rig.pose.bones if bone.custom_shape}
    parts = [o for o in scene.objects if o.type == 'MESH' and o not in widgets]
    require(len(rigs) == 1 and len(parts) > 0, f"{path.name}: missing rig or mesh")
    rig = rigs[0]
    bones = rig.data.bones
    require(len(bones) == 58 + int(preset["accessories"]["scarf"]), f"{path.name}: Unexpected bone count {len(bones)}")
    require(bones["Ball.Anchor"].parent.name == "Toe.R", "Detached ball anchor")
    require(scene.unit_settings.scale_length == 1, "Invalid scene scale")
    require(1 <= len(bpy.data.materials) <= 6, "Invalid material count")
    if source:
        require(all(name in scene.objects for name in ("Body_Base", "Jersey", "Shoe.L", "Hair_Cards")), "Lost source parts")
        require(json.loads(rig["binding"])["heatVertices"] > 0, "Automatic weights unavailable")
    check_actions(rig, parts, spec, path.name)
    # Draco 12/14-bit quantization introduces <= 0.0005 rounding across 4 weights on re-imported GLB
    max_influences = validate(rig, parts, weight_tol=1e-5 if source else 2e-3)

    affected: dict[str, list[int]] = {}
    index = 0
    for obj in parts:
        for v in obj.data.vertices:
            group = max(v.groups, key=lambda g: g.weight)
            name = obj.vertex_groups[group.group].name
            affected.setdefault(name, []).append(index)
            index += 1
    initial = positions(parts)
    height = max(v.z for v in initial) - min(v.z for v in initial)
    actual = preset["bodyType"]["height"]
    if preset["accessories"]["conicalHat"]:
        actual *= 1 + .206 * preset["bodyType"]["headRatio"]
    require(abs(height - actual) < .002, f"{path.name}: wrong height {height:.4f} vs {actual:.4f}")
    require(abs(min(v.z for v in initial)) < .001, "Soles above ground")

    # Exercise 58-bone anatomical chain including Spine2, 3-phalanx fingers, Jaw, Eye.L and Ball.Anchor
    checks = [
        ("Spine2", "Chest", "Foot.L", .012),
        ("LowerArm.L", "Hand.L", "Hand.R", .012),
        ("LowerArm.R", "Hand.R", "Hand.L", .012),
        ("Index1.L", "Index3.L", "Hand.R", .010),
        ("Thumb1.R", "Thumb3.R", "Hand.L", .008),
        ("LowerLeg.L", "Foot.L", "Foot.R", .012),
        ("LowerLeg.R", "Foot.R", "Foot.L", .012),
        ("UpperArm.R", "Hand.R", "Head", .012),
        ("UpperLeg.L", "Toe.L", "Toe.R", .012),
        ("Head", "Head", "Foot.L", .012),
        ("Jaw", "Jaw", "Foot.L", .006),
        ("Eye.L", "Eye.L", "Eye.R", .004),
        ("Toe.R", "Toe.R", "Toe.L", .010),
    ]
    if preset["accessories"]["scarf"]:
        checks.append(("Scarf.Tail", "Scarf.Tail", "Head", .012))

    for joint, moving, fixed, min_disp in checks:
        require(moving in affected, f"{path.name}: no vertices weighted to {moving}")
        require(fixed in affected, f"{path.name}: no vertices weighted to {fixed}")
        bone = rig.pose.bones[joint]
        bone.rotation_mode = 'XYZ'
        anchor = rig.pose.bones["Ball.Anchor"].head.copy()
        bone.rotation_euler.x = math.radians(38)
        current = positions(parts)

        def displacement(group: str) -> float:
            return max((current[i] - initial[i]).length for i in affected[group])

        require(displacement(moving) > min_disp, f"{path.name}: {joint} did not move {moving} ({displacement(moving):.4f})")
        require(displacement(fixed) < .0002, f"{path.name}: {joint} deformed {fixed}")
        if joint in ("LowerLeg.R", "Toe.R"):
            require((rig.pose.bones["Ball.Anchor"].head - anchor).length > .02, "Ball anchor did not follow")
        bone.rotation_euler.x = 0
        bpy.context.view_layer.update()
    restored = positions(parts)
    require(max((a - b).length for a, b in zip(initial, restored)) < .0001, "Pose did not reset")
    return {
        "file": path.name,
        "bones": len(bones),
        "vertices": index,
        "maxInfluences": max_influences,
        "poseChecks": len(checks),
        "clips": len(bpy.data.actions),
    }


def main() -> None:
    parser = argparse.ArgumentParser()
    parser.add_argument("--models", required=True, type=Path)
    directory = parser.parse_args(sys.argv[sys.argv.index("--") + 1:]).models.resolve()
    catalog = json.loads((directory / "catalog.json").read_text(encoding="utf-8"))
    reports = []
    for preset in catalog["models"]:
        role = preset["role"]
        require(role in ("goalkeeper", "defender", "striker"), "Invalid preset")
        for extension in (".blend", ".glb"):
            reports.append(verify(directory / (role + extension), preset, catalog["animations"]))
    print("PHUI_RIG=" + json.dumps(reports), flush=True)


if __name__ == "__main__":
    main()
