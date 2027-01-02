"""Tailored 3D cloth-draped Volta Live garments & sculpted multi-part futsal shoes built on MPFB2 Body_Base."""

from __future__ import annotations

import json
import math
from typing import Any

import bmesh
import bpy
from mathutils import Vector


def _lm(body: bpy.types.Object) -> dict[str, Vector]:
    raw = json.loads(body["landmarks"])
    return {k: Vector(v) for k, v in raw.items()}


def _proj_t(pt: Vector, a: Vector, b: Vector) -> tuple[float, float]:
    """Return normalized projection t along segment a->b and perpendicular radial distance."""
    ab = b - a
    l2 = ab.length_squared + 1e-12
    t = (pt - a).dot(ab) / l2
    closest = a + ab * max(0.0, min(1.0, t))
    return t, (pt - closest).length


def _duplicate_selected_faces(src: bpy.types.Object, name: str, face_pred) -> bpy.types.Object:
    """Extract a clean topological submesh from src where face_pred(face_center, verts) is True."""
    mesh = src.data.copy()
    mesh.name = name
    obj = bpy.data.objects.new(name, mesh)
    bpy.context.collection.objects.link(obj)
    bm = bmesh.new()
    bm.from_mesh(mesh)
    bm.faces.ensure_lookup_table()
    to_del = [f for f in bm.faces if not face_pred(f.calc_center_median(), [v.co for v in f.verts])]
    if to_del:
        bmesh.ops.delete(bm, geom=to_del, context='FACES')
    # Delete loose orphan verts/edges
    loose_v = [v for v in bm.verts if not v.link_faces]
    if loose_v:
        bmesh.ops.delete(bm, geom=loose_v, context='VERTS')
    bm.normal_update()
    bm.to_mesh(mesh)
    bm.free()
    mesh.update()
    for p in mesh.polygons:
        p.use_smooth = True
    return obj


def _smooth_and_inflate(obj: bpy.types.Object, offset_fn, smooth_iters: int = 4, smooth_fac: float = 0.5) -> None:
    """Inflate extracted garment off the body along normals and relax topology for natural cloth drape."""
    bm = bmesh.new()
    bm.from_mesh(obj.data)
    bm.verts.ensure_lookup_table()
    bm.normal_update()
    # Apply gentle Laplacian smooth on interior verts first to relax skin crevices into cloth drape
    if smooth_iters > 0:
        interior = [v for v in bm.verts if not v.is_boundary]
        if interior:
            for _ in range(smooth_iters):
                bmesh.ops.smooth_vert(bm, verts=interior, factor=smooth_fac, use_axis_x=True, use_axis_y=True, use_axis_z=True)
    bm.normal_update()
    for v in bm.verts:
        off, extra = offset_fn(v.co, v.normal)
        v.co += v.normal * off + extra
    bm.normal_update()
    bm.to_mesh(obj.data)
    bm.free()
    obj.data.update()


def _apply_solidify(obj: bpy.types.Object, thickness: float, offset: float = 1.0) -> None:
    """Add real 3D cloth thickness strictly along open garment rims (hems, cuffs, V-neck) without duplicating hidden interior faces."""
    bm = bmesh.new()
    bm.from_mesh(obj.data)
    bm.edges.ensure_lookup_table()
    bm.verts.ensure_lookup_table()
    bm.normal_update()
    boundary_edges = [e for e in bm.edges if e.is_boundary]
    if boundary_edges:
        res = bmesh.ops.extrude_edge_only(bm, edges=boundary_edges)
        new_verts = [g for g in res["geom"] if isinstance(g, bmesh.types.BMVert)]
        for v in new_verts:
            # Push extruded rim cleanly inward toward the body so every hem/cuff/collar has crisp 3D depth!
            n = v.normal.normalized() if v.normal.length > 1e-6 else Vector((0, 0, -1))
            v.co -= n * thickness
        bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
    bm.to_mesh(obj.data)
    bm.free()
    obj.data.update()
    for p in obj.data.polygons:
        p.use_smooth = True


