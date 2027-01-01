"""Generate editable, rigged realistic athletic FC Online 4 footballers and Draco GLBs with Blender 4+."""

import argparse
import json
import math
import sys
from pathlib import Path

import bpy
from mathutils import Vector

sys.dont_write_bytecode = True
sys.path.insert(0, str(Path(__file__).resolve().parent))
import rig
import motion

Point = tuple[float, float, float]
# Rings are specified from the bottom up: z, horizontal radii, center x and center y.
Ring = tuple[float, float, float, float, float]


def linear(hex_color: str) -> tuple[float, ...]:
    """Convert an sRGB swatch to Blender scene-linear values."""
    channels = [int(hex_color[i:i+2], 16) / 255 for i in (1, 3, 5)]
    return tuple(c / 12.92 if c <= 0.04045 else ((c + .055) / 1.055) ** 2.4 for c in channels) + (1.0,)


def signed_power(n: float, power: float) -> float:
    """Round the corners of a section without adding a subdivision modifier."""
    return math.copysign(abs(n) ** power, n)


def section(ring: Ring, n: int, power: float) -> list[Point]:
    """Return one counterclockwise cross section for the loft primitive."""
    z, rx, ry, x, y = ring
    angles = [(i + .5) * math.tau / n for i in range(n)]
    return [(x + rx * signed_power(math.cos(a), power),
             y + ry * signed_power(math.sin(a), power), z) for a in angles]


