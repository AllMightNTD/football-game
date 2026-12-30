"""Generate the neighbourhood pitch, goal frames and reusable street furniture in metres."""
from __future__ import annotations

import argparse
import json
import math
import random
import sys
from pathlib import Path

import bpy
from mathutils import Vector

Point = tuple[float, float, float]
rng = random.Random(36)
cream, teal, brick, ink, sun = "fff1ca", "16727a", "c54b30", "183346", "ffc038"


def linear(c: str) -> tuple[float, ...]:
    """Store linear vertex colours so one material can draw the whole street."""
    return tuple(((int(c[k:k+2], 16)/255+.055)/1.055)**2.4 for k in (0, 2, 4))+(1.,)


class Batch:
    """Build in game coordinates, then rotate to Blender's Z-up space."""
    def __init__(self) -> None:
        self.points: list[Point] = []
        self.faces: list[list[int]] = []
        self.colors: list[tuple[float, ...]] = []

    def part(self, points: list[Point], faces: list[list[int]], color: str) -> None:
        base = len(self.points)
        self.points.extend((x, -z, y) for x, y, z in points)
        self.faces.extend([base+i for i in f] for f in faces)
        self.colors.extend([linear(color)] * len(points))

    def box(self, color: str, x: float, y: float, z: float, w: float, h: float, d: float,
            slope: float = 0) -> None:
        verts = [(x+sx*w/2, y+sy*h/2-sz*slope/2, z+sz*d/2)
                 for sy in (-1, 1) for sx, sz in [(-1,-1), (1,-1), (1,1), (-1,1)]]
        faces = [[0,1,2,3], [4,7,6,5]] + [[j,j+4,(j+1)%4+4,(j+1)%4] for j in range(4)]
        self.part(verts, faces, color)

    def rod(self, color: str, start: Point, end: Point, r: float, n: int = 8) -> None:
        v = (Vector(end)-Vector(start)).normalized()
        a = v.orthogonal().normalized()
        b = v.cross(a)
        circle = [r*(math.cos(math.tau*j/n)*a+math.sin(math.tau*j/n)*b) for j in range(n)]
        # Sample the rear net at intersections so a local hit can deform both thread directions.
        steps = (26 if abs(start[2]-end[2]) > 1 else 10) if color == "d8e4df" else 1
        verts = [tuple(Vector(start).lerp(Vector(end),i/steps)+p)
                 for i in range(steps+1) for p in circle]
        faces = [list(reversed(range(n))), list(range(n*steps, n*(steps+1)))]
        for base in range(0,n*steps,n):
            faces.extend([base+j,base+(j+1)%n,base+n+(j+1)%n,base+n+j] for j in range(n))
        self.part(verts, faces, color)

    def crown(self, color: str, x: float, y: float, z: float, r: float) -> None:
        verts = [(x,y-r*.88,z)]
        for i in range(3):
            for j in range(8):
                a = (j+i*.5)*math.pi/4
                size = r*(.75 if i != 1 else 1)*rng.uniform(.89,1.1)
                verts.append((x+size*math.sin(a),y+r*(i-1)*.57,z+size*math.cos(a)))
        verts.append((x,y+r*.88,z))
        faces = []
        for j in range(8):
            a, b = 1+j, 1+(j+1)%8
            faces.extend([[0,b,a], [25,a+16,b+16]])
            for k in [0, 8]:
                faces.extend([[a+k,b+k,a+k+8], [b+k,b+k+8,a+k+8]])
        self.part(verts, faces, color)

    def save(self, name: str, material: bpy.types.Material) -> None:
        data = bpy.data.meshes.new(name)
        data.from_pydata(self.points, [], self.faces)
        data.update()
        data.materials.append(material)
        layer = data.color_attributes.new(name="Color", type='FLOAT_COLOR', domain='POINT')
        for item, value in zip(layer.data, self.colors):
            item.color = value
        obj = bpy.data.objects.new(name, data)
        bpy.context.collection.objects.link(obj)


