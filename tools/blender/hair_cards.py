"""Layered alpha-mapped frosted curly Hair Cards for the Volta Live footballer.

Generates:
1. A deterministic 1024x1024 RGBA frosted sponge-twist curly Hair Card atlas
   (deep espresso roots -> rich chocolate brown -> frosted sandy-blonde tips,
   with plump tight afro-coil silhouettes for WebGL2 alphaTest rendering)
   + a matching 1024x1024 OpenGL Tangent-Space Strand Normal map.
2. A single Hair_Cards mesh combining:
   - A smooth, organically bumped dark-root inner crown dome conformed cleanly
     to Body_Base along the high-skin-fade contour (zero sawtooth edges, zero
     scalp show-through, zero specular grey glare)
   - ~265 tightly packed, cupped dome-shell curly Hair Cards distributed via
     organic jittered Fibonacci sampling (no visible rows, no knife-edge fins)
     matching the compact rounded frosted sponge-twist silhouette of the photo.
"""

from __future__ import annotations

import json
import math
import bmesh
import bpy
import numpy as np
from mathutils import Matrix, Vector


# ---------------------------------------------------------------------------
# 1. High-Res Frosted Sponge-Twist Curly Atlas (Albedo+Alpha & OpenGL Normal)
# ---------------------------------------------------------------------------

def _srgb_to_lin(rgb: tuple[float, float, float]) -> np.ndarray:
    a = np.array(rgb, dtype=np.float32)
    return np.where(a <= 0.04045, a / 12.92, np.power((a + 0.055) / 1.055, 2.4)).astype(np.float32)


def _lin_to_srgb(arr: np.ndarray) -> np.ndarray:
    a = np.clip(arr, 0.0, 1.0)
    return np.where(a <= 0.0031308, a * 12.92, 1.055 * np.power(np.maximum(a, 1e-6), 1.0 / 2.4) - 0.055)


