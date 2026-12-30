"""Check the background Blender runtime without reading or saving a .blend file."""

import json

import bpy


def probe() -> dict[str, object]:
    """Exercise bpy in a temporary factory scene and verify glTF export is available."""
    if not bpy.app.background:
        raise RuntimeError("Run this probe in background mode (-b).")

    scene = bpy.context.scene
    scene.unit_settings.system = "METRIC"
    scene.unit_settings.scale_length = 1.0
    scene.render.fps = 24
    bpy.ops.mesh.primitive_cube_add(size=1.0)
    cube = bpy.context.active_object
    if cube is None or len(cube.data.vertices) != 8:
        raise RuntimeError("bpy could not create the test mesh.")
    # Query the operator's RNA without exporting anything.
    bpy.ops.export_scene.gltf.get_rna_type()
    return {
        "version": ".".join(str(part) for part in bpy.app.version),
        "background": bpy.app.background,
        "vertices": len(cube.data.vertices),
        "fps": scene.render.fps,
        "gltf": True,
    }


if __name__ == "__main__":
    print("PHUI_PROBE=" + json.dumps(probe()), flush=True)