def house(b: Batch, x: float, i: int) -> None:
    """Ochre tube houses with shutters, awnings, tiled eaves and balcony planters."""
    paint = ["e6aa52","f8ce76","79b8b2","eb9667","e7b151","98bfc6"][i%6]
    shade = [teal,brick,"327c65","b14232"][i%4]
    h = 6.1 + (i%3)*.67
    b.box(paint,x,h/2,-18,5.94,h,6)
    b.box("95775a",x,.17,-14.95,6,.34,.16)
    b.box("213e46",x,1.38,-14.9,4.6,2.76,.25)
    for k in [-2.17,-.78,.78,2.17]:
        b.box("925736",x+k,1.34,-14.72,.1,2.68,.12)
    for k in [-1.4,1.4]:
        b.box(cream,x+k,4.55,-14.94,1.66,2.22,.27)
        b.box(ink,x+k,4.55,-14.78,1.46,1.99,.15)
        for l in [-.35,.35]:
            b.box(teal,x+k+l,4.55,-14.65,.62,1.88,.12)
            for j in range(6):
                b.box("19585a",x+k+l,3.84+.27*j,-14.55,.5,.052,.09)
        b.box(cream,x+k,5.71,-14.79,1.99,.15,.6)
    b.box(cream,x,3.53,-14.58,6,.22,1.16)
    b.box(ink,x,4.19,-14.08,5.78,.062,.06)
    for j in range(18):
        b.box(ink,x-2.84+j*.333,3.91,-14.08,.042,.55,.042)
    for dx in [-2.29,1.68]:
        b.box(brick,x+dx,3.8,-14.36,.54,.35,.34)
        b.crown("629241",x+dx,4.08,-14.36,.35)
    for j in range(13):
        c = shade if j%2 == 0 else cream
        b.box(c,x+(j-6)*.43,2.72,-14.08,.431,.09,1.83,.75)
        b.box(c,x+(j-6)*.43,2.23,-13.2,.431,.26,.08)
    b.box("703832",x,h+.035,-18,6,.14,6.5)
    b.box("bb5031",x,h+.35,-16.47,6,.19,3.55,.75)
    for j in range(20):
        b.box("d4693b",x+(j-9.5)*.3,h+.47,-16.47,.085,.08,3.6,.75)