def _planar_jersey_uv(obj: bpy.types.Object, lm: dict[str, Vector]) -> None:
    """
    Map Jersey UVs cleanly to match volta_jersey_flat.jpg & sleeve regions:
      - Front torso (y <= 0.01): u in [0.02..0.48], v in [0.04..0.94]
      - Back torso  (y >  0.01): u in [0.52..0.98], v in [0.04..0.94]
      - Left/Right sleeves seamlessly projected along shoulder->bicep!
    """
    mesh = obj.data
    if not mesh.uv_layers:
        mesh.uv_layers.new(name="UVMap")
    uv_layer = mesh.uv_layers.active
    z_min = min(v.co.z for v in mesh.vertices)
    z_max = max(v.co.z for v in mesh.vertices)
    z_span = max(0.05, z_max - z_min)
    x_span = max(0.20, lm["joint-l-shoulder"].x * 2.45)

    for poly in mesh.polygons:
        center = poly.center
        is_back = poly.normal.y > 0.15 or (abs(poly.normal.y) <= 0.15 and center.y > 0.005)
        for li in poly.loop_indices:
            co = mesh.vertices[mesh.loops[li].vertex_index].co
            # Normalized horizontal coordinate across torso/sleeves
            nx = max(-1.0, min(1.0, co.x / (x_span * 0.65)))
            nz = max(0.0, min(1.0, (co.z - z_min) / z_span))
            if not is_back:
                # Front half of volta_jersey_flat.jpg (left side of image, u in [0.05..0.45])
                u = 0.25 + nx * 0.195
            else:
                # Back half of volta_jersey_flat.jpg (right side of image, mirrored so "10" reads left-to-right!)
                u = 0.75 - nx * 0.195
            v = 0.04 + nz * 0.89
            uv_layer.data[li].uv = (u, v)


def _cylindrical_uv(obj: bpy.types.Object, axis_fn, u_range=(0.0, 1.0), v_range=(0.0, 1.0)) -> None:
    mesh = obj.data
    if not mesh.uv_layers:
        mesh.uv_layers.new(name="UVMap")
    uv_layer = mesh.uv_layers.active
    u0, u1 = u_range
    v0, v1 = v_range
    for poly in mesh.polygons:
        for li in poly.loop_indices:
            co = mesh.vertices[mesh.loops[li].vertex_index].co
            lu, lv = axis_fn(co)
            uv_layer.data[li].uv = (u0 + max(0.0, min(1.0, lu)) * (u1 - u0),
                                    v0 + max(0.0, min(1.0, lv)) * (v1 - v0))


