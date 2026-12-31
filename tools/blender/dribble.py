"""Build the independent 60 Hz dribble rig and its editable source."""

import argparse
import json
import sys
from pathlib import Path

import bpy
from mathutils import Vector

sys.dont_write_bytecode = True
sys.path.insert(0, str(Path(__file__).resolve().parent))
from build_characters import Player
from dribble_actions import bake_dribble
import rig


def reference_ball(scene, player):
    """Roll the guide back along the centre line until it meets either boot."""
    radius = .215
    scene.frame_set(0)
    depsgraph = bpy.context.evaluated_depsgraph_get()
    tangents = []
    for part in player.parts:
        if not part.name.startswith(("Footwear.", "Sole.", "Boot.", "Lace.", "Sandal.")):
            continue
        posed = part.evaluated_get(depsgraph)
        for vertex in posed.data.vertices:
            x, y, z = posed.matrix_world @ vertex.co
            reach = radius**2 - x**2 - (z-radius)**2
            if reach >= 0:
                tangents.append(-y + reach**.5)
    lead = max(tangents)
    guides = bpy.data.collections.new("Reference")
    scene.collection.children.link(guides)
    bpy.ops.mesh.primitive_uv_sphere_add(radius=radius, location=(0, -lead, radius))
    ball = bpy.context.object
    ball.name = "Reference.Ball"
    ball.display_type = 'WIRE'
    for collection in ball.users_collection:
        collection.objects.unlink(ball)
    guides.objects.link(ball)


def build(spec, out):
    bpy.ops.wm.read_factory_settings(use_empty=True)
    bpy.context.preferences.filepaths.file_preview_type = 'NONE'
    scene = bpy.context.scene
    scene.unit_settings.system = 'METRIC'
    scene.unit_settings.scale_length = 1
    scene.render.fps = 60
    preset = next(p for p in spec["presets"] if p["role"] == "striker")
    player = Player(preset, spec["palette"])
    player.torso()
    player.face()
    armature, _ = rig.bind(player)
    data = bake_dribble(player, armature)
    reference_ball(scene, player)

    bpy.ops.object.select_all(action='DESELECT')
    armature.select_set(True)
    bpy.context.view_layer.objects.active = armature
    for area in bpy.context.screen.areas:
        if area.type == 'VIEW_3D':
            view = area.spaces.active
            view.shading.color_type = 'MATERIAL'
            view.region_3d.view_distance = 2.9
            view.region_3d.view_location = Vector((0, 0, .8))
            view.region_3d.view_rotation = Vector((-.6, 1, -.18)).to_track_quat('-Z', 'Y')
    bpy.ops.wm.save_as_mainfile(filepath=str(out / "player.blend"), compress=True, copy=True)

    # Join only after saving the editable parts. Select just the skin and rig for glTF.
    armature.select_set(False)
    for part in player.parts:
        part.select_set(True)
    bpy.context.view_layer.objects.active = player.parts[0]
    bpy.ops.object.join()
    mesh = bpy.context.active_object
    mesh.name = mesh.data.name = player.role
    rig.validate(armature, [mesh])
    armature.select_set(True)
    bpy.ops.export_scene.gltf(
        filepath=str(out / "player.glb"), export_format='GLB', use_selection=True,
        export_animations=True, export_animation_mode='ACTIONS', export_frame_range=False,
        export_anim_single_armature=True, export_force_sampling=True,
        export_optimize_animation_size=True, export_optimize_animation_keep_anim_armature=False,
        export_yup=True, export_skins=True, export_def_bones=False,
        export_draco_mesh_compression_enable=False,
    )
    (out / "motion.json").write_text(json.dumps(data, indent=2, allow_nan=False), encoding="utf-8")


if __name__ == "__main__":
    parser = argparse.ArgumentParser()
    parser.add_argument("--spec", required=True, type=Path)
    parser.add_argument("--out", required=True, type=Path)
    args = parser.parse_args(sys.argv[sys.argv.index("--")+1:])
    args.out.mkdir(parents=True, exist_ok=True)
    build(json.loads(args.spec.read_text(encoding="utf-8-sig")), args.out.resolve())