def arena(field: dict) -> dict[str, Batch]:
    """Generate a single static block plus centred templates for Three.js instancing."""
    a, w = field["length"]/2, field["width"]/2
    g, h, d = field["goalWidth"]/2, field["goalHeight"], field["depth"]
    street, frame, turf = Batch(), Batch(), Batch()
    box = street.box
    box("465967",0,-.19,0,140,.22,95)
    box("aa9b85",0,-.08,-13.55,86,.15,4.8)
    box("b6a68f",0,-.08,11.9,86,.15,3.15)
    box("23675b",0,-.044,0,2*a+4.6,.084,2*w+1.6)
    turf.box("42975e",0,-.02,0,2*a,.04,2*w)
    for i in range(-22,23):
        box("d6c8aa",2*i,.012,w+3.45,1.94,.14,.23)
        box("d6c8aa",2*i,.01,-w-1.28,1.94,.11,.2)
        box("d6c8aa",3*i,.006,w+6.51,1.68,.025,.11)
        for z in [-11.07,11.07]:
            box("304852",2*i,.012,z,1.98,.042,.55)
            for j in range(7):
                box("566873",2*i+j*.27-.81,.039,z,.068,.026,.48)
    for i in range(-7,8):
        house(street,i*6,i)
    for side in [-1,1]:
        for j in range(20):
            x = 2*j-a+1
            color = ["135361","146276","21767a","c04635","c04635"][j%5]
            z = side*(w+.70)
            box(color,x,.22,z,1.996,.44,.24)
            box(cream,x,.455,z,2,.045,.22)
            box("ffc14a",x,.087,z,2,.058,.26)
            if side < 0:
                box("194253",x-1,1.27,z-.07,.075,2.55,.075)
        for y in [.69,1.18,1.65,2.12,2.56]:
            box("315665",0,y,-w-.77,2*a,.03,.036)
        goal_x = side*a
        back = goal_x+side*d
        for sign in [-1,1]:
            post = sign*g
            frame.rod("fffdf4",(goal_x,0,post),(goal_x,h,post),field["post"],12)
            frame.rod(cream,(goal_x,.05,post),(back,.05,post),.056)
            frame.rod(cream,(goal_x,h,post),(back,.05,post),.048)
            for j in range(1,7):
                q = j/7
                frame.rod("d2e3de",(goal_x+side*d*q,.05,post),(goal_x+side*d*q,h*(1-q),post),.013,4)
            for j in range(1,10):
                y = j*h/10
                frame.rod("d2e3de",(goal_x,y,post),(back-side*d*j/10,y,post),.013,4)
            z = sign*(g+w)/2
            box(teal,goal_x+side*.70,.235,z,.25,.47,w-g)
            box(cream,goal_x+side*.70,.48,z,.245,.055,w-g)
            # The barrier curves outside the rectangular playing area.
            for height, radius, color in [(.12,.12,teal),(.31,.12,teal),(.47,.05,cream)]:
                arc = [(side*(a+.70*math.cos(t*math.pi/16)),height,
                        sign*(w+.70*math.sin(t*math.pi/16))) for t in range(9)]
                for start, end in zip(arc,arc[1:]):
                    street.rod(color,start,end,radius)
            for k in range(4):
                box("244051",goal_x+side*2.22,1.46,sign*(g+2*k),.1,3,.1)
            for y in [.4,1.3,2.16,2.94]:
                box("32576a",goal_x+side*2.22,y,z,.04,.04,w-g)
            street.rod(cream,(goal_x+side*.45,0,sign*(w+.45)),(goal_x+side*.45,1.15,sign*(w+.45)),.028)
            box(sun,goal_x+side*.63,1.02,sign*(w+.45),.39,.28,.05)
        frame.rod("ffffff",(goal_x,h,-g),(goal_x,h,g),field["post"],12)
        frame.rod(cream,(back,.05,-g),(back,.05,g),.056)
        for j in range(1,26):
            z = -g+2*g*j/26
            frame.rod("d8e4df",(back,.05,z),(goal_x,h,z),.014,4)
        for j in range(1,10):
            x = back-side*d*j/10
            frame.rod("d8e4df",(x,h*j/10,-g),(x,h*j/10,g),.014,4)
    # A string of pennants above the far touchline.
    for i in range(4):
        for k in range(20):
            x = -20+i*10+.5*k
            y = 3.33-.6*math.sin(k*math.pi/20)
            y2 = 3.33-.6*math.sin((k+1)*math.pi/20)
            street.rod(ink,(x,y,-11.7),(x+.5,y2,-11.7),.022,4)
            if k%2:
                c = [sun,"e44332",cream,"219a93"][(k//2+i)%4]
                street.part([(x,y,-11.7),(x+.25,y-.51,-11.69),(x+.47,y2,-11.7)],[[0,1,2]],c)
    return {"Court":turf, "Street":street, "Goals":frame}


def templates() -> dict[str, Batch]:
    """A street café stool, lamppost, small motorcycle, flag and roadside tree."""
    chair, lamp, bike, flag, tree = (Batch() for _ in range(5))
    for x in [-.19,.19]:
        for z in [-.19,.19]:
            chair.rod("b62723",(x,0,z),(x*.83,.36,z*.83),.041,5)
    chair.box("e73627",0,.37,0,.46,.093,.46)
    chair.box("e53a2e",0,.56,-.214,.46,.35,.066)
    chair.box("861d1a",0,.61,-.17,.22,.075,.02)
    lamp.rod("172f3c",(0,0,0),(0,4.46,0),.064)
    lamp.rod(ink,(0,0,0),(0,.43,0),.18)
    lamp.rod(ink,(0,4.23,0),(0,4.82,.83),.056)
    lamp.box(ink,0,4.8,.95,.42,.18,.85)
    lamp.box("ffdd8b",0,4.68,.95,.37,.09,.78)
    for x in [-.58,.58]:
        bike.rod(ink,(x,.28,-.085),(x,.28,.085),.275,12)
        bike.rod("98b3bd",(x,.28,-.098),(x,.28,.098),.164,10)
    bike.box(brick,-.32,.53,0,.86,.33,.38)
    bike.box(ink,-.34,.75,0,.85,.15,.42)
    bike.box("573938",.19,.29,0,.68,.12,.32)
    bike.rod("ea623b",(.58,.3,0),(.38,1,0),.137)
    bike.rod(ink,(.4,.97,-.42),(.4,.97,.42),.048)
    bike.rod(cream,(.47,.91,0),(.61,.91,0),.114)
    flag.rod("8a563b",(0,0,0),(0,3.85,0),.035)
    flag.box("e02b23",.63,3.35,0,1.29,.87,.053)
    for side in [-1,1]:
        star = [(.63+(.31 if i%2==0 else .125)*math.sin(i*math.pi/5),
                 3.35+(.31 if i%2==0 else .125)*math.cos(i*math.pi/5),side*.031) for i in range(10)]
        flag.part(star,[list(range(10)) if side < 0 else list(reversed(range(10)))],sun)
    tree.rod("795238",(0,0,0),(0,3,0),.22)
    tree.rod("704534",(0,1.7,0),(-1.2,2.84,0),.12)
    tree.rod("704534",(0,1.45,0),(.92,2.78,0),.12)
    for x,y,z,r,c in [(0,3.2,0,1.64,"297254"),(-1.09,3.49,.35,1.22,"489051"),
                     (1.04,3.72,.21,1.4,"76a747"),(.27,4.72,0,1.5,"84b349"),
                     (-.48,3.95,1.18,.94,"639d43")]:
        tree.crown(c,x,y,z,r)
    return {"Stool":chair,"Lamp":lamp,"Scooter":bike,"Flag":flag,"Tree":tree}


def main() -> None:
    """Store editable meshes in one source and export a compact Draco scenery kit."""
    parser = argparse.ArgumentParser()
    parser.add_argument("--out", required=True, type=Path)
    parser.add_argument("--field", required=True, type=Path)
    args = parser.parse_args(sys.argv[sys.argv.index("--")+1:])
    out = args.out.resolve()
    out.mkdir(exist_ok=True, parents=True)
    config = json.loads(args.field.read_text(encoding="utf8"))
    bpy.ops.wm.read_factory_settings(use_empty=True)
    bpy.context.scene.unit_settings.system = 'METRIC'
    bpy.context.preferences.filepaths.save_version = 0
    bpy.context.preferences.filepaths.file_preview_type = 'NONE'
    material = bpy.data.materials.new("Paint")
    if not material.node_tree:
        material.use_nodes = True
    nodes = material.node_tree.nodes
    paint = nodes.new("ShaderNodeVertexColor")
    paint.layer_name = "Color"
    material.node_tree.links.new(paint.outputs[0], nodes["Principled BSDF"].inputs["Base Color"])
    block = arena(config)
    kit = templates()
    for name, batch in {**block, **kit}.items():
        batch.save(name, material)
    for j, name in enumerate(kit):
        bpy.data.objects[name].location = (-8+j*4, -12, 0)
    for area in bpy.context.screen.areas:
        if area.type == 'VIEW_3D':
            space = area.spaces.active
            space.shading.color_type = 'VERTEX'
            space.overlay.show_floor = False
            space.region_3d.view_distance = 36
            space.region_3d.view_rotation = Vector((0, .8, -1)).to_track_quat('-Z', 'Y')
            space.region_3d.view_perspective = 'ORTHO'
    bpy.ops.wm.save_as_mainfile(filepath=str(out/"hanoi.blend"), compress=True, copy=True)
    for name in kit:
        bpy.data.objects[name].location = (0,0,0)
    bpy.ops.export_scene.gltf(filepath=str(out/"hanoi.glb"),export_format="GLB",export_apply=True,
        export_animations=False,export_yup=True,export_draco_mesh_compression_enable=True,
        export_draco_mesh_compression_level=6,export_draco_position_quantization=16)
    print("PHUI_PITCH="+json.dumps(list(block)+list(kit)),flush=True)


if __name__ == "__main__":
    main()