def _build_jersey(body: bpy.types.Object, lm: dict[str, Vector]) -> bpy.types.Object:
    """Tailor a fitted athletic V-neck Volta jersey directly from Body_Base with cloth drape wrinkles."""
    neck_z = lm["joint-neck"].z
    pelvis_z = lm["joint-pelvis"].z
    l_sh, l_el = lm["joint-l-shoulder"], lm["joint-l-elbow"]
    r_sh, r_el = lm["joint-r-shoulder"], lm["joint-r-elbow"]
    hem_z = pelvis_z - 0.042

    def in_jersey(c: Vector, _verts: list[Vector]) -> bool:
        if c.z < hem_z:
            return False
        # Clean V-neck neckline cutout in front (-Y), high athletic crew line in back (+Y)
        if c.z > neck_z - 0.014:
            return False
        if c.y < -0.025:
            # Crisp V-neck dipping down to z = neck_z - 0.132 at x = 0, rising steeply to neck sides
            v_floor = (neck_z - 0.132) + min(0.118, abs(c.x) * 1.24)
            if c.z > v_floor:
                return False
        else:
            if c.z > neck_z - 0.036 and abs(c.x) < 0.082:
                return False
        # Keep torso and short sleeves down to mid-bicep (t_arm <= 0.56 along shoulder->elbow)
        if c.x > l_sh.x * 0.85:
            t_arm, _ = _proj_t(c, l_sh, l_el)
            if t_arm > 0.56:
                return False
        if c.x < r_sh.x * 0.85:
            t_arm, _ = _proj_t(c, r_sh, r_el)
            if t_arm > 0.56:
                return False
        return True

    jersey = _duplicate_selected_faces(body, "Jersey", in_jersey)

    def jersey_offset(co: Vector, nrm: Vector) -> tuple[float, Vector]:
        # Looser athletic drape around waist/ribs & sleeve cuffs, snugger on upper shoulders
        h_frac = max(0.0, min(1.0, (co.z - hem_z) / max(0.1, neck_z - hem_z)))
        base_off = 0.008 + 0.011 * (1.0 - h_frac) ** 1.3
        # Flare sleeve hems slightly like real athletic jersey cuffs
        if abs(co.x) > l_sh.x * 0.92:
            sh = l_sh if co.x > 0 else r_sh
            el = l_el if co.x > 0 else r_el
            t_a, _ = _proj_t(co, sh, el)
            base_off += 0.010 * max(0.0, t_a)
        # Subtle realistic cloth tension folds (horizontal waist drape + diagonal armpit pull)
        wrinkle = (
            0.0028 * math.sin(co.z * 42.0 + co.x * 11.0) * (1.0 - h_frac)
            + 0.0020 * math.sin((co.x * 26.0 - co.z * 28.0) * (1.0 if co.x >= 0 else -1.0)) * math.exp(-((h_frac - 0.65) / 0.22) ** 2)
        )
        # Bridge chest valley (sternum) smoothly so fabric spans naturally across pectorals instead of clinging to sternum
        extra = Vector((0.0, 0.0, 0.0))
        if co.y < -0.04 and abs(co.x) < 0.09 and 0.45 < h_frac < 0.85:
            extra.y -= 0.008 * (1.0 - abs(co.x) / 0.09)
        return base_off + wrinkle, extra

    _smooth_and_inflate(jersey, jersey_offset, smooth_iters=6, smooth_fac=0.55)

    # Smooth every open garment boundary (V-neck neckline, sleeve cuffs, bottom hem) so ZERO jagged stair-steps exist!
    bm = bmesh.new()
    bm.from_mesh(jersey.data)
    bm.verts.ensure_lookup_table()
    # Snap front V-neck boundary vertices onto an exact smooth mathematical V curve
    neck_verts = [v for v in bm.verts if v.is_boundary and v.co.z > neck_z - 0.175 and abs(v.co.x) < l_sh.x * 0.72]
    for v in neck_verts:
        if v.co.y < -0.015:
            target_z = (neck_z - 0.132) + min(0.112, abs(v.co.x) * 1.18)
            v.co.z = v.co.z * 0.25 + target_z * 0.75
    # Smooth all boundary loops (V-neck, cuffs, hem) cleanly
    bverts = [v for v in bm.verts if v.is_boundary]
    for _ in range(5):
        bmesh.ops.smooth_vert(bm, verts=bverts, factor=0.55, use_axis_x=True, use_axis_y=True, use_axis_z=True)
    # Level bottom hem cleanly
    hem_verts = [v for v in bm.verts if v.is_boundary and v.co.z < hem_z + 0.035]
    for v in hem_verts:
        v.co.z = hem_z
    bm.normal_update()
    bm.to_mesh(jersey.data)
    bm.free()
    jersey.data.update()

    _apply_solidify(jersey, 0.0034, offset=1.0)
    _planar_jersey_uv(jersey, lm)

    # Add a crisp smooth 3D ribbed V-neck collar band seated cleanly around the exact V-neck opening!
    collar_pts: list[Vector] = []
    n_col = 36
    for i in range(n_col):
        ang = -math.pi * 0.5 + i * math.tau / n_col  # -pi/2 = exact front center V-point (-Y)
        ca, sa = math.cos(ang), math.sin(ang)
        rx = 0.098
        ry = 0.092
        px = rx * ca
        py = -0.012 + ry * sa
        if sa < 0.0:
            # Smooth athletic V-neck dip in front
            pz = (neck_z - 0.130) + min(0.096, abs(px) * 1.15)
        else:
            pz = neck_z - 0.036 - 0.010 * sa
        # Project softly onto Body_Base neck/clavicle + 12mm so collar hugs the jersey opening seamlessly
        ok, loc, nrm, _ = body.closest_point_on_mesh(Vector((px, py, pz)))
        if ok:
            off_c = 0.0085 if sa < 0.0 else 0.0055
            collar_pts.append(loc + nrm.normalized() * off_c)
        else:
            collar_pts.append(Vector((px, py, pz)))

    c_verts: list[tuple[float, float, float]] = []
    c_uvs: list[tuple[float, float]] = []
    c_faces: list[tuple[int, ...]] = []
    segs = 8
    rad_col = 0.0062
    for k in range(n_col):
        pt = collar_pts[k]
        nxt = collar_pts[(k + 1) % n_col]
        prv = collar_pts[(k - 1) % n_col]
        tang = (nxt - prv).normalized()
        up = Vector((0, 0, 1))
        out = tang.cross(up).normalized()
        up2 = out.cross(tang).normalized()
        for s in range(segs):
            a = s * math.tau / segs
            p = pt + out * (rad_col * 0.72 * math.cos(a)) + up2 * (rad_col * 1.25 * math.sin(a))
            c_verts.append((p.x, p.y, p.z))
            c_uvs.append((0.25, 0.96))
    for k in range(n_col):
        r0 = k * segs
        r1 = ((k + 1) % n_col) * segs
        for s in range(segs):
            sn = (s + 1) % segs
            c_faces.append((r0 + s, r0 + sn, r1 + sn, r1 + s))

    cmesh = bpy.data.meshes.new("JerseyCollarTmp")
    cmesh.from_pydata(c_verts, [], c_faces)
    cuv = cmesh.uv_layers.new(name="UVMap")
    for poly in cmesh.polygons:
        poly.use_smooth = True
        for li in poly.loop_indices:
            cuv.data[li].uv = c_uvs[cmesh.loops[li].vertex_index]
    bm_c = bmesh.new()
    bm_c.from_mesh(cmesh)
    bmesh.ops.recalc_face_normals(bm_c, faces=bm_c.faces)
    bm_c.to_mesh(cmesh)
    bm_c.free()
    cobj = bpy.data.objects.new("JerseyCollarTmp", cmesh)
    bpy.context.collection.objects.link(cobj)

    # Join crisp 3D ribbed collar directly into Jersey
    bpy.ops.object.select_all(action='DESELECT')
    jersey.select_set(True)
    cobj.select_set(True)
    bpy.context.view_layer.objects.active = jersey
    bpy.ops.object.join()
    jersey.select_set(False)
    return jersey


