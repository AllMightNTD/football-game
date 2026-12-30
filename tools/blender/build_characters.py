"""Generate editable, rigged Hanoi players and compressed skinned GLBs with Blender 4+."""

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
    """Build a neutral, symmetrical A-pose in metres, facing -Y with Z up."""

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
        self.shoulder = self.chin - .11 * self.head
        self.parts: list[bpy.types.Object] = []
        self.colors = {}
        for key, value in palette.items():
            mat = bpy.data.materials.new(key)
            mat.diffuse_color = linear(value)
            mat.roughness = .93
            if bpy.app.version < (5, 0, 0):
                mat.use_nodes = True
            shader = mat.node_tree.nodes.get("Principled BSDF")
            shader.inputs["Base Color"].default_value = mat.diffuse_color
            shader.inputs["Roughness"].default_value = .93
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
        """Create a closed solid from successive rounded or rectangular sections."""
        soft = name.startswith(("Arm","Head","Neck","Shirt","Hem","Waist","Sleeve",
                                "Pants","Leg","Sock","Footwear","Hand","Ear","Hair","Nape"))
        if soft:
            n = max(n, 16)
            if name.startswith(("Pants","Waist","Footwear")):
                power = max(power,.76)
            if name in ("Shirt","Hem"):
                power = .58
        vertices = [v for ring in rings for v in section(ring, n, power)]
        faces = [tuple(reversed(range(n))), tuple(range(len(vertices)-n, len(vertices)))]
        for start in range(0, len(vertices) - n, n):
            for i in range(n):
                a, b = start+i, start+(i+1) % n
                faces.append((a, b, b+n, a+n))
        obj = self.mesh(name, color, vertices, faces)
        if soft:
            # Smooth the silhouette while keeping flat caps, decals and hair tips.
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
        """Flat five-point star on the jersey."""
        vertices = [(x, y, z)]
        for i in range(10):
            a = math.pi * i / 5
            r = radius if i % 2 == 0 else radius * .45
            vertices.append((x-r * math.sin(a), y, z+r * math.cos(a)))
        color = "gold" if self.kit["shirtColor"] != "gold" else "red"
        self.mesh("Star", color, vertices, [(0, 1+i, 1+(i+1) % 10) for i in range(10)])

    def number(self, y: float, z: float, height: float, back: bool) -> None:
        """Extruded sports numerals. Reverse X on the back so digits read correctly."""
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
                           (.45*height, .004, .14*height), 0)
                self.block("Number.Flag", color, (direction*(mid-.063)*height, y, z+.383*height),
                           (.248*height, .004, .14*height), 0, direction*.46)
            for key in strokes[int(digit)]:
                sx, sz = segments[key]
                if digit == "1":
                    sx = .025
                dx, dz = (.62, .14) if key in "adg" else (.14, .44)
                x = (mid + sx) * height * (-1 if back else 1)
                self.block("Number", color, (x, y, z+sz*height), (dx*height, .004, dz*height), 0)

    def torso(self) -> None:
        """Tapered football shirt with trim, collar, crest and two jersey numbers."""
        w, low, top = self.w, self.hip, self.shoulder
        d = self.h * .069
        jersey, trim = self.kit["shirtColor"], self.kit["trim"]
        chest = w * (.84 if self.kit["shirt"] == "tee" else .74)
        self.loft("Waist", self.kit["pantsColor"], [
            (low-.126, .74*w, d*.82, 0, 0), (low-.05, .85*w, d*1.08, 0, 0),
            (low-.012, .80*w, d*1.04, 0, 0), (low, .76*w, d*.92, 0, 0)], 16, .4)
        self.loft("Shirt", jersey, [
            (low-.022, .78*w, d*.9, 0, 0), (low+.02, .80*w, d, 0, 0),
            (low+(top-low)*.14, .74*w, d, 0, 0),
            (low+(top-low)*.21, .73*w, d, 0, 0), (low+(top-low)*.44, .76*w, d, 0, 0),
            (low+(top-low)*.64, chest, d, 0, 0), (top-.11, chest, d, 0, 0),
            (top-.035, chest*1.015, d*.95, 0, 0), (top, chest*.97, d*.88, 0, 0),
            (top+.026, chest*.81, d*.78, 0, 0), (top+.041, .49*w, d*.68, 0, 0),
        ], 16, .26)
        self.loft("Hem", trim, [(low-.017, .798*w, d*.94, 0, 0),
                               (low+.003, .814*w, d, 0, 0)], 16, .26)
        self.loft("Neck", "skin", [(top, .079, .077, 0, 0),
                                   (self.chin+.08, .081, .079, 0, 0)])
        self.loft("Collar", trim, [(top+.022, .114, .094, 0, 0),
                                    (top+.048, .096, .084, 0, 0)], 16)
        mid = low + (top-low)*.46
        depth = d * math.cos(math.pi / 16)**.26 + .0016
        self.number(-depth, mid, min((top-low)*.32, .137), False)
        self.number(depth, mid, min((top-low)*.43, .171), True)
        self.badge(.32*w, -depth-.001, top-.125, .032)
        for side in [-1, 1]:
            # Inset racing stripes and pointed trim on each flank.
            self.block("Shirt.V", trim, (.042*side, -d*.956, top-.02),
                       (.098, .013, .023), .2, side*.79)
            for y in [-1, 1]:
                verts = [(side*w*x, y*d*k, low+(top-low)*t) for x, k, t in [
                    (.69, .956, .09), (.41, 1.021, .34), (.675, .983, .21),
                    (.70, .97, .33), (.52, 1.012, .49), (.73, .97, .41)]]
                tri = [(0, 2, 1), (3, 5, 4)]
                self.mesh("Shirt.Flash", trim, verts, tri if y*side < 0 else
                          [tuple(reversed(f)) for f in tri])
        if self.acc["scarf"]:
            self.scarf()
        for sign, side in [(-1, ".R"), (1, ".L")]:
            self.arm(sign, side)
            self.leg(sign, side)

    def scarf(self) -> None:
        """Checkered red and ink neck wrap with two trailing ends behind the shoulder."""
        base = self.shoulder + .009
        bands = [(base-.024, .15, .126, 0, 0), (base+.02, .157, .129, 0, 0),
                 (base+.065, .134, .113, 0, 0)]
        scarf = self.loft("Scarf", "red", bands, 20)
        scarf.data.materials.append(self.colors["ink"])
        for face in list(scarf.data.polygons)[2:]:
            row, col = divmod(face.index-2, 20)
            face.material_index = (row+col) % 2
        for i in range(5):
            z = base-.019-i*.036
            for k in range(2):
                self.block("Scarf.Tail", ("ink", "red")[(i+k) % 2],
                           (-.102-.007*i+.033*k, .123+.009*i, z), (.036, .022, .037), 0)

    def arm(self, sign: int, suffix: str) -> None:
        """Slightly bent arms, contrasting cuffs, wristbands and mitts."""
        w = self.w
        size = w*.285
        def ring(t: float, scale: float) -> Ring:
            x, y, z = rig.arm_point(self, sign, t)
            return (z, size*scale, size*scale*1.04, x, y)
        # Terminate the hidden part of the arm inside the sleeve so the shoulder
        # cap cannot break through the fabric when the arm is raised.
        cap = [(.20, .93)] if self.kit["shirt"] == "tee" else [(.04, 1.13), (-.065, .69)]
        self.loft("Arm"+suffix, "skin", [ring(t, k) for t, k in [
            (1.01, .62), (.78, .91), (.62, .85), (.56, .84), (.51, .86), (.46, .85), (.42, .89),
            (.31, 1.02), *cap]])
        if self.kit["shirt"] == "tee":
            self.loft("Sleeve"+suffix, self.kit["shirtColor"],
                      [ring(.36, 1.24), ring(.13, 1.34), ring(.03, 1.29), ring(-.022, 1.16), ring(-.065, .85), ring(-.084, .53)])
            for t, width in [(.36, .047), (.28, .018)]:
                self.loft("Sleeve.Trim"+suffix, self.kit["trim"],
                          [ring(t, 1.29), ring(t-width, 1.32)])
        else:
            depth = self.h * .069
            top = self.shoulder-.029
            self.loft("Tank.Seam"+suffix, self.kit["trim"], [
                (top-.129, .011, depth*.89, sign*w*.732, 0),
                (top-.078, .012, depth*.97, sign*w*.706, 0),
                (top+.023, .013, depth*.843, sign*w*.68, 0),
                (top+.063, .012, depth*.65, sign*w*.482, 0)], 12, .4)
        if self.acc["wristband"] or self.acc["gloves"]:
            self.loft("Wristband"+suffix, self.data["team"]["color"],
                      [ring(.993, .82), ring(.887, .91)])
        glove = self.acc["gloves"]
        palm = "cream" if glove else "skin"
        z, _, _, x, y = ring(1.095, 1)
        s = size*(1.34 if glove else 1.0)
        self.block("Glove"+suffix if glove else "Hand"+suffix, palm,
                   (x, y, z), (1.53*s, 1.98*s, 2.10*s), .53, sign*.18)
        self.block("Thumb"+suffix, palm, (x-sign*s*.52, y-s*.80, z+s*.19),
                   (.84*s, .89*s, 1.19*s), .55)
        if glove:
            self.block("Glove.Stripe"+suffix, self.kit["trim"], (x, y-s, z),
                       (s*1.32, .009, .37*s), .12, sign*.18)

    def leg(self, sign: int, suffix: str) -> None:
        """Tapered leg, loose shorts or cropped pants, socks and footwear."""
        width = self.w*.39
        def ring(t: float, scale: float) -> Ring:
            x, y, z = rig.leg_point(self, sign, t)
            return z, width*scale, width*1.13*scale, x, y
        self.loft("Leg"+suffix, "skin", [ring(t, k) for t, k in [
            (.08, .57), (.20, .57), (.36, .80), (.43, .76), (.47,.77), (.50, .79), (.53,.78),
            (.57, .83), (.68, 1.02), (.90, 1.10)]])
        hem = .61 if self.kit["pants"] == "shorts" else .39
        bend = [ring(.5, 1.20), ring(.61, 1.20)] if hem < .5 else []
        self.loft("Pants"+suffix, self.kit["pantsColor"], [
            ring(hem, 1.17), ring(hem+.08, 1.20), *bend, ring(.85, 1.22),
            ring(.92, 1.215), ring(.98,1.16), ring(1.027, 1.05)], 12, .47)
        self.loft("Pants.Trim"+suffix, self.kit["trim"],
                  [ring(hem, 1.19), ring(hem+.031, 1.215)], 12, .47)
        if not self.acc["sandals"]:
            self.loft("Sock"+suffix, "cream", [ring(.09, .65), ring(.27, .76),
                                                ring(.36, .85), ring(.46, .822)])
            for t in [.398, .434]:
                self.loft("Sock.Stripe"+suffix, self.kit["shirtColor"],
                          [ring(t, .856), ring(t+.019, .851)])
        x = ring(.1, 1)[3]
        self.foot(x, suffix)

    def foot(self, x: float, suffix: str) -> None:
        """Street sandals with inset dots or low-cut boots with laces and contrasting soles."""
        sandals = self.acc["sandals"]
        color = "jade" if sandals else "ink"
        self.loft("Sole"+suffix, "ink" if sandals else self.kit["trim"], [
            (0, .071, .142, x, -.062), (.009, .076, .15, x, -.062),
            (.034, .078, .15, x, -.062)], 16, .64)
        self.loft("Footwear"+suffix, color, [
            (.028, .077, .149, x, -.062), (.068, .075, .143, x, -.062),
            (.086, .072, .129, x, -.060), (.093, .069, .108, x, -.04),
            (.125, .061, .069, x, .003)], 16, .68)
        if sandals:
            for dx in [-.042, -.014, .014, .042]:
                for j in range(3):
                    y = -.163+.022*j
                    self.loft("Sandal.Hole"+suffix, "ink", [
                        (.082, .008, .009, x+dx, y), (.092+j*.003, .008, .009, x+dx, y)], 8)
        else:
            for i in range(3):
                self.block("Lace"+suffix, "cream", (x, -.119+.021*i, .102+.008*i),
                           (.081, .012, .009), .16)
            for side in [-1, 1]:
                self.block("Boot.Trim"+suffix, self.kit["shirtColor"],
                           (x+.074*side, -.059, .053), (.008, .099, .023))

    def face(self) -> None:
        """Tapered jaw and layered ink, sclera, iris and catchlight decals."""
        h, z = self.head, self.chin
        def ring(t: float, x: float, y: float) -> Ring:
            return z+t*h, x*h, y*h, 0, -.012*h
        self.loft("Head", "skin", [ring(*row) for row in [
            (0, .095, .21), (.068, .23, .326), (.199, .37, .391), (.315, .421, .407),
            (.50, .428, .407), (.68, .43, .40), (.79, .34, .354), (.845, .27, .26)]], 24, .54)
        def p(x: float, y: float, t: float) -> Point:
            return x*h, y*h, z+t*h
        for s, side in [(-1, ".R"), (1, ".L")]:
            self.block("Ear"+side, "skin", p(s*.452, 0, .365), (.122*h, .158*h, .221*h), .68)
            def decal(name, color, layer, coords):
                verts = [p(s*x, -.424 + .22*x*x - layer*.005, y) for x, y in coords]
                face = tuple(range(len(verts)))
                self.mesh(name+side, color, verts, [face if s > 0 else face[::-1]])
            decal("Eye", "ink", 1, [(.069,.426), (.123,.31), (.254,.312),
                                    (.316,.377), (.349,.502), (.252,.495)])
            decal("Eye.White", "cream", 2, [(.081,.413), (.134,.318), (.253,.323),
                                            (.289,.384), (.301,.465), (.232,.458)])
            decal("Eye.Iris", "ink", 3, [(.116,.435), (.134,.344), (.171,.31),
                                         (.207,.323), (.234,.364), (.233,.464)])
            decal("Eye.Light", "gold" if self.role != "defender" else "jade", 4,
                  [(.138,.37), (.163,.331), (.194,.332), (.218,.379), (.179,.357)])
            decal("Highlight", "cream", 5, [(.138,.418), (.152,.396), (.179,.405), (.176,.431)])
            decal("Brow", "ink", 1, [(.041,.492), (.076,.469), (.285,.551), (.338,.553),
                                      (.271,.579), (.116,.508)])
            self.block("Smile"+side, "ink", p(.043*s, -.403, .188+.009*s),
                       (.089*h, .017*h, .014*h), .16, s*.19+.16)
        self.loft("Nose", "skin", [(z+h*.262, h*.034, h*.032, 0, -h*.415),
                                    (z+h*.284, h*.029, h*.036, 0, -h*.432),
                                    (z+h*.363, h*.013, h*.013, 0, -h*.406)], 6)
        self.hair()
        if self.acc["conicalHat"]:
            self.hat()

    def hair(self) -> None:
        """Faceted hair cap, sideburns, asymmetric fringe and swept locks."""
        h, z = self.head, self.chin
        def row(t: float, r: float, x: float = 0, y: float = 0) -> Ring:
            return z+h*t, r*h, r*h*.925, x*h, y*h
        short = self.role == "defender"
        cap = self.acc["conicalHat"]
        self.loft("Hair", "ink", [row(.62, .47), row(.765, .505), row(.865, .417, .035),
                                  row(.947, .274, .068), row(1, .086, .126)], 16, .78)
        self.loft("Nape", "ink", [row(.195,.16,0,.205), row(.39,.302,0,.195),
                                  row(.65,.394,0,.123), row(.79,.366,0,.107)], 12)
        for side in [-1, 1]:
            self.loft("Sideburn", "ink", [row(.284,.008,side*.438,-.152),
                      row(.54,.104,side*.408,-.19),row(.747,.116,side*.387,-.12)], 7)
            # Clumps sweep back in profile and break up the silhouette at the temples.
            for i in range(4):
                t = .32 + i*.128
                sweep = .08 if short or cap else .19
                x = side*(.243 + .04*(i%2))
                self.loft("Quiff", "ink", [
                    row(t,.055,x,.21), row(t+.092,.169,x,.269),
                    row(t+.154,.116,x+side*.092,.392),
                    row(t+.197,.005,x+side*sweep,.505+sweep)], 7)
            if not cap:
                for j in range(3):
                    self.loft("Quiff", "ink", [
                        row(.49+j*.09,.138,side*.342,.103-j*.094),
                        row(.595+j*.09,.115,side*.414,.167-j*.087),
                        row(.683+j*.115,.004,side*(.571+.053*(j%2)),.293-j*.08)], 6)
        for i, x in enumerate([-.405,-.29,-.164,-.008,.125,.255,.386]):
            bottom = [.429,.578,.498,.392,.546,.508,.423][i] + (.115 if short else 0)
            depth = -.438 + x*x*.61
            self.loft("Fringe", "ink", [
                row(bottom,.006,x-.059,depth-.057), row(bottom+.132,.081,x,depth-.024),
                row(.793,.136,x+.061,depth+.023), row(.88,.103,x+.098,depth+.131)], 7)
        if not cap:
            for i in range(4):
                x = -.31+i*.171
                self.loft("Quiff", "ink", [row(.728,.164,x,-.161),
                    row(.849,.149,x+.043,-.244), row(.923,.078,x+.135,-.215),
                    row(1-.039*(i%2),.004,x+.264,-.153)], 7)
            if short:
                self.loft("Hair.Band", "red", [row(.621,.515,0,-.025),
                          row(.703,.527,0,-.026)], 20, .716)

    def hat(self) -> None:
        """Conical straw hat with a shallow rolled rim and contrasting rings."""
        h = self.head
        base = self.chin+h*.708
        def ring(t: float, r: float) -> Ring:
            return base+t*h, h*r, h*r, 0, 0
        self.loft("NonLa", "gold", [ring(0, .76), ring(.027, .78),
                                    ring(.479, .056), ring(.49, .022)], 32)
        for t, r in [(.018, .785), (.105, .66), (.21, .49), (.308, .333)]:
            self.loft("NonLa.Weave", "cream", [ring(t, r), ring(t+.013, r-.012)], 32)
        self.loft("NonLa.Cap", "red", [ring(.459, .091), ring(.498, .027)], 16)

    def save(self, out: Path, animations: dict) -> dict:
        """Save editable parts, then merge by material for a six-draw-call preview."""
        self.torso()
        self.face()
        bpy.context.view_layer.update()
        points = [v.co for obj in self.parts if not obj.name.startswith("NonLa") for v in obj.data.vertices]
        if abs(min(p.z for p in points)) > 1e-5 or abs(max(p.z for p in points)-self.h) > 1e-5:
            raise ValueError("Player height or sole contact is incorrect")
        scene = bpy.context.scene
        scene["character"] = json.dumps(self.data, ensure_ascii=False)
        armature, stats = rig.bind(self)
        armature["binding"] = json.dumps(stats)
        # glTF keeps joint origins only. Store real lengths to draw the free endpoints.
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
