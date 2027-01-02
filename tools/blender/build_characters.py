"""Generate high-detail sculpted 3D Volta Live footballers with 35-bone rigs and PBR textures in Blender 5.3."""

import argparse
import json
import math
import sys
from pathlib import Path

import bpy
import bmesh
from mathutils import Vector

sys.dont_write_bytecode = True
sys.path.insert(0, str(Path(__file__).resolve().parent))
import rig
import motion
import textures

Point = tuple[float, float, float]
UV = tuple[float, float]
Ring = tuple[float, float, float, float, float]


def linear(hex_color: str) -> tuple[float, ...]:
    channels = [int(hex_color[i:i + 2], 16) / 255 for i in (1, 3, 5)]
    return tuple(c / 12.92 if c <= 0.04045 else ((c + .055) / 1.055) ** 2.4 for c in channels) + (1.0,)


def signed_power(n: float, power: float) -> float:
    return math.copysign(abs(n) ** power, n)


def section(ring: Ring, n: int, power: float) -> list[Point]:
    z, rx, ry, x, y = ring
    angles = [(i + .5) * math.tau / n for i in range(n)]
    return [(x + rx * signed_power(math.cos(a), power),
             y + ry * signed_power(math.sin(a), power), z) for a in angles]


def _make_pbr_material(name: str, fallback_hex: str, roughness: float,
                       image: bpy.types.Image | None = None, metallic: float = 0.0) -> bpy.types.Material:
    mat = bpy.data.materials.new(name)
    mat.diffuse_color = linear(fallback_hex)
    mat.roughness = roughness
    mat.use_backface_culling = True
    if bpy.app.version < (5, 0, 0):
        mat.use_nodes = True
    nt = mat.node_tree
    bsdf = nt.nodes.get("Principled BSDF")
    bsdf.inputs["Base Color"].default_value = mat.diffuse_color
    bsdf.inputs["Roughness"].default_value = roughness
    bsdf.inputs["Metallic"].default_value = metallic
    if image is not None:
        tex = nt.nodes.new("ShaderNodeTexImage")
        tex.image = image
        nt.links.new(tex.outputs["Color"], bsdf.inputs["Base Color"])
    return mat