def _build_shorts(body: bpy.types.Object, lm: dict[str, Vector]) -> bpy.types.Object:
    """Tailor realistic loose athletic Volta football shorts with relaxed inseam & cloth folds."""
    pelvis_z = lm["joint-pelvis"].z
    knee_z = lm["joint-l-knee"].z
    top_z = pelvis_z + 0.045
    hem_z = knee_z + 0.088

    def in_shorts(c: Vector, _verts: list[Vector]) -> bool:
        return hem_z <= c.z <= top_z and abs(c.x) < 0.34

    shorts = _duplicate_selected_faces(body, "Shorts", in_shorts)

    def shorts_offset(co: Vector, nrm: Vector) -> tuple[float, Vector]:
        t = max(0.0, min(1.0, (co.z - hem_z) / max(0.1, top_z - hem_z)))  # 0 at leg hem, 1 at waist
        # Keep elastic waistband snugly tucked under Jersey hem (5mm) while flaring loose around thighs (22mm)
        base_off = 0.005 + 0.018 * (1.0 - t) ** 0.78
        extra = Vector((0.0, 0.0, 0.0))
        if abs(co.x) < 0.065 and 0.42 < t < 0.78:
            drape = (1.0 - abs(co.x) / 0.065) * math.sin(((t - 0.42) / 0.36) * math.pi)
            extra.z -= 0.018 * drape
            extra.y += (-0.006 if co.y < 0 else 0.008) * drape
        fold = 0.0032 * math.sin(math.atan2(co.y, co.x - math.copysign(0.12, co.x)) * 5.0 + co.z * 9.0) * (1.0 - t * 0.72)
        return base_off + fold, extra

    _smooth_and_inflate(shorts, shorts_offset, smooth_iters=8, smooth_fac=0.60)
    # Level bottom leg hems cleanly
    bm = bmesh.new()
    bm.from_mesh(shorts.data)
    for v in bm.verts:
        if v.is_boundary and v.co.z < hem_z + 0.03:
            v.co.z = hem_z
    bverts = [v for v in bm.verts if v.is_boundary]
    for _ in range(4):
        bmesh.ops.smooth_vert(bm, verts=bverts, factor=0.5, use_axis_x=True, use_axis_y=True, use_axis_z=False)
    bm.normal_update()
    bm.to_mesh(shorts.data)
    bm.free()
    shorts.data.update()
    _apply_solidify(shorts, 0.0034, offset=1.0)

    # Clean leg-aware UV map so outer thigh (+X on Left leg, -X on Right leg) maps cleanly to u = 0.5 for side chevron & crest!
    def shorts_uv(co: Vector) -> tuple[float, float]:
        side = 1.0 if co.x >= 0 else -1.0
        leg_cx = side * 0.125
        ang = math.atan2(co.y, side * (co.x - leg_cx))  # 0 on outer thigh, +/-pi on inner thigh
        lu = 0.5 + (ang / math.pi) * 0.5
        lv = (co.z - hem_z) / max(0.1, top_z - hem_z)
        return lu, lv

    _cylindrical_uv(shorts, shorts_uv, u_range=(0.0, 1.0), v_range=(0.0, 1.0))
    return shorts


def _build_arm_sleeve(body: bpy.types.Object, lm: dict[str, Vector]) -> bpy.types.Object:
    """Right-arm full-length matte-black athletic compression sleeve (exact match to photo!)."""
    sh, el, ha = lm["joint-r-shoulder"], lm["joint-r-elbow"], lm["joint-r-hand"]

    def in_sleeve(c: Vector, _verts: list[Vector]) -> bool:
        if c.x > sh.x * 0.85:
            return False
        t1, d1 = _proj_t(c, sh, el)
        t2, d2 = _proj_t(c, el, ha)
        return (0.42 <= t1 <= 1.15 and d1 < 0.115) or (-0.15 <= t2 <= 0.96 and d2 < 0.105)

    sleeve = _duplicate_selected_faces(body, "ArmSleeve.R", in_sleeve)
    _smooth_and_inflate(sleeve, lambda co, n: (0.0054, Vector((0, 0, 0))), smooth_iters=2, smooth_fac=0.35)
    _apply_solidify(sleeve, 0.0018, offset=1.0)
    _cylindrical_uv(sleeve, lambda co: (0.5 + math.atan2(co.y - el.y, co.z - el.z) / math.tau,
                                        max(0.0, min(1.0, (sh.x - co.x) / max(0.1, sh.x - ha.x)))))
    return sleeve