def _draw_sponge_twist_clump(
    rgba: np.ndarray,
    nrm: np.ndarray,
    x0: int,
    y0: int,
    w: int,
    h: int,
    seed: int,
    dense_fill: bool = False,
) -> None:
    """Rasterize plump, tightly coiled afro sponge-twist curls into an atlas cell."""
    rng = np.random.default_rng(seed)

    root_dark = _srgb_to_lin((0.065, 0.048, 0.038))    # #110c0a deep espresso root
    mid_choco = _srgb_to_lin((0.23, 0.155, 0.100))     # #3b2719 rich chocolate
    warm_caramel = _srgb_to_lin((0.54, 0.40, 0.24))    # #8a663d warm honey-bronze
    frosted_tip = _srgb_to_lin((0.84, 0.73, 0.54))     # #d6ba8a frosted sandy-blonde

    loc_rgba = np.zeros((h, w, 4), dtype=np.float32)
    loc_nrm = np.zeros((h, w, 3), dtype=np.float32)
    loc_nrm[..., 2] = 1.0
    loc_z = np.full((h, w), -1e6, dtype=np.float32)

    n_coils = 340 if dense_fill else 185

    for i in range(n_coils):
        depth = i / max(1, n_coils - 1)
        if dense_fill:
            cx0 = rng.uniform(0.02, 0.98) * w
            cy0 = rng.uniform(0.02, 0.98) * h
            curl_len = rng.uniform(0.05, 0.11) * min(w, h)
            curl_rad = rng.uniform(0.016, 0.032) * min(w, h)
            ang = rng.uniform(0.0, math.tau)
        else:
            # Plump circular/oval curly puff (symmetric in width & height so tilted dome cards overlap seamlessly!)
            theta_p = rng.uniform(0.0, math.tau)
            rad_p = (rng.uniform(0.0, 1.0) ** 0.55)
            cx0 = (0.50 + math.cos(theta_p) * 0.36 * rad_p) * w
            cy0 = (0.48 + math.sin(theta_p) * 0.36 * rad_p) * h
            cx0 = float(np.clip(cx0, 0.10 * w, 0.90 * w))
            cy0 = float(np.clip(cy0, 0.10 * h, 0.90 * h))
            curl_len = rng.uniform(0.10, 0.18) * h
            curl_rad = rng.uniform(0.024, 0.048) * w
            ang = rng.uniform(0.0, math.tau)

        turns = rng.uniform(1.7, 2.8)
        phase = rng.uniform(0.0, math.tau)
        spin = 1.0 if rng.random() > 0.5 else -1.0
        strand_r = rng.uniform(2.2, 4.0) * (w / 340.0) if not dense_fill else rng.uniform(1.8, 3.2) * (w / 340.0)

        frost_var = float(np.clip(rng.normal(1.0, 0.25), 0.35, 1.35))
        tip_col_var = frosted_tip * np.array(
            [rng.uniform(0.90, 1.10), rng.uniform(0.88, 1.08), rng.uniform(0.84, 1.06)],
            dtype=np.float32,
        )

        dx_d = math.cos(ang)
        dy_d = math.sin(ang)
        px_d = -dy_d
        py_d = dx_d

        n_steps = 24
        ts = np.linspace(0.0, 1.0, n_steps, dtype=np.float32)
        phi = phase + spin * ts * turns * math.tau
        loop_x = np.cos(phi) * curl_rad * (0.72 + 0.32 * np.sin(ts * math.pi))
        loop_y = np.sin(phi) * curl_rad * 0.55
        loop_z = np.sin(phi) * 0.45

        xs = cx0 + dx_d * (ts * curl_len) + px_d * loop_x + dx_d * loop_y
        ys = cy0 + dy_d * (ts * curl_len) + py_d * loop_x + dy_d * loop_y
        zs = depth * 2.5 + ts * 0.45 + loop_z

        tx = np.gradient(xs)
        ty = np.gradient(ys)
        tlen = np.hypot(tx, ty) + 1e-5
        tx /= tlen
        ty /= tlen
        nx_p = -ty
        ny_p = tx

        rad_int = max(2, int(math.ceil(strand_r + 1.0)))
        offs = np.arange(-rad_int, rad_int + 1, dtype=np.float32)
        ox, oy = np.meshgrid(offs, offs)

        for k in range(n_steps):
            t = float(ts[k])
            cx = float(xs[k])
            cy = float(ys[k])
            r_cur = strand_r * (1.0 - 0.16 * (t ** 2))
            ix = int(round(cx))
            iy = int(round(cy))
            x_lo = max(0, ix - rad_int)
            x_hi = min(w, ix + rad_int + 1)
            y_lo = max(0, iy - rad_int)
            y_hi = min(h, iy + rad_int + 1)
            if x_lo >= x_hi or y_lo >= y_hi:
                continue

            sub_ox = ox[(y_lo - (iy - rad_int)):(y_hi - (iy - rad_int)), (x_lo - (ix - rad_int)):(x_hi - (ix - rad_int))] + (ix - cx)
            sub_oy = oy[(y_lo - (iy - rad_int)):(y_hi - (iy - rad_int)), (x_lo - (ix - rad_int)):(x_hi - (ix - rad_int))] + (iy - cy)
            dist2 = sub_ox * sub_ox + sub_oy * sub_oy
            r2 = r_cur * r_cur
            mask = dist2 <= r2
            if not np.any(mask):
                continue

            h_dome = np.sqrt(np.maximum(0.0, 1.0 - dist2 / r2))
            z_val = float(zs[k]) + h_dome * 0.35

            cur_z = loc_z[y_lo:y_hi, x_lo:x_hi]
            win = mask & (z_val > cur_z)
            if not np.any(win):
                continue

            # Radial + vertical frosted highlight: outer top coils catch golden-blonde frost,
            # base & inner crevices stay rich dark espresso!
            y_rel = cy / max(1.0, float(h))
            dist_c = math.hypot((cx / w - 0.50) * 2.0, (cy / h - 0.48) * 2.0)
            if dense_fill:
                # Deep dark curly under-bed with subtle warm brown hints
                frost_t = float(np.clip((depth * 0.55 + t * 0.45 - 0.52) * 0.72, 0.0, 0.44))
            else:
                top_bias = float(np.clip((y_rel - 0.24) / 0.56, 0.0, 1.0)) * 0.72 + float(np.clip(1.0 - dist_c * 0.5, 0.2, 1.0)) * 0.28
                frost_t = float(np.clip(top_bias * (0.18 + 0.82 * depth) * (0.50 + 0.50 * t) * frost_var, 0.0, 1.0))

            if frost_t < 0.38:
                u_c = frost_t / 0.38
                base_col = root_dark * (1.0 - u_c) + mid_choco * u_c
            elif frost_t < 0.70:
                u_c = (frost_t - 0.38) / 0.32
                base_col = mid_choco * (1.0 - u_c) + warm_caramel * u_c
            else:
                u_c = (frost_t - 0.70) / 0.30
                base_col = warm_caramel * (1.0 - u_c) + tip_col_var * u_c

            ao = (0.30 + 0.70 * (0.22 + 0.78 * depth)) * (0.50 + 0.50 * h_dome)
            col_r = np.clip(base_col[0] * ao, 0.0, 1.0)
            col_g = np.clip(base_col[1] * ao, 0.0, 1.0)
            col_b = np.clip(base_col[2] * ao, 0.0, 1.0)

            across = (sub_ox * float(nx_p[k]) + sub_oy * float(ny_p[k])) / max(0.5, r_cur)
            along = float(math.cos(phi[k])) * 0.25
            snx = np.clip(across * float(nx_p[k]) + along * float(tx[k]), -0.88, 0.88)
            sny = np.clip(across * float(ny_p[k]) + along * float(ty[k]), -0.88, 0.88)
            snz = np.sqrt(np.maximum(0.12, 1.0 - snx * snx - sny * sny))

            edge_a = np.clip((1.0 - np.sqrt(dist2) / r_cur) * 4.2, 0.0, 1.0)

            sub_rgba = loc_rgba[y_lo:y_hi, x_lo:x_hi]
            sub_nrm = loc_nrm[y_lo:y_hi, x_lo:x_hi]
            sub_rgba[..., 0] = np.where(win, col_r, sub_rgba[..., 0])
            sub_rgba[..., 1] = np.where(win, col_g, sub_rgba[..., 1])
            sub_rgba[..., 2] = np.where(win, col_b, sub_rgba[..., 2])
            sub_rgba[..., 3] = np.where(win, np.maximum(sub_rgba[..., 3], edge_a), sub_rgba[..., 3])
            sub_nrm[..., 0] = np.where(win, snx, sub_nrm[..., 0])
            sub_nrm[..., 1] = np.where(win, sny, sub_nrm[..., 1])
            sub_nrm[..., 2] = np.where(win, snz, sub_nrm[..., 2])
            loc_z[y_lo:y_hi, x_lo:x_hi] = np.where(win, z_val, cur_z)

    if dense_fill:
        bg = loc_rgba[..., 3] < 0.85
        loc_rgba[..., 0] = np.where(bg, root_dark[0] * 0.55, loc_rgba[..., 0])
        loc_rgba[..., 1] = np.where(bg, root_dark[1] * 0.55, loc_rgba[..., 1])
        loc_rgba[..., 2] = np.where(bg, root_dark[2] * 0.55, loc_rgba[..., 2])
        loc_rgba[..., 3] = 1.0
    else:
        # Dilate RGB outward into transparent borders so mipmapping never produces pale fringes
        solid = loc_rgba[..., 3] > 0.25
        for _ in range(5):
            empty = ~solid
            if not np.any(empty):
                break
            acc_rgb = np.zeros((h, w, 3), dtype=np.float32)
            cnt = np.zeros((h, w), dtype=np.float32)
            for dy, dx in ((-1, 0), (1, 0), (0, -1), (0, 1)):
                sh_s = np.roll(np.roll(solid, dy, axis=0), dx, axis=1)
                sh_c = np.roll(np.roll(loc_rgba[..., :3], dy, axis=0), dx, axis=1)
                acc_rgb += sh_c * sh_s[..., None]
                cnt += sh_s
            fill = empty & (cnt > 0)
            if not np.any(fill):
                break
            for c in range(3):
                loc_rgba[..., c] = np.where(fill, acc_rgb[..., c] / np.maximum(1.0, cnt), loc_rgba[..., c])
            solid = solid | fill

    rgba[y0:y0 + h, x0:x0 + w] = loc_rgba
    nrm[y0:y0 + h, x0:x0 + w] = loc_nrm