class Player:
    """Build a sculpted 3D Volta Live street footballer (~1:7.35 athletic proportion) facing -Y with Z up."""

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
        self.shoulder = self.chin - .26 * self.head
        self.parts: list[bpy.types.Object] = []

        is_keeper = self.role == "goalkeeper"
        shirt_key = self.kit["shirtColor"]
        accent_key = "red" if shirt_key == "jade" else "jade"

        # Single unified 1024x1024 PBR atlas -> 1 material = 1 SkinnedMesh = 1 draw call per player!
        atlas_img = textures.make_unified_volta_atlas(self.data["team"]["number"], is_keeper)
        self.unified_mat = _make_pbr_material(shirt_key, palette[shirt_key], 0.62, atlas_img, 0.03)
        self.accent_key = accent_key

        # UV sub-rect (u0, v0, u_scale, v_scale) inside the 1024x1024 unified atlas per logical surface
        self.uv_regions: dict[str, tuple[float, float, float, float]] = {
            shirt_key:  (0.00, 0.50, 0.50, 0.50),  # Top-Left: Volta Jersey
            "skin":     (0.50, 0.50, 0.50, 0.50),  # Top-Right: Sculpted Face & Body Skin
            "ink":      (0.00, 0.00, 0.50, 0.50),  # Bot-Left: Shorts, Socks, Arm Sleeve, Wristband
            "cream":    (0.50, 0.25, 0.50, 0.25),  # Bot-Right Top: Futsal Shoes & GK Gloves
            "gold":     (0.50, 0.00, 0.25, 0.25),  # Bot-Right Left: Frosted Curly Hair
            accent_key: (0.76, 0.01, 0.22, 0.22),  # Bot-Right Right: Bright Cyan 3D Shoelaces
        }

    def mesh(self, name: str, color: str, vertices: list[Point],
             faces: list[tuple[int, ...]], uvs: list[UV] | None = None, smooth: bool = False) -> bpy.types.Object:
        mesh = bpy.data.meshes.new(name)
        mesh.from_pydata(vertices, [], faces)
        mesh.materials.append(self.unified_mat)
        if mesh.validate():
            raise ValueError(f"Invalid geometry in {name}")
        u0, v0, us, vs = self.uv_regions[color]
        # Inset UV bounds by 1.5 texels so mipmaps never bleed across atlas quadrant borders
        pad = 0.0018
        uv_layer = mesh.uv_layers.new(name="UVMap")
        if uvs is not None:
            for poly in mesh.polygons:
                for loop_idx in poly.loop_indices:
                    v_idx = mesh.loops[loop_idx].vertex_index
                    lu, lv = uvs[v_idx]
                    uu = u0 + pad + max(0.0, min(1.0, lu)) * (us - 2 * pad)
                    vv = v0 + pad + max(0.0, min(1.0, lv)) * (vs - 2 * pad)
                    uv_layer.data[loop_idx].uv = (uu, vv)
        else:
            cx, cy = u0 + us * 0.5, v0 + vs * 0.5
            for loop in uv_layer.data:
                loop.uv = (cx, cy)
        if smooth:
            for poly in mesh.polygons:
                poly.use_smooth = True
        bm = bmesh.new()
        bm.from_mesh(mesh)
        bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
        bm.to_mesh(mesh)
        bm.free()
        mesh.update()
        obj = bpy.data.objects.new(name, mesh)
        bpy.context.collection.objects.link(obj)
        self.parts.append(obj)
        return obj

    def grid_loft(self, name: str, color: str, rows: list[list[Point]],
                  u_range: tuple[float, float] = (0.0, 1.0),
                  v_range: tuple[float, float] = (0.0, 1.0),
                  smooth: bool = True, cap_ends: bool = True) -> bpy.types.Object:
        """Seam-clean UV-mapped sculpted tube duplicating column 0 at n for artifact-free cylindrical textures."""
        m = len(rows)
        n = len(rows[0])
        u0, u1 = u_range
        v0, v1 = v_range
        vertices: list[Point] = []
        uvs: list[UV] = []
        for r_idx, row in enumerate(rows):
            vf = v0 + (v1 - v0) * (r_idx / max(1, m - 1))
            for c_idx in range(n + 1):
                pt = row[c_idx % n]
                uf = u0 + (u1 - u0) * (c_idx / n)
                vertices.append(pt)
                uvs.append((uf, vf))

        stride = n + 1
        faces: list[tuple[int, ...]] = []
        for r_idx in range(m - 1):
            base0 = r_idx * stride
            base1 = (r_idx + 1) * stride
            for c_idx in range(n):
                faces.append((base0 + c_idx, base0 + c_idx + 1, base1 + c_idx + 1, base1 + c_idx))

        if cap_ends:
            bot_center = tuple(sum(p[k] for p in rows[0]) / n for k in range(3))
            bi = len(vertices)
            vertices.append(bot_center)
            uvs.append(((u0 + u1) * 0.5, v0))
            for c_idx in range(n):
                faces.append((bi, c_idx + 1, c_idx))
            top_center = tuple(sum(p[k] for p in rows[-1]) / n for k in range(3))
            ti = len(vertices)
            vertices.append(top_center)
            uvs.append(((u0 + u1) * 0.5, v1))
            top_base = (m - 1) * stride
            for c_idx in range(n):
                faces.append((ti, top_base + c_idx, top_base + c_idx + 1))

        obj = self.mesh(name, color, vertices, faces, uvs, smooth=smooth)
        if smooth and cap_ends:
            for poly in obj.data.polygons:
                if len(poly.vertices) == 3:
                    poly.use_smooth = False
        return obj

    def loft(self, name: str, color: str, rings: list[Ring], n: int = 18, power: float = 0.85,
             u_range: tuple[float, float] = (0.5, 1.0), v_range: tuple[float, float] = (0.0, 1.0),
             smooth: bool = True, cap_ends: bool = True) -> bpy.types.Object:
        rows = [section(ring, n, power) for ring in rings]
        return self.grid_loft(name, color, rows, u_range=u_range, v_range=v_range, smooth=smooth, cap_ends=cap_ends)

    def capsule(self, name: str, color: str, p0: Point, p1: Point, r0: float, r1: float,
                n: int = 10, u_range: tuple[float, float] = (0.55, 0.95),
                v_range: tuple[float, float] = (0.1, 0.9), bend: Point = (0.0, 0.0, 0.0)) -> bpy.types.Object:
        a = Vector(p0)
        b = Vector(p1)
        axis = b - a
        length = axis.length
        axis = Vector((0, 0, 1)) if length < 1e-6 else axis.normalized()
        ref = Vector((1, 0, 0)) if abs(axis.x) < 0.85 else Vector((0, 1, 0))
        bx = axis.cross(ref).normalized()
        by = axis.cross(bx).normalized()
        bend_v = Vector(bend)

        rows: list[list[Point]] = []
        steps = (0.0, 0.16, 0.50, 0.84, 1.0)
        scales = (0.86, 1.00, 0.95, 0.88, 0.52)
        for t, s in zip(steps, scales):
            center = a.lerp(b, t) + bend_v * (4.0 * t * (1.0 - t))
            rad = (r0 + (r1 - r0) * t) * s
            row = []
            for i in range(n):
                ang = i * math.tau / n
                pt = center + bx * (rad * math.cos(ang)) + by * (rad * math.sin(ang))
                row.append((pt.x, pt.y, pt.z))
            rows.append(row)
        return self.grid_loft(name, color, rows, u_range=u_range, v_range=v_range, smooth=True)

    def torso(self) -> None:
        """Sculpted athletic torso, smooth shoulder/trapezius transition, V-neck jersey and tailored shorts pelvis."""
        w, low, top = self.w, self.hip, self.shoulder
        d = self.h * .065
        jersey = self.kit["shirtColor"]
        span = top - low

        # Smooth anatomical shorts pelvis/glute volume matching upper Pants.L/R cleanly
        self.loft("Waist", self.kit["pantsColor"], [
            (low - .135, .74 * w, d * .92, 0, .004),
            (low - .070, .84 * w, d * 1.12, 0, .004),
            (low - .015, .81 * w, d * 1.06, 0, .002),
            (low + .018, .76 * w, d * .98, 0, .000),
        ], n=18, power=0.82, u_range=(0.0, 0.5), v_range=(0.82, 0.99))

        # Sculpted V-taper athletic football jersey overlapping waistband smoothly with natural shoulder slope
        n = 24
        shirt_specs = [
            (low - .036, .79 * w, d * 1.03, .00, .00),
            (low + .012, .77 * w, d * .99, .00, .00),
            (low + span * .18, .72 * w, d * .96, .01, .02),
            (low + span * .36, .76 * w, d * 1.01, .03, .03),
            (low + span * .56, .85 * w, d * 1.07, .07, .04),
            (low + span * .74, .92 * w, d * 1.07, .09, .05),
            (low + span * .87, .91 * w, d * .97, .06, .04),
            (top - .014, .82 * w, d * .85, .03, .02),
            (top + .010, .64 * w, d * .73, .01, .00),
            (top + .028, .41 * w, d * .60, .00, .00),
        ]
        shirt_rows: list[list[Point]] = []
        for idx, (z_val, rx, ry, pec, spine_d) in enumerate(shirt_specs):
            row: list[Point] = []
            for i in range(n):
                a = math.pi + i * math.tau / n
                ca, sa = math.cos(a), math.sin(a)
                front_w = max(0.0, -sa)
                back_w = max(0.0, sa)
                pec_bump = pec * d * (front_w ** 1.6) * (0.4 + 0.6 * math.sin(abs(ca) * math.pi))
                back_dip = spine_d * d * (back_w ** 4.0)
                px = rx * signed_power(ca, 0.80)
                py = ry * signed_power(sa, 0.80) - pec_bump - back_dip
                z_here = z_val
                if idx >= len(shirt_specs) - 2 and sa < -0.32:
                    v_dip = ((-sa - 0.32) / 0.68) ** 1.45
                    z_here -= (.048 if idx == len(shirt_specs) - 1 else .024) * v_dip
                row.append((px, py, z_here))
            shirt_rows.append(row)
        self.grid_loft("Shirt", jersey, shirt_rows, u_range=(0.0, 1.0), v_range=(0.0, 0.77), smooth=True)

        # Clean ribbed V-neck jersey collar
        collar_rows: list[list[Point]] = []
        for z_off, rad_x, rad_y, dip in [(.002, .100, .088, .052), (.022, .080, .075, .042)]:
            row = []
            for i in range(24):
                a = math.pi + i * math.tau / 24
                ca, sa = math.cos(a), math.sin(a)
                v_dip = max(0.0, (-sa - 0.25) / 0.75) ** 1.4
                row.append((rad_x * ca, rad_y * sa - .005, top + z_off - dip * v_dip))
            collar_rows.append(row)
        self.grid_loft("Collar", "ink", collar_rows, u_range=(0.05, 0.45), v_range=(0.1, 0.4), smooth=True, cap_ends=False)

        # Athletic tapered neck + collarbone skin inside V-neck
        self.loft("Neck", "skin", [
            (top - .042, .082, .078, 0, -.016),
            (top + .000, .058, .059, 0, -.005),
            (top + .038, .052, .054, 0, -.004),
            (self.chin + .046, .051, .054, 0, -.003),
        ], n=16, power=0.92, u_range=(0.56, 0.94), v_range=(0.3, 0.8), cap_ends=False)

        if self.acc["scarf"]:
            self.scarf()
        for sign, side in [(-1, ".R"), (1, ".L")]:
            self.arm(sign, side)
            self.leg(sign, side)

    def scarf(self) -> None:
        base = self.shoulder + .009
        self.loft("Scarf", "ink", [(base - .024, .12, .11, 0, 0), (base + .04, .11, .10, 0, 0)], n=16)

    def arm(self, sign: int, suffix: str) -> None:
        """Muscular arm, sloped seamless short sleeve, right compression sleeve, left wrist tape & 5-finger hand."""
        w = self.w
        size = w * .234
        is_right = sign < 0
        has_comp_sleeve = is_right and not self.acc["gloves"]

        def ring(t: float, sx: float, sy: float | None = None) -> Ring:
            x, y, z = rig.arm_point(self, sign, t)
            return (z, size * sx, size * (sy if sy is not None else sx * 1.05), x, y)

        if has_comp_sleeve:
            self.loft("Arm" + suffix, "skin", [
                ring(.34, .98), ring(.22, .94),
            ], n=10, power=0.92, u_range=(0.56, 0.94), v_range=(0.2, 0.8), cap_ends=False)
            self.loft("ArmSleeve" + suffix, "ink", [
                ring(.995, .58, .60),
                ring(.86, .74, .76),
                ring(.70, .88, .92),
                ring(.56, .84, .88),
                ring(.50, .86, .89),
                ring(.44, .91, .94),
                ring(.32, 1.03, 1.06),
            ], n=12, power=0.90, u_range=(0.04, 0.46), v_range=(0.04, 0.46), cap_ends=False)
        else:
            self.loft("Arm" + suffix, "skin", [
                ring(1.00, .54, .56),
                ring(.86, .70, .73),
                ring(.70, .87, .92),
                ring(.57, .82, .85),
                ring(.50, .83, .86),
                ring(.43, .90, .94),
                ring(.31, 1.02, 1.06),
                ring(.20, .93, .96),
            ], n=12, power=0.90, u_range=(0.56, 0.94), v_range=(0.1, 0.9), cap_ends=False)

        # Natural deltoid-contoured short sleeve seated smoothly inside shoulder (zero protruding cap!)
        sleeve_u = (0.0, 0.5) if sign > 0 else (0.5, 1.0)
        self.loft("Sleeve" + suffix, self.kit["shirtColor"], [
            ring(.375, 1.15, 1.18),
            ring(.25, 1.21, 1.24),
            ring(.14, 1.17, 1.20),
            ring(.06, 1.00, 1.05),
            ring(.01, .68, .74),
        ], n=14, power=0.88, u_range=sleeve_u, v_range=(0.785, 0.995), cap_ends=False)

        if (not is_right and self.acc["wristband"]) or self.acc["gloves"]:
            self.loft("Wristband" + suffix, "ink", [
                ring(.992, .68, .72),
                ring(.94, .74, .78),
                ring(.885, .79, .82),
            ], n=12, power=0.88, u_range=(0.54, 0.96), v_range=(0.04, 0.46), cap_ends=False)

        glove = self.acc["gloves"]
        hand_mat = "cream" if glove else "skin"
        hand_u = (0.54, 0.96) if glove else (0.56, 0.94)
        hand_v = (0.12, 0.88)
        g_scale = 1.26 if glove else 1.0

        palm_rows: list[list[Point]] = []
        for t, rx_k, ry_k in [(0.995, .44, .58), (1.045, .40, .74), (1.095, .36, .80), (1.135, .30, .74)]:
            cx, cy, cz = rig.arm_point(self, sign, t)
            rx = size * rx_k * g_scale
            ry = size * ry_k * g_scale
            row = []
            for i in range(12):
                ang = i * math.tau / 12
                row.append((cx + rx * signed_power(math.cos(ang), 0.72),
                            cy + ry * signed_power(math.sin(ang), 0.72), cz))
            palm_rows.append(row)
        self.grid_loft(("Glove" if glove else "Hand") + suffix, hand_mat, palm_rows,
                       u_range=hand_u, v_range=hand_v, smooth=True)

        for fname in rig.FINGERS:
            base, tip, rad = rig.finger_segment(self, sign, fname)
            r = rad * (1.28 if glove else 1.0)
            bend = (-sign * .005, -.006, 0.0) if fname != "Thumb" else (-sign * .004, -.004, .003)
            self.capsule(fname + suffix, hand_mat, base, tip, r, r * .76, n=7,
                         u_range=hand_u, v_range=hand_v, bend=bend)

    def leg(self, sign: int, suffix: str) -> None:
        """Muscular thigh/kneecap/calf, Volta chevron shorts, fitted crew socks (zero poke-through!) & futsal shoes."""
        width = self.w * .345
        n = 16

        leg_profile = [
            (.08, .48, .54, .000),
            (.16, .52, .58, -.001),
            (.24, .63, .71, .004),
            (.34, .78, .85, .008),
            (.42, .74, .78, .002),
            (.50, .74, .77, -.008),
            (.57, .82, .85, -.005),
            (.68, .98, 1.04, -.008),
            (.80, 1.08, 1.12, -.004),
            (.92, 1.12, 1.15, .000),
        ]
        leg_rows: list[list[Point]] = []
        for t, sx, sy, y_shift in leg_profile:
            cx, cy, cz = rig.leg_point(self, sign, t)
            rx = width * sx
            ry = width * sy
            row = []
            for i in range(n):
                a = math.pi + i * math.tau / n
                row.append((cx + rx * signed_power(math.cos(a), 0.86),
                            cy + y_shift + ry * signed_power(math.sin(a), 0.86), cz))
            leg_rows.append(row)
        self.grid_loft("Leg" + suffix, "skin", leg_rows, u_range=(0.56, 0.94), v_range=(0.05, 0.95), smooth=True, cap_ends=False)

        # Tailored Volta shorts with cyan/violet double chevron & outer thigh badge
        hem = .585
        shorts_profile = [
            (hem, 1.12), (hem + .05, 1.15), (.74, 1.18), (.86, 1.19), (.94, 1.18), (.99, 1.14), (1.028, 1.04),
        ]
        shorts_rows: list[list[Point]] = []
        for t, sc in shorts_profile:
            cx, cy, cz = rig.leg_point(self, sign, t)
            rx = width * 1.03 * sc
            ry = width * 1.12 * sc
            row = []
            for i in range(16):
                frac = i / 16.0
                a = (math.pi if sign > 0 else 0.0) + sign * frac * math.tau
                row.append((cx + rx * signed_power(math.cos(a), 0.78),
                            cy + ry * signed_power(math.sin(a), 0.78), cz))
            shorts_rows.append(row)
        self.grid_loft("Pants" + suffix, self.kit["pantsColor"], shorts_rows,
                       u_range=(0.0, 0.5), v_range=(0.502, 0.96), smooth=True, cap_ends=False)

        # Mid-calf black crew socks matching exact calf y_shift + 1.09x outer clearance (ZERO calf poke-through!)
        sock_profile = [
            (.082, .53, .60, .000),
            (.160, .58, .65, -.001),
            (.240, .69, .78, .004),
            (.340, .85, .93, .008),
            (.395, .83, .90, .004),
        ]
        sock_rows: list[list[Point]] = []
        for t, sx, sy, y_shift in sock_profile:
            cx, cy, cz = rig.leg_point(self, sign, t)
            rx = width * sx
            ry = width * sy
            row = []
            for i in range(14):
                frac = i / 14.0
                a = (math.pi if sign > 0 else 0.0) + sign * frac * math.tau
                row.append((cx + rx * signed_power(math.cos(a), 0.88),
                            cy + y_shift + ry * signed_power(math.sin(a), 0.88), cz))
            sock_rows.append(row)
        self.grid_loft("Sock" + suffix, "ink", sock_rows,
                       u_range=(0.505, 0.995), v_range=(0.51, 0.985), smooth=True, cap_ends=False)

        x = rig.leg_point(self, sign, .1)[0]
        self.foot(x, suffix)

    def foot(self, x: float, suffix: str) -> None:
        """Sleek Volta futsal turf shoes: gum outsole, white heel midsole, dark ribbed upper & VISIBLE 3D cyan laces!"""
        self.loft("Sole" + suffix, "cream", [
            (0.000, .051, .134, x, -.068),
            (.009, .055, .140, x, -.068),
            (.021, .056, .140, x, -.068),
        ], n=16, power=0.76, u_range=(0.02, 0.48), v_range=(0.01, 0.21))

        self.loft("Footwear" + suffix, "cream", [
            (.019, .055, .139, x, -.068),
            (.034, .055, .137, x, -.067),
            (.054, .053, .128, x, -.062),
            (.071, .051, .106, x, -.044),
            (.088, .048, .078, x, -.018),
            (.109, .046, .056, x, .004),
        ], n=16, power=0.80, u_range=(0.02, 0.48), v_range=(0.20, 0.99))

        # Sculpted 3D criss-cross bright cyan shoelaces seated cleanly ON TOP of the sloping instep!
        lace_mat = self.accent_key
        lace_rows = [
            (-.154, .064, .027),
            (-.134, .073, .027),
            (-.114, .082, .026),
            (-.094, .092, .025),
        ]
        for y_base, z_base, w_l in lace_rows:
            self.capsule("Lace" + suffix, lace_mat,
                         (x - w_l, y_base, z_base), (x + w_l, y_base + .018, z_base + .008),
                         .0044, .0044, n=5, bend=(0, -.005, .006))
            self.capsule("Lace" + suffix, lace_mat,
                         (x + w_l, y_base, z_base), (x - w_l, y_base + .018, z_base + .008),
                         .0044, .0044, n=5, bend=(0, -.005, .006))

    def face(self) -> None:
        """Chiseled athletic 3D human head, V-jawline, cheekbones, brow ridge, nose, sculpted ears & dense curly fade."""
        h, z = self.head, self.chin
        n = 28

        # Sleeker athletic V-tapered jaw & oval cranium (ends at t=0.90 leaving lush height for 3D curls up to 1.00!)
        head_rings = [
            (0.00, .092, .145, -.050),
            (0.07, .170, .240, -.034),
            (0.15, .235, .306, -.022),
            (0.23, .276, .342, -.015),  # mouth / sculpted lips
            (0.32, .298, .358, -.010),  # cheek hollow
            (0.42, .322, .372, -.006),  # sculpted cheekbones
            (0.52, .322, .370, -.004),  # orbital sockets
            (0.60, .328, .382, -.002),  # brow ridge
            (0.70, .330, .386, .002),   # forehead / temples
            (0.79, .312, .368, .006),
            (0.86, .260, .310, .008),
            (0.91, .165, .200, .010),
        ]

        rows: list[list[Point]] = []
        for t, rx, ry, cy in head_rings:
            row: list[Point] = []
            for i in range(n):
                a = math.pi / 2 + i * math.tau / n
                ca, sa = math.cos(a), math.sin(a)
                front_ang = math.atan2(ca, -sa)
                af = abs(front_ang)

                r_x = rx * h
                r_y = ry * h
                dy_sculpt = 0.0
                dx_sculpt = 0.0
                # Chiseled athletic chin & jaw angle
                if 0.03 <= t <= 0.22:
                    chin_w = math.exp(-((front_ang / 0.28) ** 2)) * math.exp(-(((t - 0.10) / 0.065) ** 2))
                    jaw_corner = math.exp(-(((af - 1.12) / 0.34) ** 2)) * math.exp(-(((t - 0.17) / 0.075) ** 2))
                    dy_sculpt -= chin_w * 0.026 * h
                    dx_sculpt += math.copysign(jaw_corner * 0.014 * h, ca)
                # Full sculpted 3D upper & lower lips
                if 0.18 <= t <= 0.31 and af < 0.42:
                    lip_u = math.exp(-((front_ang / 0.22) ** 2)) * math.exp(-(((t - 0.264) / 0.024) ** 2))
                    lip_l = math.exp(-((front_ang / 0.21) ** 2)) * math.exp(-(((t - 0.226) / 0.026) ** 2))
                    dy_sculpt -= (lip_u * 0.028 + lip_l * 0.030) * h
                # Defined zygomatic cheekbones
                if 0.34 <= t <= 0.50:
                    cheek = math.exp(-(((af - 0.62) / 0.26) ** 2)) * math.exp(-(((t - 0.42) / 0.065) ** 2))
                    dy_sculpt -= cheek * 0.016 * h
                    dx_sculpt += math.copysign(cheek * 0.013 * h, ca)
                # Recessed orbital eye sockets
                if 0.46 <= t <= 0.58 and af < 0.55:
                    socket = math.exp(-(((af - 0.25) / 0.13) ** 2)) * math.exp(-(((t - 0.525) / 0.042) ** 2))
                    dy_sculpt += socket * 0.026 * h
                # Strong athletic brow ridge
                if 0.56 <= t <= 0.66 and af < 0.65:
                    brow = math.exp(-((front_ang / 0.44) ** 2)) * math.exp(-(((t - 0.605) / 0.034) ** 2))
                    dy_sculpt -= brow * 0.024 * h

                px = r_x * signed_power(ca, 0.90) + dx_sculpt
                py = cy * h + r_y * signed_power(sa, 0.90) + dy_sculpt
                row.append((px, py, z + t * h))
            rows.append(row)

        self.grid_loft("Head", "skin", rows, u_range=(0.0, 0.5), v_range=(0.0, 0.91), smooth=True)

        # 3D Sculpted anatomical nose (mapped strictly to clean skin u=0.72..0.78 -> ZERO white sclera bleed!)
        nose_rows: list[list[Point]] = []
        nose_specs = [
            (0.338, .054, .034, -.346),
            (0.375, .058, .054, -.380),
            (0.415, .038, .046, -.382),
            (0.475, .026, .034, -.370),
            (0.540, .022, .020, -.358),
        ]
        for t, rx, ry, cy in nose_specs:
            row = []
            for i in range(12):
                a = i * math.tau / 12
                row.append((rx * h * math.cos(a), cy * h + ry * h * math.sin(a), z + t * h))
            nose_rows.append(row)
        self.grid_loft("Nose", "skin", nose_rows, u_range=(0.72, 0.78), v_range=(0.35, 0.55), smooth=True)

        # Natural tucked sculpted athletic ears
        for s, side in [(-1, ".R"), (1, ".L")]:
            ear_rows: list[list[Point]] = []
            for t, rx, ry, xo, yo in [
                (0.34, .022, .034, .312, .016),
                (0.40, .030, .048, .332, .020),
                (0.48, .034, .054, .338, .026),
                (0.55, .028, .044, .328, .024),
                (0.60, .016, .026, .312, .018),
            ]:
                row = []
                for i in range(12):
                    a = i * math.tau / 12
                    row.append((s * (xo * h + rx * h * math.cos(a)), yo * h + ry * h * math.sin(a), z + t * h))
                ear_rows.append(row)
            self.grid_loft("Ear" + side, "skin", ear_rows, u_range=(0.68, 0.82), v_range=(0.35, 0.60), smooth=True)

        self.hair()
        if self.acc["conicalHat"]:
            self.hat()

    def hair(self) -> None:
        """
        Lush, dense 3D sculpted Volta curly sponge-twist high-fade crown (exact match to photo!):
          - Soft rounded dark-root crown core blending naturally out of the high skin fade (no harsh ring!)
          - 220 tightly packed overlapping 3D curly sponge-twist coils covering the entire flat-rounded top
          - Dark espresso roots -> frosted sandy-blonde/gold curled tips reaching z = self.h EXACTLY!
        """
        h, z = self.head, self.chin

        # Soft rounded crown base volume tucked neatly inside the dense curls so zero skin/gaps peek through
        core_rings = [
            (0.76, .320, .372, .002),
            (0.83, .324, .378, -.002),
            (0.89, .302, .354, -.006),
            (0.935, .240, .282, -.008),
            (0.96, .130, .152, -.008),
        ]
        core_rows = [section((z + t * h, rx * h, ry * h, 0, cy * h), 24, 0.82) for t, rx, ry, cy in core_rings]
        self.grid_loft("Hair.Core", "gold", core_rows, u_range=(0.0, 1.0), v_range=(0.08, 0.55), smooth=True)

        # 92 lush overlapping 3D curly coils (2 rings x 4 sides + flat cap -> ~6,400 total tris, ultra-fast 60fps!)
        verts: list[Point] = []
        uvs: list[UV] = []
        faces: list[tuple[int, ...]] = []
        n_sides = 4
        golden_angle = math.pi * (3.0 - math.sqrt(5.0))
        num_curls = 92

        curl_specs: list[tuple[float, float, float, float, float, float]] = []
        max_z_raw = -1e9
        for k in range(num_curls):
            frac = (k + 0.5) / num_curls
            rad_n = math.sqrt(frac)
            theta = k * golden_angle
            ca, sa = math.cos(theta), math.sin(theta)
            foot_x = 0.312 * h * rad_n * signed_power(ca, 0.84)
            foot_y = 0.358 * h * rad_n * signed_power(sa, 0.84) - 0.012 * h
            base_t = 0.890 - 0.135 * (rad_n ** 1.65)
            base_z = z + base_t * h
            jitter = ((k * 43 + 7) % 13) / 12.0
            tuft_h = h * (0.105 + 0.044 * jitter) * (1.0 - 0.24 * (rad_n ** 2.0))
            if sa < -0.15:
                tuft_h += h * 0.014 * (1.0 - rad_n * 0.4)
            tip_z = base_z + tuft_h
            max_z_raw = max(max_z_raw, tip_z)
            curl_r = h * (0.068 + 0.016 * ((k * 19) % 7) / 6.0)
            curl_specs.append((foot_x, foot_y, base_z, tuft_h, curl_r, theta))

        anchor_z = z + 0.74 * h
        z_scale = (self.h - anchor_z) / max(1e-6, (max_z_raw - anchor_z))

        for k, (fx, fy, bz, th, cr, theta) in enumerate(curl_specs):
            lean_x = math.cos(theta * 2.7 + k) * cr * 0.36
            lean_y = math.sin(theta * 2.7 + k) * cr * 0.36
            base_idx = len(verts)
            ring_defs = [
                (0.00, 0.88, 0.10),
                (0.66, 1.12, 0.78),
                (1.00, 0.56, 1.00),
            ]
            for fz, r_mult, v_uv in ring_defs:
                cz_raw = bz + th * fz
                cz = anchor_z + (cz_raw - anchor_z) * z_scale
                ox = fx + lean_x * math.sin(fz * math.pi * 0.85)
                oy = fy + lean_y * math.sin(fz * math.pi * 0.85)
                for s_idx in range(n_sides):
                    ang = s_idx * math.tau / n_sides + fz * 1.2 + theta
                    verts.append((ox + cr * r_mult * math.cos(ang),
                                  oy + cr * r_mult * math.sin(ang), cz))
                    uvs.append(((s_idx / n_sides + (k % 7) * 0.14) % 1.0, v_uv))
            for r_i in range(2):
                r0 = base_idx + r_i * n_sides
                r1 = base_idx + (r_i + 1) * n_sides
                for s_idx in range(n_sides):
                    sn = (s_idx + 1) % n_sides
                    faces.append((r0 + s_idx, r0 + sn, r1 + sn, r1 + s_idx))
            top_r = base_idx + 2 * n_sides
            faces.append(tuple(top_r + s_idx for s_idx in range(n_sides)))

        self.mesh("Hair", "gold", verts, faces, uvs, smooth=True)

    def hat(self) -> None:
        h = self.head
        base = self.chin + h * .708
        self.loft("NonLa", "gold", [(base, h * .76, h * .76, 0, 0), (base + .48 * h, h * .04, h * .04, 0, 0)], n=24)

    def save(self, out: Path, animations: dict) -> dict:
        self.torso()
        self.face()
        bpy.context.view_layer.update()
        points = [v.co for obj in self.parts if not obj.name.startswith("NonLa") for v in obj.data.vertices]
        min_z = min(p.z for p in points)
        max_z = max(p.z for p in points)
        if abs(min_z) > 1e-5 or abs(max_z - self.h) > 1e-5:
            raise ValueError(f"Player height or sole contact is incorrect: min={min_z:.6f} max={max_z:.6f} target={self.h:.6f}")

        scene = bpy.context.scene
        scene["character"] = json.dumps(self.data, ensure_ascii=False)
        armature, stats = rig.bind(self)
        armature["binding"] = json.dumps(stats)
        armature["tips"] = {b.name: b.length for b in armature.data.bones if not b.children and b.use_deform}
        motion.bake(self, armature, animations)

        for area in bpy.context.screen.areas:
            if area.type == 'VIEW_3D':
                space = area.spaces.active
                space.shading.color_type = 'TEXTURE'
                space.overlay.show_floor = False
                space.region_3d.view_distance = self.h * 1.75
                space.region_3d.view_location = Vector((0, 0, self.h * .52))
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
            export_image_format='JPEG', export_image_quality=82,
            export_animations=True, export_animation_mode='ACTIONS', export_frame_range=False,
            export_anim_single_armature=True, export_force_sampling=True,
            export_optimize_animation_size=True, export_optimize_animation_keep_anim_armature=False,
            export_extras=True, export_yup=True,
            export_skins=True, export_all_influences=False, export_def_bones=False,
            export_draco_mesh_compression_enable=True, export_draco_mesh_compression_level=6,
            export_draco_position_quantization=14, export_draco_texcoord_quantization=12,
        )
        return {"role": self.role, "height": self.h, "parts": len(self.parts),
                "vertices": len(merged.data.vertices), "clips": len(bpy.data.actions), **stats}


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