def _build_wristband(body: bpy.types.Object, lm: dict[str, Vector]) -> bpy.types.Object:
    """Left-wrist matte dark-grey athletic tape/band (exact match to photo!)."""
    el, ha = lm["joint-l-elbow"], lm["joint-l-hand"]

    def in_band(c: Vector, _verts: list[Vector]) -> bool:
        if c.x < el.x:
            return False
        t2, d2 = _proj_t(c, el, ha)
        return 0.78 <= t2 <= 0.97 and d2 < 0.065

    band = _duplicate_selected_faces(body, "Wristband.L", in_band)
    _smooth_and_inflate(band, lambda co, n: (0.0042, Vector((0, 0, 0))), smooth_iters=2, smooth_fac=0.4)
    _apply_solidify(band, 0.0024, offset=1.0)
    _cylindrical_uv(band, lambda co: (0.5 + math.atan2(co.y - ha.y, co.z - ha.z) / math.tau, 0.5))
    return band


def _build_sock(body: bpy.types.Object, lm: dict[str, Vector], side: str) -> bpy.types.Object:
    """Mid-calf ribbed athletic black crew sock hugging the real MPFB2 gastrocnemius calf."""
    sign = 1.0 if side == ".L" else -1.0
    ankle = lm["joint-l-ankle" if sign > 0 else "joint-r-ankle"]
    knee = lm["joint-l-knee" if sign > 0 else "joint-r-knee"]
    bot_z = ankle.z - 0.025
    top_z = ankle.z + (knee.z - ankle.z) * 0.62

    def in_sock(c: Vector, _verts: list[Vector]) -> bool:
        return (c.x * sign > 0.02) and (bot_z <= c.z <= top_z)

    sock = _duplicate_selected_faces(body, "Sock" + side, in_sock)
    _smooth_and_inflate(sock, lambda co, n: (0.0042, Vector((0, 0, 0))), smooth_iters=2, smooth_fac=0.35)
    _apply_solidify(sock, 0.0022, offset=1.0)

    def sock_uv(co: Vector) -> tuple[float, float]:
        ang = math.atan2(co.y - ankle.y, sign * (co.x - ankle.x))
        return 0.5 + ang / math.tau, (co.z - bot_z) / max(0.05, top_z - bot_z)

    _cylindrical_uv(sock, sock_uv)
    return sock