def bake_curly_hair_card_sheet(
    out_size: int = 1024,
    name_prefix: str = "Hair_Cards",
) -> tuple[bpy.types.Image, bpy.types.Image]:
    """Generate & pack the frosted curly Hair Card RGBA Albedo+Alpha and OpenGL Normal maps."""
    H = W = out_size
    rgba = np.zeros((H, W, 4), dtype=np.float32)
    nrm = np.zeros((H, W, 3), dtype=np.float32)
    nrm[..., 2] = 1.0

    # Bottom band (0 .. 28%): fine dense dark-espresso curly base for inner crown cap
    cap_h = int(H * 0.28)
    _draw_sponge_twist_clump(rgba, nrm, 0, 0, W // 2, cap_h, seed=411, dense_fill=True)
    _draw_sponge_twist_clump(rgba, nrm, W // 2, 0, W - W // 2, cap_h, seed=412, dense_fill=True)

    # Upper band (30% .. 100%): 2 rows x 3 cols = 6 distinct plump frosted curl puff cards
    y_start = int(H * 0.30)
    row_h = (H - y_start) // 2
    col_w = W // 3
    for r in range(2):
        for c in range(3):
            _draw_sponge_twist_clump(
                rgba, nrm,
                c * col_w, y_start + r * row_h, col_w, row_h,
                seed=710 + r * 23 + c * 41,
                dense_fill=False,
            )

    srgb = _lin_to_srgb(rgba[..., :3])
    albedo_out = np.concatenate([np.clip(srgb, 0.0, 1.0), np.clip(rgba[..., 3:4], 0.0, 1.0)], axis=-1)

    nlen = np.sqrt(np.sum(nrm * nrm, axis=-1, keepdims=True)) + 1e-6
    nrm_u = nrm / nlen
    nrm_rgba = np.concatenate(
        [np.clip(nrm_u * 0.5 + 0.5, 0.0, 1.0), np.ones((H, W, 1), dtype=np.float32)],
        axis=-1,
    )

    albedo_name = f"{name_prefix}_Albedo"
    normal_name = f"{name_prefix}_Normal"
    for old in (albedo_name, normal_name):
        if old in bpy.data.images:
            bpy.data.images.remove(bpy.data.images[old])

    img_albedo = bpy.data.images.new(albedo_name, width=W, height=H, alpha=True, float_buffer=False)
    img_albedo.colorspace_settings.name = "sRGB"
    img_albedo.pixels.foreach_set(albedo_out.ravel())
    img_albedo.pack()

    img_normal = bpy.data.images.new(normal_name, width=W, height=H, alpha=False, float_buffer=False)
    img_normal.colorspace_settings.name = "Non-Color"
    img_normal.pixels.foreach_set(nrm_rgba.ravel())
    img_normal.pack()

    return img_albedo, img_normal


# ---------------------------------------------------------------------------
# 2. Razor-Clean High-Fade Dome + Shingled Volumetric Cupped Curly Hair Cards
# ---------------------------------------------------------------------------

def _hairline_z_at_azimuth(az: float, head_z: float) -> float:
    """High-skin-fade hairline curve matching turnaround_apose.jpg (Front, Side, Back).

    - Front forehead lineup (az = 0): crisp straight barbershop line at head_z + 0.088 (~1.753m)
    - High temple arch (az = ±pi/2): clean high fade rise at head_z + 0.095 (~1.760m)
    - Upper occiput back (az = pi): curves naturally lower to head_z + 0.056 (~1.721m)
      matching the rounded back curl profile in turnaround_apose.jpg!
    """
    cos_a = math.cos(az)  # +1 front, 0 sides, -1 back
    sin2_a = math.sin(az) ** 2
    # Smooth front-to-back drop
    t_back = 0.5 * (1.0 - cos_a)  # 0 front -> 0.5 side -> 1.0 back
    base = (head_z + 0.088) * (1.0 - t_back ** 1.35) + (head_z + 0.056) * (t_back ** 1.35)
    # High temple fade notch above ears (sides sit cleanly higher than back occiput)
    temple_notch = 0.016 * sin2_a * (0.45 + 0.55 * max(0.0, cos_a))
    return base + temple_notch


def _build_hair_material(
    img_albedo: bpy.types.Image,
    img_normal: bpy.types.Image,
    name: str = "Hair_Cards",
) -> bpy.types.Material:
    if name in bpy.data.materials:
        bpy.data.materials.remove(bpy.data.materials[name])
    mat = bpy.data.materials.new(name)
    mat.use_backface_culling = False  # DoubleSide ONLY on alpha-cutout Hair Cards

    if hasattr(mat, "surface_render_method"):
        mat.surface_render_method = "DITHERED"
    if hasattr(mat, "blend_method"):
        try:
            mat.blend_method = "CLIP"
            mat.alpha_threshold = 0.42
        except Exception:
            pass

    nt = mat.node_tree
    nt.nodes.clear()
    out = nt.nodes.new("ShaderNodeOutputMaterial")
    bsdf = nt.nodes.new("ShaderNodeBsdfPrincipled")
    # Matte natural afro curls: LOW Specular IOR Level & ZERO Sheen eliminates grey Fresnel edge glare!
    bsdf.inputs["Roughness"].default_value = 0.90
    if "Specular IOR Level" in bsdf.inputs:
        bsdf.inputs["Specular IOR Level"].default_value = 0.06
    if "Sheen Weight" in bsdf.inputs:
        bsdf.inputs["Sheen Weight"].default_value = 0.0

    tex_col = nt.nodes.new("ShaderNodeTexImage")
    tex_col.image = img_albedo
    tex_col.extension = "CLIP"

    alpha_clip = nt.nodes.new("ShaderNodeMath")
    alpha_clip.operation = "GREATER_THAN"
    alpha_clip.inputs[1].default_value = 0.42

    tex_nrm = nt.nodes.new("ShaderNodeTexImage")
    tex_nrm.image = img_normal
    tex_nrm.extension = "CLIP"

    nrm_map = nt.nodes.new("ShaderNodeNormalMap")
    nrm_map.inputs["Strength"].default_value = 0.65

    nt.links.new(tex_col.outputs["Color"], bsdf.inputs["Base Color"])
    nt.links.new(tex_col.outputs["Alpha"], alpha_clip.inputs[0])
    nt.links.new(alpha_clip.outputs["Value"], bsdf.inputs["Alpha"])
    nt.links.new(tex_nrm.outputs["Color"], nrm_map.inputs["Color"])
    nt.links.new(nrm_map.outputs["Normal"], bsdf.inputs["Normal"])
    nt.links.new(bsdf.outputs["BSDF"], out.inputs["Surface"])
    return mat


def _raycast_skull(body_obj: bpy.types.Object, origin: Vector, direction: Vector) -> tuple[Vector, Vector]:
    d = direction.normalized()
    start = origin + d * 0.26
    hit, loc, nrm, _ = body_obj.ray_cast(start, -d, distance=0.25)
    if hit:
        return loc.copy(), nrm.normalized()
    _, loc, nrm, _ = body_obj.closest_point_on_mesh(origin + d * 0.095)
    return loc.copy(), nrm.normalized()


def _add_domed_curl_puff(
    bm: bmesh.types.BMesh,
    uv_layer,
    center: Vector,
    normal: Vector,
    tangent: Vector,
    width: float,
    height: float,
    dome_depth: float,
    tilt_rad: float,
    uv_rect: tuple[float, float, float, float],
    flip_u: bool = False,
) -> None:
    """Create a 2x2-quad (8-tri) deeply cupped 3D curl-puff dome card.

    Unlike flat razor blades that look paper-thin edge-on, a deeply domed
    4-quad shell curves organically over the afro volume from EVERY view angle!
    """
    n = normal.normalized()
    t = tangent - n * tangent.dot(n)
    if t.length < 1e-5:
        t = Vector((1.0, 0.0, 0.0)) if abs(n.x) < 0.8 else Vector((0.0, 1.0, 0.0))
        t = t - n * t.dot(n)
    t.normalize()
    b = n.cross(t).normalized()

    # Tilt the puff card cleanly so outer curls shingle organically along the crown
    cos_t = math.cos(tilt_rad)
    sin_t = math.sin(tilt_rad)
    n_tilted = (n * cos_t + b * sin_t).normalized()
    b_tilted = n_tilted.cross(t).normalized()

    u0, v0, u1, v1 = uv_rect
    if flip_u:
        u0, u1 = u1, u0

    # 3x3 domed cap grid: center bulges outward (+dome_depth along n_tilted),
    # perimeter corners wrap back inward around the crown contour!
    grid = []
    for vf in (-1.0, 0.0, 1.0):
        row = []
        for uf in (-1.0, 0.0, 1.0):
            r2 = uf * uf + vf * vf
            bulge = dome_depth * (1.0 - 0.58 * r2)
            pos = (
                center
                + t * (uf * width * 0.5)
                + b_tilted * (vf * height * 0.5)
                + n_tilted * bulge
            )
            row.append(bm.verts.new(pos))
        grid.append(row)

    us = (u0, 0.5 * (u0 + u1), u1)
    vs = (v0, 0.5 * (v0 + v1), v1)
    for iv in range(2):
        for iu in range(2):
            f = bm.faces.new((grid[iv][iu], grid[iv][iu + 1], grid[iv + 1][iu + 1], grid[iv + 1][iu]))
            f.smooth = True
            uvs = (
                (us[iu], vs[iv]),
                (us[iu + 1], vs[iv]),
                (us[iu + 1], vs[iv + 1]),
                (us[iu], vs[iv + 1]),
            )
            for loop, uv in zip(f.loops, uvs):
                loop[uv_layer].uv = uv


def build_volta_hair(
    body_obj: bpy.types.Object,
    target_top_z: float = 1.855,
    tex_size: int = 1024,
    seed: int = 10,
) -> tuple[bpy.types.Object, bpy.types.Material]:
    """Build the layered frosted curly Hair_Cards mesh + material for Body_Base."""
    lm = json.loads(body_obj["landmarks"])
    head_c = Vector(lm["joint-head"])
    head_z = head_c.z
    skull_center = Vector((0.0, head_c.y - 0.008, head_z + 0.082))

    img_albedo, img_normal = bake_curly_hair_card_sheet(out_size=tex_size)
    mat = _build_hair_material(img_albedo, img_normal, name="Hair_Cards")

    bm_hair = bmesh.new()
    uv_layer = bm_hair.loops.layers.uv.new("UVMap")
    rng = np.random.default_rng(seed)

    # 1. Build smooth organically contoured inner dark-root crown dome (36 x 6 = ~400 tris)
    n_az = 36
    n_rings = 6
    skull_top = _raycast_skull(body_obj, skull_center, Vector((0.0, 0.0, 1.0)))[0]

    ring_verts: list[list[bmesh.types.BMVert]] = []
    for ir in range(n_rings):
        elev_t = ir / float(n_rings)
        row_v: list[bmesh.types.BMVert] = []
        for ia in range(n_az):
            az = (ia / float(n_az)) * math.tau
            hx = math.sin(az)
            hy = -math.cos(az)
            z_edge = _hairline_z_at_azimuth(az, head_z)
            target_z = z_edge + (skull_top.z - z_edge) * (elev_t ** 0.82)
            horiz_r = math.cos(elev_t * math.pi * 0.48)
            ray_dir = Vector((hx * horiz_r * 0.12, hy * horiz_r * 0.13, target_z - skull_center.z))
            if ray_dir.length < 1e-4:
                ray_dir = Vector((0.0, 0.0, 1.0))
            pt, nrm = _raycast_skull(body_obj, skull_center, ray_dir)

            # Organic dark-root inner cushion: hugs tightly at hairline (+0.6mm), rises into rounded afro volume
            is_back = max(0.0, -math.cos(az))
            if ir == 0:
                lift = 0.0005
            else:
                bump = 0.0020 * math.sin(az * 11.0 + ir * 2.3) * math.cos(az * 7.0 - ir * 1.7)
                # Tapered fade rise: stays sleek along temples/sides, fills full rounded crown on top
                lift = (0.0018 + 0.020 * (elev_t ** 0.72)) * (1.0 - 0.28 * is_back) + bump
            row_v.append(bm_hair.verts.new(pt + nrm * lift))
        ring_verts.append(row_v)

    top_cap_v = bm_hair.verts.new(skull_top + Vector((0.0, 0.0, 0.023)))

    def _cap_uv(az: float, elev_t: float) -> tuple[float, float]:
        # Repeat tightly across bottom dark-root band so curls read fine & crisp, never stretched!
        u = ((az / math.tau) * 2.0) % 1.0
        u = 0.03 + u * 0.94
        v = 0.03 + elev_t * 0.22
        return (u, v)

    for ir in range(n_rings - 1):
        t0 = ir / float(n_rings)
        t1 = (ir + 1) / float(n_rings)
        for ia in range(n_az):
            ia_next = (ia + 1) % n_az
            az0 = (ia / float(n_az)) * math.tau
            az1 = ((ia + 1) / float(n_az)) * math.tau
            f = bm_hair.faces.new((
                ring_verts[ir][ia],
                ring_verts[ir][ia_next],
                ring_verts[ir + 1][ia_next],
                ring_verts[ir + 1][ia],
            ))
            f.smooth = True
            for loop, uv in zip(f.loops, (_cap_uv(az0, t0), _cap_uv(az1, t0), _cap_uv(az1, t1), _cap_uv(az0, t1))):
                loop[uv_layer].uv = uv

    t_last = (n_rings - 1) / float(n_rings)
    for ia in range(n_az):
        ia_next = (ia + 1) % n_az
        az0 = (ia / float(n_az)) * math.tau
        az1 = ((ia + 1) / float(n_az)) * math.tau
        f = bm_hair.faces.new((ring_verts[-1][ia], ring_verts[-1][ia_next], top_cap_v))
        f.smooth = True
        for loop, uv in zip(f.loops, (_cap_uv(az0, t_last), _cap_uv(az1, t_last), (0.5, 0.25))):
            loop[uv_layer].uv = uv

    # 2. Organic Golden-Angle Fibonacci Dome Distribution of Shingled Domed Curl Puffs!
    # 290 tightly shingled domed 4-quad puffs (~2,320 tris + ~400 inner cap = ~2,720 tris <= 3,200!)
    # Zero concentric row gaps, zero flat edge-on knife blades!
    sprite_rects: list[tuple[float, float, float, float]] = []
    for r in range(2):
        for c in range(3):
            sprite_rects.append((
                c / 3.0 + 0.008,
                0.30 + r * 0.35 + 0.008,
                (c + 1) / 3.0 - 0.008,
                0.30 + (r + 1) * 0.35 - 0.008,
            ))

    golden_angle = math.pi * (3.0 - math.sqrt(5.0))
    n_interior = 242
    card_idx = 0

    # A. Tight Hairline Perimeter Ring (48 overlapping domed curls along exact high-fade edge!)
    n_perim = 48
    for ip in range(n_perim):
        az = (ip / float(n_perim)) * math.tau + float(rng.uniform(-0.02, 0.02))
        hx = math.sin(az)
        hy = -math.cos(az)
        z_edge = _hairline_z_at_azimuth(az, head_z) + 0.007
        ray_dir = Vector((hx * 0.12, hy * 0.13, z_edge - skull_center.z))
        pt, nrm = _raycast_skull(body_obj, skull_center, ray_dir)
        is_back = max(0.0, -math.cos(az))
        tang = Vector((math.cos(az), math.sin(az), 0.0)).normalized()
        tang = (Matrix.Rotation(float(rng.uniform(-0.45, 0.45)), 3, nrm) @ tang).normalized()

        # Sleek barbershop fade transition: zero side mushroom overhang at hairline!
        w_c = (0.021 - 0.003 * is_back) * float(rng.uniform(0.92, 1.10))
        h_c = (0.019 - 0.003 * is_back) * float(rng.uniform(0.92, 1.10))
        lift = 0.0020 - 0.0008 * is_back
        _add_domed_curl_puff(
            bm_hair, uv_layer,
            center=pt + nrm * lift,
            normal=(nrm * 0.85 + Vector((0.0, 0.0, 0.30))).normalized(),
            tangent=tang,
            width=w_c,
            height=h_c,
            dome_depth=0.0052 - 0.0012 * is_back,
            tilt_rad=float(rng.uniform(-0.22, 0.22)),
            uv_rect=sprite_rects[card_idx % len(sprite_rects)],
            flip_u=(card_idx % 2 == 1),
        )
        card_idx += 1

    # B. Dense Organic Fibonacci Shingled Crown Puffs (242 overlapping 3D curl puffs across entire dome!)
    for i in range(n_interior):
        # Uniform area distribution over dome: elev_t in [0.08 .. 0.99]
        u_fib = (i + 0.5) / float(n_interior)
        elev_t = 0.07 + 0.93 * (1.0 - math.sqrt(1.0 - u_fib * 0.985))
        az = (i * golden_angle) % math.tau

        hx = math.sin(az)
        hy = -math.cos(az)
        z_edge = _hairline_z_at_azimuth(az, head_z)
        target_z = z_edge + (skull_top.z - z_edge) * (elev_t ** 0.82)
        horiz_r = math.cos(elev_t * math.pi * 0.48)
        ray_dir = Vector((hx * horiz_r * 0.12, hy * horiz_r * 0.13, target_z - skull_center.z))
        if ray_dir.length < 1e-4:
            ray_dir = Vector((0.0, 0.0, 1.0))
        pt, nrm = _raycast_skull(body_obj, skull_center, ray_dir)

        is_back = max(0.0, -math.cos(az))
        is_front = max(0.0, math.cos(az))
        # Tapered high-fade silhouette: sleek vertical sides at bottom, plush frosted curls across top crown!
        base_lift = (0.0030 + 0.0195 * (elev_t ** 0.78)) * (1.0 + 0.08 * is_front - 0.26 * is_back)
        layer_jitter = 0.0032 if (i % 2 == 0) else 0.0
        center = pt + nrm * (base_lift + layer_jitter)

        # Random tangent orientation around skull normal eliminates all artificial stripe patterns
        ref_t = Vector((math.cos(az), math.sin(az), 0.0)).normalized()
        rot_ang = float(rng.uniform(0.0, math.tau))
        tang = (Matrix.Rotation(rot_ang, 3, nrm) @ ref_t).normalized()

        w_p = (0.025 + 0.012 * elev_t) * (1.0 - 0.16 * is_back) * float(rng.uniform(0.90, 1.12))
        h_p = (0.024 + 0.011 * elev_t) * (1.0 - 0.16 * is_back) * float(rng.uniform(0.90, 1.12))
        dome_d = (0.0070 + 0.0060 * elev_t) * (1.0 - 0.18 * is_back)

        # Keep tilt gentle (<= 38 deg) so cards NEVER appear edge-on like thin blades!
        tilt = float(rng.uniform(-0.55, 0.55))
        _add_domed_curl_puff(
            bm_hair, uv_layer,
            center=center,
            normal=nrm,
            tangent=tang,
            width=w_p,
            height=h_p,
            dome_depth=dome_d,
            tilt_rad=tilt,
            uv_rect=sprite_rects[card_idx % len(sprite_rects)],
            flip_u=(card_idx % 2 == 1),
        )
        card_idx += 1

    # 3. Normalize exact top crown Z height to target_top_z (preserving tight hairline grounding!)
    bm_hair.verts.ensure_lookup_table()
    cur_max_z = max(v.co.z for v in bm_hair.verts)
    anchor_z = head_z + 0.080
    if cur_max_z > anchor_z + 0.01:
        scale_z = (target_top_z - anchor_z) / (cur_max_z - anchor_z)
        for v in bm_hair.verts:
            if v.co.z > anchor_z:
                v.co.z = anchor_z + (v.co.z - anchor_z) * scale_z

    if "Hair_Cards" in bpy.data.objects:
        bpy.data.objects.remove(bpy.data.objects["Hair_Cards"], do_unlink=True)
    if "Hair_Cards_Mesh" in bpy.data.meshes:
        bpy.data.meshes.remove(bpy.data.meshes["Hair_Cards_Mesh"])

    me = bpy.data.meshes.new("Hair_Cards_Mesh")
    bm_hair.to_mesh(me)
    bm_hair.free()
    me.materials.append(mat)

    hair_obj = bpy.data.objects.new("Hair_Cards", me)
    bpy.context.collection.objects.link(hair_obj)
    return hair_obj, mat