class Player:
    """Build a realistic proportional athletic footballer (1:7.2) in metres, facing -Y with Z up."""

    def __init__(self, preset: dict, palette: dict[str, str]) -> None:
        self.data = preset
        self.role = preset["role"]
        self.kit = preset["outfit"]
        self.acc = preset["accessories"]
        body = preset["bodyType"]
        self.h = body["height"]
        self.hip = body["legLength"]
        self.w = body["shoulderWidth"] / 2
        self.head = self.h * body["headRatio"]
        self.chin = self.h - self.head
        # Realistic athletic neck length (~26% of head height)
        self.shoulder = self.chin - .26 * self.head
        self.parts: list[bpy.types.Object] = []
        self.colors = {}
        for key, value in palette.items():
            mat = bpy.data.materials.new(key)
            mat.diffuse_color = linear(value)
            mat.roughness = .76
            if bpy.app.version < (5, 0, 0):
                mat.use_nodes = True
            shader = mat.node_tree.nodes.get("Principled BSDF")
            shader.inputs["Base Color"].default_value = mat.diffuse_color
            shader.inputs["Roughness"].default_value = .76
            self.colors[key] = mat

    def mesh(self, name: str, color: str, vertices: list[Point],
             faces: list[tuple[int, ...]]) -> bpy.types.Object:
        """Bake coordinates into an individually editable mesh at unit scale."""
        mesh = bpy.data.meshes.new(name)
        mesh.from_pydata(vertices, [], faces)
        mesh.materials.append(self.colors[color])
        if mesh.validate():
            raise ValueError(f"Invalid geometry in {name}")
        mesh.update()
        obj = bpy.data.objects.new(name, mesh)
        bpy.context.collection.objects.link(obj)
        self.parts.append(obj)
        return obj

    def loft(self, name: str, color: str, rings: list[Ring],
             n: int = 12, power: float = 1) -> bpy.types.Object:
        """Create a closed solid from successive smooth athletic cross sections."""
        soft = name.startswith(("Arm", "Head", "Neck", "Shirt", "Hem", "Waist", "Sleeve",
                                "Pants", "Leg", "Sock", "Footwear", "Hand", "Ear", "Hair", "Nape", "Collar"))
        if soft:
            n = max(n, 18)
            if name.startswith(("Pants", "Waist", "Footwear")):
                power = max(power, .78)
            if name in ("Shirt", "Hem"):
                power = .72
        vertices = [v for ring in rings for v in section(ring, n, power)]
        faces = [tuple(reversed(range(n))), tuple(range(len(vertices)-n, len(vertices)))]
        for start in range(0, len(vertices) - n, n):
            for i in range(n):
                a, b = start+i, start+(i+1) % n
                faces.append((a, b, b+n, a+n))
        obj = self.mesh(name, color, vertices, faces)
        if soft:
            for face in obj.data.polygons:
                face.use_smooth = face.index >= 2
        return obj

    def block(self, name: str, color: str, center: Point, size: Point,
              bevel: float = .15, tilt: float = 0) -> bpy.types.Object:
        """Chamfered box. Tilt is a slope across X and leaves the transforms applied."""
        x, y, z = center
        a, b, c = (v * .5 for v in size)
        d = min(a, b, c) * bevel
        rows = [(z-c, d), (z-c+d, 0), (z+c-d, 0), (z+c, d)]
        if not d:
            rows = [(z-c, 0), (z+c, 0)]
        obj = self.loft(name, color, [(p, a-s, b-s, x, y) for p, s in rows], 8, .20)
        for v in obj.data.vertices:
            v.co.z += tilt * (v.co.x-x)
        return obj

    def badge(self, x: float, y: float, z: float, radius: float) -> None:
        """Compact modern club crest shield on the left chest."""
        vertices = [(x, y, z)]
        for i in range(8):
            a = math.tau * i / 8
            rx = radius * (.88 if math.cos(a) > 0 else .76)
            rz = radius * (1.05 if math.sin(a) < 0 else .92)
            vertices.append((x - rx * math.cos(a), y, z + rz * math.sin(a)))
        color = "gold" if self.kit["shirtColor"] != "gold" else "cream"
        self.mesh("Star", color, vertices, [(0, 1+i, 1+(i+1) % 8) for i in range(8)])

    def number(self, y: float, z: float, height: float, back: bool) -> None:
        """Clean pro broadcast kit numerals. Reverse X on the back so digits read correctly."""
        digits = str(self.data["team"]["number"])
        color = "ink" if self.kit["shirtColor"] in ("gold", "cream") else "cream"
        strokes = ("abcdef", "bc", "abged", "abgcd", "fgbc",
                   "afgcd", "afgecd", "abc", "abcdefg", "abfgcd")
        segments = {"a": (0, .44), "b": (.24, .22), "c": (.24, -.22),
                    "d": (0, -.44), "e": (-.24, -.22), "f": (-.24, .22), "g": (0, 0)}
        for i, digit in enumerate(digits):
            mid = (i - (len(digits)-1)*.5) * .69
            if digit == "1":
                direction = -1 if back else 1
                self.block("Number.Base", color, (direction*mid*height, y, z-.44*height),
                           (.42*height, .0035, .13*height), 0)
                self.block("Number.Flag", color, (direction*(mid-.06)*height, y, z+.38*height),
                           (.23*height, .0035, .13*height), 0, direction*.46)
            for key in strokes[int(digit)]:
                sx, sz = segments[key]
                if digit == "1":
                    sx = .025
                dx, dz = (.58, .13) if key in "adg" else (.13, .44)
                x = (mid + sx) * height * (-1 if back else 1)
                self.block("Number", color, (x, y, z+sz*height), (dx*height, .0035, dz*height), 0)

    def torso(self) -> None:
        """Athletic V-tapered modern football jersey with crewneck collar, crest and pro numbers."""
        w, low, top = self.w, self.hip, self.shoulder
        d = self.h * .063
        jersey, trim = self.kit["shirtColor"], self.kit["trim"]
        chest = w * (.88 if self.kit["shirt"] == "tee" else .78)
        span = top - low

        # Tailored waist/hip waistband of football shorts
        self.loft("Waist", self.kit["pantsColor"], [
            (low-.13, .72*w, d*.82, 0, 0), (low-.055, .80*w, d*1.04, 0, 0),
            (low-.012, .75*w, d*1.00, 0, 0), (low+.005, .72*w, d*.92, 0, 0)], 18, .74)

        # Athletic sculpted football shirt (fitted waist widening smoothly into chest & shoulders)
        self.loft("Shirt", jersey, [
            (low-.020, .74*w, d*.90, 0, 0),
            (low+.025, .75*w, d*.96, 0, 0),
            (low+span*.18, .71*w, d*.95, 0, 0),
            (low+span*.38, .74*w, d*1.01, 0, -.004),
            (low+span*.62, chest*.94, d*1.05, 0, -.006),
            (low+span*.82, chest*1.01, d*1.00, 0, -.004),
            (top-.025, chest*.99, d*.91, 0, -.002),
            (top+.008, chest*.86, d*.80, 0, 0),
            (top+.026, .44*w, d*.66, 0, 0),
        ], 18, .72)

        # Subtle bottom jersey hem trim
        self.loft("Hem", trim, [
            (low-.015, .754*w, d*.93, 0, 0),
            (low+.002, .762*w, d*.97, 0, 0)], 18, .72)

        # Proportional athletic neck (slim and natural)
        self.loft("Neck", "skin", [
            (top-.005, .062, .063, 0, -.004),
            (top+.035, .056, .058, 0, -.004),
            (self.chin+.042, .055, .057, 0, -.004)], 18, .92)

        # Clean modern football crewneck collar
        self.loft("Collar", trim, [
            (top+.010, .092, .086, 0, -.003),
            (top+.034, .076, .074, 0, -.003)], 18, .85)

        # Crisp front chest number (small) and large broadcast back number
        front_y = -(d * 1.055 + .003)
        back_y = d * 1.035 + .003
        self.number(front_y, low + span * .49, min(span * .20, .105), False)
        self.number(back_y, low + span * .52, min(span * .42, .205), True)
        self.badge(.38 * w, front_y - .001, low + span * .72, .027)

        if self.acc["scarf"]:
            self.scarf()
        for sign, side in [(-1, ".R"), (1, ".L")]:
            self.arm(sign, side)
            self.leg(sign, side)

    def scarf(self) -> None:
        """Optional scarf (disabled in Volta presets)."""
        base = self.shoulder + .009
        bands = [(base-.024, .12, .11, 0, 0), (base+.02, .125, .112, 0, 0), (base+.055, .108, .10, 0, 0)]
        self.loft("Scarf", "red", bands, 18)
        for i in range(4):
            self.block("Scarf.Tail", "ink", (-.09-.006*i, .11+.008*i, base-.02-i*.035), (.034, .020, .035), 0)

    def arm(self, sign: int, suffix: str) -> None:
        """Realistic muscular arms, tailored short football sleeves and proportional hands/GK gloves."""
        w = self.w
        size = w * .235
        def ring(t: float, scale: float) -> Ring:
            x, y, z = rig.arm_point(self, sign, t)
            return (z, size * scale, size * scale * 1.05, x, y)

        cap = [(.20, .92)] if self.kit["shirt"] == "tee" else [(.04, 1.08), (-.06, .66)]
        self.loft("Arm"+suffix, "skin", [ring(t, k) for t, k in [
            (1.01, .56), (.84, .74), (.68, .88), (.56, .82), (.50, .84), (.44, .88),
            (.32, 1.02), *cap]])

        if self.kit["shirt"] == "tee":
            self.loft("Sleeve"+suffix, self.kit["shirtColor"], [
                ring(.38, 1.18), ring(.22, 1.24), ring(.08, 1.26),
                ring(-.015, 1.14), ring(-.062, .84), ring(-.082, .52)])
            self.loft("Sleeve.Trim"+suffix, self.kit["trim"], [
                ring(.385, 1.20), ring(.345, 1.22)])

        if self.acc["wristband"] or self.acc["gloves"]:
            self.loft("Wristband"+suffix, "cream" if not self.acc["gloves"] else self.kit["trim"],
                      [ring(.985, .74), ring(.895, .82)])

        glove = self.acc["gloves"]
        palm = "cream" if glove else "skin"
        z, _, _, x, y = ring(1.09, 1)
        s = size * (1.26 if glove else .88)
        self.block("Glove"+suffix if glove else "Hand"+suffix, palm,
                   (x, y, z), (1.38*s, 1.85*s, 2.02*s), .56, sign*.16)
        self.block("Thumb"+suffix, palm, (x-sign*s*.48, y-s*.74, z+s*.16),
                   (.76*s, .82*s, 1.08*s), .55)
        if glove:
            self.block("Glove.Stripe"+suffix, self.kit["shirtColor"], (x, y-s*.94, z),
                       (s*1.20, .008, .34*s), .12, sign*.16)

    def leg(self, sign: int, suffix: str) -> None:
        """Athletic sculpted thighs & calves, tailored football shorts, high pro socks and cleats."""
        width = self.w * .345
        def ring(t: float, scale: float) -> Ring:
            x, y, z = rig.leg_point(self, sign, t)
            return z, width * scale, width * 1.10 * scale, x, y

        self.loft("Leg"+suffix, "skin", [ring(t, k) for t, k in [
            (.08, .50), (.18, .54), (.32, .76), (.40, .74), (.46, .72),
            (.50, .74), (.55, .79), (.68, .98), (.82, 1.08), (.92, 1.12)]])

        hem = .57 if self.kit["pants"] == "shorts" else .39
        bend = [ring(.50, 1.14), ring(.60, 1.14)] if hem < .5 else []
        self.loft("Pants"+suffix, self.kit["pantsColor"], [
            ring(hem, 1.10), ring(hem+.07, 1.13), *bend, ring(.84, 1.16),
            ring(.92, 1.16), ring(.98, 1.12), ring(1.025, 1.02)], 16, .76)
        self.loft("Pants.Trim"+suffix, self.kit["trim"], [
            ring(hem, 1.115), ring(hem+.022, 1.13)], 16, .76)

        if not self.acc["sandals"]:
            # High pro football socks up to just below the knee
            self.loft("Sock"+suffix, "cream", [
                ring(.09, .58), ring(.22, .68), ring(.34, .81), ring(.44, .78)])
            for t in [.385, .418]:
                self.loft("Sock.Stripe"+suffix, self.kit["shirtColor"], [
                    ring(t, .818), ring(t+.016, .814)])
        x = ring(.1, 1)[3]
        self.foot(x, suffix)

    def foot(self, x: float, suffix: str) -> None:
        """Sleek modern low-cut football cleats with sculpted toebox and crisp soleplate."""
        color = "ink"
        self.loft("Sole"+suffix, self.kit["trim"], [
            (0.0, .052, .134, x, -.068),
            (.008, .056, .140, x, -.068),
            (.022, .057, .140, x, -.068)], 18, .76)
        self.loft("Footwear"+suffix, color, [
            (.018, .056, .139, x, -.068),
            (.046, .055, .135, x, -.066),
            (.068, .053, .122, x, -.058),
            (.082, .051, .096, x, -.036),
            (.112, .048, .058, x, .002)], 18, .80)
        for i in range(3):
            self.block("Lace"+suffix, "cream", (x, -.112+.019*i, .078+.009*i),
                       (.046, .009, .007), .18)
        for side in [-1, 1]:
            self.block("Boot.Trim"+suffix, self.kit["shirtColor"],
                       (x+.054*side, -.064, .044), (.006, .088, .016))

    def face(self) -> None:
        """Realistic oval human head with natural proportional facial features."""
        h, z = self.head, self.chin
        def ring(t: float, rx: float, ry: float, cy: float = -.008) -> Ring:
            return z + t*h, rx*h, ry*h, 0, cy*h

        # Anatomically realistic oval human cranium and tapered athletic jawline
        self.loft("Head", "skin", [ring(*row) for row in [
            (0.00, .110, .165, -.045),
            (.09, .210, .275, -.028),
            (.22, .295, .345, -.014),
            (.38, .335, .378, -.006),
            (.56, .348, .392, -.002),
            (.74, .342, .386, .004),
            (.86, .295, .338, .010),
            (.94, .205, .235, .012),
        ]], 24, .88)

        def p(x: float, y: float, t: float) -> Point:
            return x*h, y*h, z + t*h

        for s, side in [(-1, ".R"), (1, ".L")]:
            # Natural proportional ears
            self.block("Ear"+side, "skin", p(s*.352, .010, .44), (.058*h, .095*h, .185*h), .68)

            def decal(name: str, color: str, layer: int, coords: list[tuple[float, float]]) -> None:
                verts = [p(s*x, -.382 + .55*x*x - layer*.004, y) for x, y in coords]
                face = tuple(range(len(verts)))
                self.mesh(name+side, color, verts, [face if s > 0 else face[::-1]])

            # Compact, realistic human eyes & eyebrows (no anime oversized eyes)
            decal("Eye", "ink", 1, [(.085, .515), (.135, .492), (.215, .495), (.235, .515), (.180, .534), (.110, .532)])
            decal("Eye.White", "cream", 2, [(.098, .514), (.138, .498), (.205, .500), (.218, .514), (.175, .528), (.115, .526)])
            decal("Eye.Iris", "ink", 3, [(.132, .514), (.146, .499), (.172, .499), (.184, .514), (.170, .527), (.145, .527)])
            decal("Brow", "ink", 1, [(.068, .568), (.145, .586), (.242, .576), (.246, .592), (.146, .604), (.068, .584)])
            self.block("Smile"+side, "ink", p(.042*s, -.348, .218), (.072*h, .012*h, .010*h), .2)

        # Realistic nose bridge & tip
        self.loft("Nose", "skin", [
            (z+h*.315, h*.036, h*.040, 0, -h*.382),
            (z+h*.365, h*.028, h*.046, 0, -h*.405),
            (z+h*.505, h*.018, h*.022, 0, -h*.372)], 8)

        self.hair()
        if self.acc["conicalHat"]:
            self.hat()

    def hair(self) -> None:
        """Clean modern athletic short footballer haircuts (no anime spikes) reaching exact z = self.h."""
        h, z = self.head, self.chin
        def row(t: float, rx: float, ry: float, x: float = 0, y: float = .008) -> Ring:
            return z + h*t, rx*h, ry*h, x*h, y*h

        # Distinct clean realistic pro cuts per role, all reaching t = 1.000 exactly
        if self.role == "defender":
            # Crisp short buzz / high-fade cut
            self.loft("Hair", "ink", [
                row(.64, .354, .398, 0, .010),
                row(.78, .356, .398, 0, .010),
                row(.90, .312, .352, 0, .010),
                row(.97, .215, .248, 0, .010),
                row(1.00, .095, .112, 0, .008),
            ], 22, .88)
        elif self.role == "goalkeeper":
            # Classic neatly swept-back athletic cut
            self.loft("Hair", "ink", [
                row(.60, .358, .404, 0, .014),
                row(.76, .368, .414, 0, .018),
                row(.89, .332, .378, 0, .022),
                row(.965, .238, .275, 0, .024),
                row(1.00, .110, .130, 0, .022),
            ], 22, .85)
        else:
            # Modern FC Online textured crop / tapered fade (striker)
            self.loft("Hair", "ink", [
                row(.62, .356, .402, 0, .008),
                row(.77, .368, .414, 0, .004),
                row(.89, .335, .382, .006, -.004),
                row(.965, .242, .282, .008, -.008),
                row(1.00, .118, .142, .008, -.010),
            ], 22, .84)

        # Smooth tapered nape & neat athletic sideburns
        self.loft("Nape", "ink", [
            row(.26, .185, .120, 0, .245),
            row(.44, .268, .165, 0, .245),
            row(.64, .325, .215, 0, .185),
            row(.78, .315, .220, 0, .145),
        ], 16, .88)
        for side in [-1, 1]:
            self.loft("Sideburn", "ink", [
                row(.42, .024, .036, side*.336, -.072),
                row(.56, .042, .062, side*.338, -.068),
                row(.70, .056, .085, side*.332, -.055),
            ], 10, .86)

    def hat(self) -> None:
        """Optional conical hat (unused in Volta presets)."""
        h = self.head
        base = self.chin + h * .708
        def ring(t: float, r: float) -> Ring:
            return base + t*h, h*r, h*r, 0, 0
        self.loft("NonLa", "gold", [ring(0, .76), ring(.027, .78), ring(.479, .056), ring(.49, .022)], 24)

    def save(self, out: Path, animations: dict) -> dict:
        """Save editable parts, then merge by material for a compact skinned GLB."""
        self.torso()
        self.face()
        bpy.context.view_layer.update()
        points = [v.co for obj in self.parts if not obj.name.startswith("NonLa") for v in obj.data.vertices]
        if abs(min(p.z for p in points)) > 1e-5 or abs(max(p.z for p in points)-self.h) > 1e-5:
            raise ValueError(f"Player height or sole contact is incorrect: min={min(p.z for p in points):.6f} max={max(p.z for p in points):.6f} target={self.h:.6f}")
        scene = bpy.context.scene
        scene["character"] = json.dumps(self.data, ensure_ascii=False)
        armature, stats = rig.bind(self)
        armature["binding"] = json.dumps(stats)
        armature["tips"] = {b.name: b.length for b in armature.data.bones
                            if not b.children and b.use_deform}
        motion.bake(self, armature, animations)
        for area in bpy.context.screen.areas:
            if area.type == 'VIEW_3D':
                space = area.spaces.active
                space.shading.color_type = 'MATERIAL'
                space.overlay.show_floor = False
                space.region_3d.view_distance = self.h*1.77
                space.region_3d.view_location = Vector((0, 0, self.h*.54))
                space.region_3d.view_rotation = Vector((-.35, 1, -.12)).to_track_quat('-Z', 'Y')
                space.region_3d.view_perspective = 'ORTHO'
        bpy.ops.wm.save_as_mainfile(filepath=str(out / (self.role + ".blend")), compress=True, copy=True)
        armature.select_set(False)
        for part in self.parts:
            part.select_set(True)
        bpy.context.view_layer.objects.active = self.parts[0]
        bpy.ops.object.join()
        merged = bpy.context.active_object
        rig.validate(armature, [merged])
        merged.name = self.role
        merged.data.name = self.role
        merged["displayName"] = self.data["team"]["displayName"]
        merged["number"] = self.data["team"]["number"]
        merged["role"] = self.role
        merged["height"] = self.h
        merged["skills"] = ",".join(self.data["skills"])
        bpy.ops.export_scene.gltf(
            filepath=str(out / (self.role + ".glb")), export_format='GLB', export_apply=True,
            export_animations=True, export_animation_mode='ACTIONS', export_frame_range=False,
            export_anim_single_armature=True, export_force_sampling=True,
            export_optimize_animation_size=True, export_optimize_animation_keep_anim_armature=False,
            export_extras=True, export_yup=True,
            export_skins=True, export_all_influences=False, export_def_bones=False,
            export_draco_mesh_compression_enable=True, export_draco_mesh_compression_level=6,
            export_draco_position_quantization=14,
        )
        return {"role": self.role, "height": self.h, "parts": len(self.parts),
                "vertices": len(merged.data.vertices), "clips": len(bpy.data.actions), **stats}


def main() -> None:
    """Read the validated spec, generate a fresh Blender scene per preset and report."""
    parser = argparse.ArgumentParser()
    parser.add_argument("--spec", required=True, type=Path)
    parser.add_argument("--out", required=True, type=Path)
    args = parser.parse_args(sys.argv[sys.argv.index("--")+1:])
    spec = json.loads(args.spec.read_text(encoding="utf-8-sig"))
    out = args.out.resolve()
    out.mkdir(parents=True, exist_ok=True)
    generated = []
    for preset in spec["presets"]:
        if preset["role"] not in ("goalkeeper", "defender", "striker"):
            raise ValueError("Unsupported role")
        bpy.ops.wm.read_factory_settings(use_empty=True)
        bpy.context.preferences.filepaths.save_version = 0
        bpy.context.preferences.filepaths.file_preview_type = 'NONE'
        scene = bpy.context.scene
        scene.unit_settings.system = 'METRIC'
        scene.unit_settings.scale_length = 1
        player = Player(preset, spec["palette"])
        generated.append(player.save(out, spec["animations"]))
    print("PHUI_MODELS=" + json.dumps(generated), flush=True)


if __name__ == "__main__":
    main()