def _build_futsal_shoe_and_laces(body: bpy.types.Object, lm: dict[str, Vector], side: str) -> tuple[bpy.types.Object, bpy.types.Object]:
    """
    Build a multi-part sculpted street futsal turf shoe fitted cleanly over Body_Base's foot:
      - Cupped caramel gum-rubber flat outsole (z=0.000..0.017) with toe bumper wrap
      - Sculpted white EVA heel midsole step (rear 65%)
      - Contoured low-cut knit/leather upper, padded collar, raised tongue & eyelet stays
      - Separate 3D tubular criss-cross cyan shoelaces + tied bow seated cleanly ON the tongue!
    """
    sign = 1.0 if side == ".L" else -1.0
    fpts = [v.co for v in body.data.vertices if v.co.x * sign > 0.03 and v.co.z < 0.13]
    x_min, x_max = min(p.x for p in fpts), max(p.x for p in fpts)
    y_min, y_max = min(p.y for p in fpts), max(p.y for p in fpts)
    cx = (x_min + x_max) * 0.5
    half_w = (x_max - x_min) * 0.5 + 0.008
    toe_y = y_min - 0.014
    heel_y = y_max + 0.010
    length = heel_y - toe_y
    ankle = lm["joint-l-ankle" if sign > 0 else "joint-r-ankle"]

    # Build clean sculpted multi-ring sneaker shell with explicit outsole lip, midsole step, vamp slope & ankle collar
    # Ring rows from bottom (z=0.000) up to collar (z=0.106), 28 perimeter points per ring with shoe-last asymmetry!
    n = 28
    # (z, y_front_frac, y_back_frac, width_scale, v_uv)
    # y_front_frac: 0 = toe_y, 1 = heel_y
    ring_defs = [
        (0.000, 0.020, 0.985, 0.92, 0.00),  # flat gum outsole bottom (touches z=0.000 EXACTLY)
        (0.007, 0.000, 1.000, 1.02, 0.08),  # gum outsole edge
        (0.017, 0.000, 1.000, 1.03, 0.18),  # top of gum cup outsole
        (0.021, 0.012, 0.992, 0.98, 0.22),  # crisp midsole step-in
        (0.031, 0.028, 0.985, 0.98, 0.32),  # top of white EVA heel wedge
        (0.048, 0.095, 0.970, 0.94, 0.50),  # sculpted toebox & midfoot vamp
        (0.068, 0.245, 0.955, 0.87, 0.68),  # instep & eyelet stays
        (0.086, 0.430, 0.945, 0.78, 0.84),  # upper tongue & heel counter
        (0.104, 0.560, 0.920, 0.68, 0.98),  # padded ankle collar rim
    ]

    verts: list[tuple[float, float, float]] = []
    uvs: list[tuple[float, float]] = []
    stride = n + 1
    for z_val, f_front, f_back, w_sc, v_uv in ring_defs:
        yf = toe_y + length * f_front
        yb = toe_y + length * f_back
        yc = (yf + yb) * 0.5
        ry = (yb - yf) * 0.5
        rx = half_w * w_sc
        for c_i in range(stride):
            a = math.pi + (c_i % n) * math.tau / n  # a=-pi/2 front toe, +pi/2 heel
            ca, sa = math.cos(a), math.sin(a)
            # Athletic sneaker last contour: slightly narrower rounded toebox, snug curved arch, rounded heel
            front_t = max(0.0, -sa)
            taper = 1.0 - 0.18 * (front_t ** 1.8) - 0.08 * (1.0 - abs(sa))
            # Slight inward medial arch indentation
            medial_indent = -sign * 0.005 * max(0.0, -sign * ca) * (1.0 - abs(sa))
            px = cx + rx * taper * math.copysign(abs(ca) ** 0.82, ca) + medial_indent
            py = yc + ry * math.copysign(abs(sa) ** 0.86, sa)
            # Dip ankle collar cleanly below malleolus on sides while keeping heel counter & front tongue higher
            pz = z_val
            if z_val > 0.082:
                side_dip = (1.0 - abs(sa)) ** 1.4
                pz -= 0.016 * side_dip
                if sa < -0.5:
                    pz += 0.008 * ((-sa - 0.5) / 0.5)  # raised sculpted tongue peak
            verts.append((px, py, pz))
            # u wraps cleanly around shoe: 0.0 = toe front, 0.5 = side, 1.0 = heel
            u_coord = 0.5 * (1.0 + sa)  # 0 at toe (-Y), 1 at heel (+Y)!
            uvs.append((u_coord, v_uv))

    faces: list[tuple[int, ...]] = []
    for r_i in range(len(ring_defs) - 1):
        b0 = r_i * stride
        b1 = (r_i + 1) * stride
        for c_i in range(n):
            faces.append((b0 + c_i, b0 + c_i + 1, b1 + c_i + 1, b1 + c_i))
    # Cap flat outsole bottom cleanly
    bi = len(verts)
    verts.append((cx, (toe_y + heel_y) * 0.5, 0.0))
    uvs.append((0.5, 0.02))
    for c_i in range(n):
        faces.append((bi, c_i + 1, c_i))

    # Add sculpted internal collar rim closing seamlessly onto ankle sock
    top_b = (len(ring_defs) - 1) * stride
    inner_b = len(verts)
    for c_i in range(stride):
        ox, oy, oz = verts[top_b + c_i]
        verts.append((ankle.x + (ox - ankle.x) * 0.62, ankle.y + (oy - ankle.y) * 0.62, oz - 0.018))
        uvs.append((uvs[top_b + c_i][0], 0.99))
    for c_i in range(n):
        faces.append((top_b + c_i, top_b + c_i + 1, inner_b + c_i + 1, inner_b + c_i))

    shoe_mesh = bpy.data.meshes.new("Shoe" + side)
    shoe_mesh.from_pydata(verts, [], faces)
    uv_l = shoe_mesh.uv_layers.new(name="UVMap")
    for poly in shoe_mesh.polygons:
        poly.use_smooth = True
        for li in poly.loop_indices:
            uv_l.data[li].uv = uvs[shoe_mesh.loops[li].vertex_index]
    bm = bmesh.new()
    bm.from_mesh(shoe_mesh)
    bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
    bm.to_mesh(shoe_mesh)
    bm.free()
    shoe_mesh.update()
    shoe_obj = bpy.data.objects.new("Shoe" + side, shoe_mesh)
    bpy.context.collection.objects.link(shoe_obj)

    # --- 3D Sculpted Bright-Cyan Criss-Cross Shoelaces + Tied Bow ---
    lace_verts: list[tuple[float, float, float]] = []
    lace_uvs: list[tuple[float, float]] = []
    lace_faces: list[tuple[int, ...]] = []

    def add_tube(pts: list[Vector], radius: float, segs: int = 5) -> None:
        base = len(lace_verts)
        for k, pt in enumerate(pts):
            t_vec = (pts[min(len(pts) - 1, k + 1)] - pts[max(0, k - 1)]).normalized()
            ref = Vector((0, 0, 1)) if abs(t_vec.z) < 0.85 else Vector((1, 0, 0))
            bx = t_vec.cross(ref).normalized()
            by = t_vec.cross(bx).normalized()
            for s in range(segs):
                ang = s * math.tau / segs
                p = pt + (bx * math.cos(ang) + by * math.sin(ang)) * radius
                lace_verts.append((p.x, p.y, p.z))
                lace_uvs.append((s / segs, k / max(1, len(pts) - 1)))
        for k in range(len(pts) - 1):
            r0 = base + k * segs
            r1 = base + (k + 1) * segs
            for s in range(segs):
                sn = (s + 1) % segs
                lace_faces.append((r0 + s, r0 + sn, r1 + sn, r1 + s))

    # 5 criss-cross lace pairs conformed EXACTLY onto Shoe upper surface via closest_point_on_mesh!
    def snap_on_shoe(pt: Vector, clearance: float = 0.0038) -> Vector:
        ok, loc, nrm, _ = shoe_obj.closest_point_on_mesh(pt)
        if not ok:
            return pt
        # Always lift outward along surface normal + slight upward bias so lace sits crisply ON TOP of vamp!
        out_n = nrm.normalized()
        if out_n.z < 0.25:
            out_n = (out_n + Vector((0, -0.35, 0.85))).normalized()
        return loc + out_n * clearance

    for i in range(5):
        f = i / 4.0
        y0 = toe_y + length * (0.24 + f * 0.25)
        y1 = y0 + length * 0.055
        z0 = 0.070 + f * 0.032
        z1 = z0 + 0.008
        w = half_w * (0.48 - f * 0.04)
        for d in (-1.0, 1.0):
            p_a = Vector((cx - d * w, y0, z0))
            p_b = Vector((cx + d * w, y1, z1))
            pts = [snap_on_shoe(p_a.lerp(p_b, k / 4.0), 0.0036 + (0.0012 if d > 0 else 0.0)) for k in range(5)]
            add_tube(pts, 0.0034)

    # Top lace knot + twin bow loops resting cleanly on upper tongue
    knot = snap_on_shoe(Vector((cx, toe_y + length * 0.54, 0.115)), 0.0055)
    for d in (-1.0, 1.0):
        loop_pts = [
            knot,
            knot + Vector((d * 0.016, -0.008, 0.012)),
            knot + Vector((d * 0.030, -0.004, 0.004)),
            knot + Vector((d * 0.022,  0.006, -0.004)),
            knot,
        ]
        add_tube(loop_pts, 0.0032, 6)

    lace_mesh = bpy.data.meshes.new("Lace" + side)
    lace_mesh.from_pydata(lace_verts, [], lace_faces)
    luv = lace_mesh.uv_layers.new(name="UVMap")
    for poly in lace_mesh.polygons:
        poly.use_smooth = True
        for li in poly.loop_indices:
            luv.data[li].uv = lace_uvs[lace_mesh.loops[li].vertex_index]
    bm = bmesh.new()
    bm.from_mesh(lace_mesh)
    bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
    bm.to_mesh(lace_mesh)
    bm.free()
    lace_mesh.update()
    lace_obj = bpy.data.objects.new("Lace" + side, lace_mesh)
    bpy.context.collection.objects.link(lace_obj)

    return shoe_obj, lace_obj


def _build_gk_glove(body: bpy.types.Object, lm: dict[str, Vector], side: str) -> bpy.types.Object:
    """Ergonomic 5-finger padded latex goalkeeper glove extracted from MPFB2's real anatomical hand."""
    sign = 1.0 if side == ".L" else -1.0
    el = lm["joint-l-elbow" if sign > 0 else "joint-r-elbow"]
    ha = lm["joint-l-hand" if sign > 0 else "joint-r-hand"]

    def in_glove(c: Vector, _verts: list[Vector]) -> bool:
        if c.x * sign < el.x * sign:
            return False
        t2, _ = _proj_t(c, el, ha)
        return t2 >= 0.84

    glove = _duplicate_selected_faces(body, "Glove" + side, in_glove)
    _smooth_and_inflate(glove, lambda co, n: (0.0055, Vector((0, 0, 0))), smooth_iters=2, smooth_fac=0.35)
    _apply_solidify(glove, 0.0025, offset=1.0)
    return glove


def cull_occluded_body(body: bpy.types.Object, lm: dict[str, Vector], has_comp_sleeve: bool = True, has_gloves: bool = False) -> int:
    """
    Delete completely hidden Body_Base faces deep inside opaque garments (torso core, pelvis,
    hidden foot toes, covered right forearm) while preserving generous 3.5cm overlap at all openings
    so extreme sprint/kick/dive poses NEVER expose gaps or skin poke-through!
    """
    neck_z = lm["joint-neck"].z
    pelvis_z = lm["joint-pelvis"].z
    knee_z = lm["joint-l-knee"].z
    ankle_z = lm["joint-l-ankle"].z
    l_sh, l_el = lm["joint-l-shoulder"], lm["joint-l-elbow"]
    r_sh, r_el, r_ha = lm["joint-r-shoulder"], lm["joint-r-elbow"], lm["joint-r-hand"]

    bm = bmesh.new()
    bm.from_mesh(body.data)
    bm.faces.ensure_lookup_table()
    removed = 0
    to_del = []
    for f in bm.faces:
        c = f.calc_center_median()
        hide = False
        # 1. Core torso & pelvis deeply covered by Jersey + Shorts (keep 4cm safety margin below V-neck & above shorts hem)
        if knee_z + 0.135 < c.z < neck_z - 0.165 and abs(c.x) < l_sh.x * 1.12:
            hide = True
        # 2. Hidden foot inside Shoe.L/R (keep ankle overlap above z = 0.082)
        if c.z < ankle_z + 0.006:
            hide = True
        # 3. Covered calf core inside mid-calf crew sock (keep top cuff overlap near sock top)
        if ankle_z + 0.015 < c.z < ankle_z + (knee_z - ankle_z) * 0.52:
            hide = True
        # 4. Covered right forearm & elbow inside compression sleeve (keep wrist & bicep sleeve overlap)
        if has_comp_sleeve and c.x < r_sh.x * 0.88:
            t1, d1 = _proj_t(c, r_sh, r_el)
            t2, d2 = _proj_t(c, r_el, r_ha)
            if (0.46 <= t1 <= 1.05 and d1 < 0.095) or (0.0 <= t2 <= 0.90 and d2 < 0.085):
                hide = True
        # 5. Covered hands inside GK gloves
        if has_gloves and abs(c.x) > abs(l_el.x):
            sh_el = (l_el, lm["joint-l-hand"]) if c.x > 0 else (r_el, r_ha)
            t2, _ = _proj_t(c, sh_el[0], sh_el[1])
            if t2 > 0.92:
                hide = True
        if hide:
            to_del.append(f)
            removed += 1

    if to_del:
        bmesh.ops.delete(bm, geom=to_del, context='FACES')
    loose_v = [v for v in bm.verts if not v.link_faces]
    if loose_v:
        bmesh.ops.delete(bm, geom=loose_v, context='VERTS')
    bm.normal_update()
    bm.to_mesh(body.data)
    bm.free()
    body.data.update()
    return removed


def build_volta_garments(body: bpy.types.Object, preset: dict[str, Any]) -> dict[str, bpy.types.Object]:
    """Generate all tailored 3D Volta garments & sculpted futsal shoes on Body_Base."""
    lm = _lm(body)
    acc = preset.get("accessories", {})
    is_gk = bool(acc.get("gloves", False))

    parts: dict[str, bpy.types.Object] = {
        "Jersey": _build_jersey(body, lm),
        "Shorts": _build_shorts(body, lm),
        "Sock.L": _build_sock(body, lm, ".L"),
        "Sock.R": _build_sock(body, lm, ".R"),
    }
    if not is_gk:
        parts["ArmSleeve.R"] = _build_arm_sleeve(body, lm)
        if acc.get("wristband", True):
            parts["Wristband.L"] = _build_wristband(body, lm)
    else:
        parts["Glove.L"] = _build_gk_glove(body, lm, ".L")
        parts["Glove.R"] = _build_gk_glove(body, lm, ".R")

    shoe_l, lace_l = _build_futsal_shoe_and_laces(body, lm, ".L")
    shoe_r, lace_r = _build_futsal_shoe_and_laces(body, lm, ".R")
    parts["Shoe.L"] = shoe_l
    parts["Shoe.R"] = shoe_r
    parts["Lace.L"] = lace_l
    parts["Lace.R"] = lace_r
    return parts
