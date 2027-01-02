"""High-res PBR Texture Projection, UV Atlas Packing & Normal/Roughness Baking.

Builds 4 game-ready PBR materials (max 4 draw calls per player) matching the
Volta Live reference photo (media_1798870670406_30023425.jpg) and flat-lay
reference sheets (assets/reference/volta_jersey_flat.jpg, turnaround_apose.jpg):

  1. Skin_Face    (Body_Base + Eyeball.L/R)      — 1024x1024 Albedo + OpenGL Normal + Roughness
  2. Hair_Cards   (Hair_Cards)                   — 1024x1024 RGBA Albedo+Alpha + OpenGL Normal
  3. Volta_Kit    (Jersey, Shorts, ArmSleeve.R,
                   Wristband.L, Sock.L/R)        — 1024x1024 Albedo + OpenGL Normal + Roughness
  4. Futsal_Shoes (Shoe.L/R, Lace.L/R, Glove.L/R)— 512x512   Albedo + OpenGL Normal + Roughness
"""

from __future__ import annotations

import json
import math
from pathlib import Path
from typing import Any

import bpy
import numpy as np
from mathutils import Vector

import hair_cards

ROOT_DIR = Path(__file__).resolve().parents[2]
JERSEY_FLAT_PATH = ROOT_DIR / "assets" / "reference" / "volta_jersey_flat.jpg"
TURNAROUND_PATH = ROOT_DIR / "assets" / "reference" / "turnaround_apose.jpg"


# ---------------------------------------------------------------------------
# Color-Space & Image Helpers
# ---------------------------------------------------------------------------

def _srgb_to_lin(rgb: np.ndarray | tuple[float, float, float]) -> np.ndarray:
    a = np.asarray(rgb, dtype=np.float32)
    return np.where(a <= 0.04045, a / 12.92, np.power(np.maximum(a + 0.055, 1e-6) / 1.055, 2.4)).astype(np.float32)


def _lin_to_srgb(rgb: np.ndarray) -> np.ndarray:
    a = np.clip(rgb, 0.0, 1.0)
    return np.where(a <= 0.0031308, a * 12.92, 1.055 * np.power(np.maximum(a, 1e-6), 1.0 / 2.4) - 0.055).astype(np.float32)


def _load_image_srgb(path: Path) -> np.ndarray:
    """Load an external image file via Blender into a (H, W, 3) float32 sRGB array (bottom-to-top Y)."""
    img = bpy.data.images.load(str(path), check_existing=True)
    w, h = img.size
    buf = np.empty(w * h * 4, dtype=np.float32)
    img.pixels.foreach_get(buf)
    rgb = buf.reshape(h, w, 4)[..., :3].copy()
    return rgb


def _bilinear_sample(img: np.ndarray, u: np.ndarray, v: np.ndarray) -> np.ndarray:
    """Vectorized bilinear sample of (H, W, C) image with normalized u, v in [0, 1]."""
    h, w = img.shape[:2]
    x = np.clip(u, 0.0, 1.0) * (w - 1)
    y = np.clip(v, 0.0, 1.0) * (h - 1)
    x0 = np.floor(x).astype(np.int32)
    y0 = np.floor(y).astype(np.int32)
    x1 = np.minimum(x0 + 1, w - 1)
    y1 = np.minimum(y0 + 1, h - 1)
    fx = (x - x0)[..., None]
    fy = (y - y0)[..., None]
    c00 = img[y0, x0]
    c10 = img[y0, x1]
    c01 = img[y1, x0]
    c11 = img[y1, x1]
    return (c00 * (1 - fx) + c10 * fx) * (1 - fy) + (c01 * (1 - fx) + c11 * fx) * fy


def _height_to_opengl_normal(height: np.ndarray, strength: float = 2.0) -> np.ndarray:
    """Convert a 2D heightfield (H, W) into an OpenGL (+X right, +Y up, +Z out) normal map in [0, 1]."""
    dh_dx = (np.roll(height, -1, axis=1) - np.roll(height, 1, axis=1)) * 0.5 * strength
    dh_dy = (np.roll(height, -1, axis=0) - np.roll(height, 1, axis=0)) * 0.5 * strength
    nx = -dh_dx
    ny = -dh_dy
    nz = np.ones_like(height)
    inv = 1.0 / np.sqrt(nx * nx + ny * ny + nz * nz + 1e-8)
    out = np.stack([nx * inv * 0.5 + 0.5, ny * inv * 0.5 + 0.5, nz * inv * 0.5 + 0.5], axis=-1)
    return np.clip(out, 0.0, 1.0).astype(np.float32)


def _downsample_2x(arr: np.ndarray) -> np.ndarray:
    """Clean 2x2 box-filter downsample for secondary Normal/Roughness maps (halves GPU bandwidth & GLB size)."""
    h, w = arr.shape[:2]
    if h < 512 or w < 512:
        return arr
    h2, w2 = (h // 2) * 2, (w // 2) * 2
    sub = arr[:h2, :w2]
    return sub.reshape(h2 // 2, 2, w2 // 2, 2, -1).mean(axis=(1, 3)).astype(np.float32)


def _pack_blender_image(name: str, rgb_or_rgba: np.ndarray, colorspace: str = "sRGB") -> bpy.types.Image:
    if name in bpy.data.images:
        bpy.data.images.remove(bpy.data.images[name])
    h, w = rgb_or_rgba.shape[:2]
    if rgb_or_rgba.shape[2] == 3:
        rgba = np.concatenate(
            [np.clip(rgb_or_rgba, 0.0, 1.0).astype(np.float32), np.ones((h, w, 1), dtype=np.float32)],
            axis=-1,
        )
        has_alpha = False
    else:
        rgba = np.clip(rgb_or_rgba, 0.0, 1.0).astype(np.float32)
        has_alpha = True
    img = bpy.data.images.new(name, width=w, height=h, alpha=has_alpha, float_buffer=False)
    img.colorspace_settings.name = colorspace
    img.pixels.foreach_set(np.ascontiguousarray(rgba, dtype=np.float32).ravel())
    img.pack()
    return img


def _make_pbr_material(
    name: str,
    img_albedo: bpy.types.Image,
    img_normal: bpy.types.Image,
    img_rough: bpy.types.Image,
    normal_strength: float = 0.85,
    specular_ior: float = 0.45,
    cull_backfaces: bool = True,
) -> bpy.types.Material:
    if name in bpy.data.materials:
        bpy.data.materials.remove(bpy.data.materials[name])
    mat = bpy.data.materials.new(name)
    mat.use_backface_culling = cull_backfaces

    nt = mat.node_tree
    nt.nodes.clear()
    out = nt.nodes.new("ShaderNodeOutputMaterial")
    bsdf = nt.nodes.new("ShaderNodeBsdfPrincipled")
    bsdf.inputs["Metallic"].default_value = 0.0
    if "Specular IOR Level" in bsdf.inputs:
        bsdf.inputs["Specular IOR Level"].default_value = specular_ior

    t_col = nt.nodes.new("ShaderNodeTexImage")
    t_col.image = img_albedo

    t_nrm = nt.nodes.new("ShaderNodeTexImage")
    t_nrm.image = img_normal
    nrm_node = nt.nodes.new("ShaderNodeNormalMap")
    nrm_node.inputs["Strength"].default_value = normal_strength

    t_rgh = nt.nodes.new("ShaderNodeTexImage")
    t_rgh.image = img_rough

    nt.links.new(t_col.outputs["Color"], bsdf.inputs["Base Color"])
    nt.links.new(t_nrm.outputs["Color"], nrm_node.inputs["Color"])
    nt.links.new(nrm_node.outputs["Normal"], bsdf.inputs["Normal"])
    nt.links.new(t_rgh.outputs["Color"], bsdf.inputs["Roughness"])
    nt.links.new(bsdf.outputs["BSDF"], out.inputs["Surface"])
    return mat


def _assign_material(obj: bpy.types.Object | None, mat: bpy.types.Material) -> None:
    if obj is None or obj.type != "MESH":
        return
    obj.data.materials.clear()
    obj.data.materials.append(mat)


def _dilate_mask(arr: np.ndarray, mask: np.ndarray, iters: int = 8) -> np.ndarray:
    """Seam-bleed UV islands outward so mipmapping never pulls black border pixels."""
    out = arr.copy()
    valid = mask.copy()
    for _ in range(iters):
        empty = ~valid
        if not np.any(empty):
            break
        acc = np.zeros_like(out)
        cnt = np.zeros(valid.shape, dtype=np.float32)
        for dy, dx in ((-1, 0), (1, 0), (0, -1), (0, 1)):
            vs = np.roll(np.roll(valid, dy, axis=0), dx, axis=1)
            cs = np.roll(np.roll(out, dy, axis=0), dx, axis=1)
            acc += cs * vs[..., None] if out.ndim == 3 else cs * vs
            cnt += vs
        fill = empty & (cnt > 0)
        if not np.any(fill):
            break
        if out.ndim == 3:
            out = np.where(fill[..., None], acc / np.maximum(1.0, cnt[..., None]), out)
        else:
            out = np.where(fill, acc / np.maximum(1.0, cnt), out)
        valid = valid | fill
    return out


# ---------------------------------------------------------------------------
# 1. Skin_Face PBR Baking (3D-Locked UV Rasterizer + High Skin Fade + Eyeballs)
# ---------------------------------------------------------------------------

def _rasterize_body_uv_geometry(
    body: bpy.types.Object,
    size: int,
) -> tuple[np.ndarray, np.ndarray, np.ndarray]:
    """Rasterize Body_Base's exact 3D vertex positions (x, y, z) and normals onto its UVMap."""
    mesh = body.data
    uv_data = mesh.uv_layers.active.data
    verts = mesh.vertices
    loops = mesh.loops

    pos_map = np.zeros((size, size, 3), dtype=np.float32)
    nrm_map = np.zeros((size, size, 3), dtype=np.float32)
    mask = np.zeros((size, size), dtype=bool)

    for poly in mesh.polygons:
        l_idx = list(poly.loop_indices)
        # Fan triangulate quads cleanly
        for k in range(1, len(l_idx) - 1):
            i0, i1, i2 = l_idx[0], l_idx[k], l_idx[k + 1]
            u0, v0 = uv_data[i0].uv
            u1, v1 = uv_data[i1].uv
            u2, v2 = uv_data[i2].uv

            x0, y0 = u0 * (size - 1), v0 * (size - 1)
            x1, y1 = u1 * (size - 1), v1 * (size - 1)
            x2, y2 = u2 * (size - 1), v2 * (size - 1)

            min_x = max(0, int(math.floor(min(x0, x1, x2))))
            max_x = min(size - 1, int(math.ceil(max(x0, x1, x2))))
            min_y = max(0, int(math.floor(min(y0, y1, y2))))
            max_y = min(size - 1, int(math.ceil(max(y0, y1, y2))))
            if min_x > max_x or min_y > max_y:
                continue

            denom = (y1 - y2) * (x0 - x2) + (x2 - x1) * (y0 - y2)
            if abs(denom) < 1e-6:
                continue
            inv_d = 1.0 / denom

            xs = np.arange(min_x, max_x + 1, dtype=np.float32)[None, :]
            ys = np.arange(min_y, max_y + 1, dtype=np.float32)[:, None]

            w0 = ((y1 - y2) * (xs - x2) + (x2 - x1) * (ys - y2)) * inv_d
            w1 = ((y2 - y0) * (xs - x2) + (x0 - x2) * (ys - y2)) * inv_d
            w2 = 1.0 - w0 - w1

            inside = (w0 >= -0.002) & (w1 >= -0.002) & (w2 >= -0.002)
            if not np.any(inside):
                continue

            va = verts[loops[i0].vertex_index]
            vb = verts[loops[i1].vertex_index]
            vc = verts[loops[i2].vertex_index]

            p0, p1, p2 = va.co, vb.co, vc.co
            n0, n1, n2 = va.normal, vb.normal, vc.normal

            w0i, w1i, w2i = w0[inside], w1[inside], w2[inside]
            iy, ix = np.where(inside)
            gy = iy + min_y
            gx = ix + min_x

            pos_map[gy, gx, 0] = w0i * p0.x + w1i * p1.x + w2i * p2.x
            pos_map[gy, gx, 1] = w0i * p0.y + w1i * p1.y + w2i * p2.y
            pos_map[gy, gx, 2] = w0i * p0.z + w1i * p1.z + w2i * p2.z

            nrm_map[gy, gx, 0] = w0i * n0.x + w1i * n1.x + w2i * n2.x
            nrm_map[gy, gx, 1] = w0i * n0.y + w1i * n1.y + w2i * n2.y
            nrm_map[gy, gx, 2] = w0i * n0.z + w1i * n1.z + w2i * n2.z
            mask[gy, gx] = True

    return pos_map, nrm_map, mask


def _remap_eyeball_uvs(eye_obj: bpy.types.Object | None, u_center: float = 0.87, v_center: float = 0.935) -> None:
    """Remap Eyeball.L/R UVs cleanly into the empty top-right corner of Skin_Face UV space.

    Projects front (-Y) pole dead-center so iris & pupil are sharp, circular, and zero-pinched!
    """
    if eye_obj is None:
        return
    mesh = eye_obj.data
    if not mesh.uv_layers:
        mesh.uv_layers.new(name="UVMap")
    uv_data = mesh.uv_layers.active.data
    verts = mesh.vertices
    cx = sum(v.co.x for v in verts) / max(1, len(verts))
    cy = sum(v.co.y for v in verts) / max(1, len(verts))
    cz = sum(v.co.z for v in verts) / max(1, len(verts))
    rad = max(0.008, max((v.co - Vector((cx, cy, cz))).length for v in verts))

    for poly in mesh.polygons:
        for li in poly.loop_indices:
            co = verts[mesh.loops[li].vertex_index].co
            dx = (co.x - cx) / rad
            dy = (co.y - cy) / rad  # -1 at front cornea pole, +1 at back of eyeball
            dz = (co.z - cz) / rad
            if dy <= 0.15:
                # Front hemisphere maps linearly onto circular eyeball patch
                u = u_center + dx * 0.095
                v = v_center + dz * 0.052
            else:
                # Back hemisphere maps to pure clean sclera border
                ang = math.atan2(dz, dx)
                u = u_center + math.cos(ang) * 0.092
                v = v_center + math.sin(ang) * 0.050
            uv_data[li].uv = (float(np.clip(u, 0.75, 0.99)), float(np.clip(v, 0.87, 0.995)))


def _bake_skin_face(
    body: bpy.types.Object,
    eye_l: bpy.types.Object | None,
    eye_r: bpy.types.Object | None,
    tex_size: int,
    role: str,
) -> bpy.types.Material:
    lm = {k: Vector(v) for k, v in json.loads(body["landmarks"]).items()}
    head_c = lm["joint-head"]
    eye_l_c = lm["joint-l-eye"]
    neck_c = lm["joint-neck"]
    knee_l = lm["joint-l-knee"]
    elbow_l = lm["joint-l-elbow"]

    # Rasterize exact 3D coordinates of Body_Base in UV space
    pos, nrm, mask = _rasterize_body_uv_geometry(body, tex_size)
    nlen = np.sqrt(np.sum(nrm * nrm, axis=-1, keepdims=True)) + 1e-6
    nrm = nrm / nlen

    X = pos[..., 0]
    Y = pos[..., 1]
    Z = pos[..., 2]
    AX = np.abs(X)

    # Multi-frequency deterministic spatial noise for organic human skin pores & melanin variation
    rng = np.random.default_rng(101 if role == "striker" else (202 if role == "defender" else 303))
    H = W = tex_size
    fine_n = rng.standard_normal((H, W)).astype(np.float32)
    # Smooth low-frequency organic mottling via box blur passes
    med_n = fine_n.copy()
    for _ in range(4):
        med_n = (med_n + np.roll(med_n, 1, 0) + np.roll(med_n, -1, 0) + np.roll(med_n, 1, 1) + np.roll(med_n, -1, 1)) * 0.2
    macro_n = med_n.copy()
    for _ in range(10):
        macro_n = (macro_n + np.roll(macro_n, 2, 0) + np.roll(macro_n, -2, 0) + np.roll(macro_n, 2, 1) + np.roll(macro_n, -2, 1)) * 0.2

    # Base athletic warm golden-bronze skin palette calibrated directly to media_1798870670406_30023425.jpg
    # Slight natural skin-tone differentiation for Defender / GK while Striker matches Hero photo 100%
    if role == "defender":
        skin_base = np.array([0.46, 0.29, 0.19], dtype=np.float32)
        skin_warm = np.array([0.54, 0.33, 0.22], dtype=np.float32)
    elif role == "goalkeeper":
        skin_base = np.array([0.68, 0.48, 0.35], dtype=np.float32)
        skin_warm = np.array([0.74, 0.51, 0.37], dtype=np.float32)
    else:
        # Exact mixed-heritage rich golden-bronze athletic tone from hero photo!
        skin_base = np.array([0.58, 0.37, 0.245], dtype=np.float32)  # rich warm bronze
        skin_warm = np.array([0.66, 0.41, 0.28], dtype=np.float32)   # natural rosy-bronze flush

    skin_cool = skin_base * np.array([0.82, 0.80, 0.78], dtype=np.float32)
    albedo = np.broadcast_to(skin_base, (H, W, 3)).copy()
    rough = np.full((H, W), 0.53, dtype=np.float32)
    height = np.zeros((H, W), dtype=np.float32)

    # Subtle organic subsurface mottling (hemoglobin + melanin)
    mottle = np.clip(macro_n * 1.4, -1.0, 1.0)
    albedo += mottle[..., None] * np.array([0.028, 0.018, 0.014], dtype=np.float32)
    albedo += np.clip(med_n * 0.6, -1.0, 1.0)[..., None] * np.array([0.012, 0.009, 0.007], dtype=np.float32)

    # Fine micro-pore heightfield
    height += fine_n * 0.08 + med_n * 0.14

    # --- Anatomical Color & Specular Zones (Face, Neck, Knees, Elbows, Hands) ---
    is_head = (Z > neck_c.z - 0.02) & mask
    is_front_face = is_head & (Y < head_c.y - 0.03)

    # 1. Cheekbone & nose-tip natural rosy warmth + subtle athletic T-zone sheen
    cheek_d = np.hypot((AX - 0.044) / 0.026, (Z - (eye_l_c.z - 0.028)) / 0.022)
    cheek_w = np.exp(-cheek_d * cheek_d) * is_front_face
    nose_d = np.hypot(AX / 0.018, (Z - 1.668) / 0.016)
    nose_w = np.exp(-nose_d * nose_d) * is_front_face
    warm_zone = np.clip(cheek_w * 0.45 + nose_w * 0.35, 0.0, 0.65)
    albedo = albedo * (1.0 - warm_zone[..., None]) + skin_warm * warm_zone[..., None]
    rough -= (cheek_w * 0.09 + nose_w * 0.14)

    # Forehead & nose bridge natural skin sheen (catches key light like the photo)
    forehead_w = np.exp(-((AX / 0.048) ** 2 + ((Z - 1.738) / 0.020) ** 2)) * is_front_face
    bridge_w = np.exp(-((AX / 0.010) ** 2 + ((Z - 1.690) / 0.022) ** 2)) * is_front_face
    rough -= (forehead_w * 0.08 + bridge_w * 0.12)

    # 2. Eye socket subtle depth AO + crisp dark upper/lower lash line!
    eye_dx = AX - abs(eye_l_c.x)
    eye_dz = Z - eye_l_c.z
    socket_w = np.exp(-((eye_dx / 0.022) ** 2 + (eye_dz / 0.015) ** 2)) * is_front_face
    albedo *= (1.0 - 0.16 * socket_w)[..., None]

    # Eyelash rim & crease right around the opening (z ≈ 1.706 ± 0.006, |x| ≈ 0.016..0.044)
    upper_lash = np.exp(-(((eye_dz - 0.0045) / 0.0028) ** 2 + (eye_dx / 0.0145) ** 2)) * is_front_face
    lower_lash = np.exp(-(((eye_dz + 0.0052) / 0.0025) ** 2 + (eye_dx / 0.0135) ** 2)) * is_front_face
    lash_col = np.array([0.08, 0.055, 0.045], dtype=np.float32)
    lash_w = np.clip(upper_lash * 0.72 + lower_lash * 0.34, 0.0, 0.78)
    albedo = albedo * (1.0 - lash_w[..., None]) + lash_col * lash_w[..., None]

    # 3. Sculpted Thick Dense Athletic Dark-Espresso Eyebrows hugging right above eye sockets!
    # Determined focused slant matching hero photo (inner z=1.7165, arch z=1.7215 at x=0.041, tail z=1.7175 at x=0.056)
    brow_u = (AX - 0.010) / 0.045
    brow_center_z = 1.7160 + 0.0056 * np.sin(np.clip(brow_u, 0.0, 1.0) * math.pi * 0.85) - 0.0022 * np.maximum(0.0, brow_u - 0.68)
    brow_half_h = 0.0054 * (1.0 - 0.40 * np.clip(brow_u, 0.0, 1.0) ** 1.5)
    in_brow_x = np.clip(1.0 - np.maximum(0.0, 0.010 - AX) / 0.0045, 0.0, 1.0) * np.clip(1.0 - np.maximum(0.0, AX - 0.054) / 0.006, 0.0, 1.0)
    brow_z_w = np.exp(-((Z - brow_center_z) / np.maximum(0.0026, brow_half_h)) ** 2)
    # Dense realistic hair fill inside brow core with fine feathered hair strokes at edges (never speckled dots!)
    brow_core = np.clip((brow_z_w - 0.25) / 0.55, 0.0, 1.0)
    brow_hair = 0.82 + 0.18 * np.sin(X * 1600.0 + Z * 950.0 + fine_n * 0.9)
    brow_w = np.clip(in_brow_x * (brow_core * 0.92 + brow_z_w * 0.35 * brow_hair), 0.0, 0.95) * is_front_face
    brow_col = np.array([0.070, 0.048, 0.036], dtype=np.float32)
    albedo = albedo * (1.0 - brow_w[..., None]) + brow_col * brow_w[..., None]
    rough = rough * (1.0 - brow_w) + 0.80 * brow_w
    height += brow_w * 0.38

    # 4. Nostril darkening & alar crease
    nostril_w = np.exp(-(((AX - 0.011) / 0.0065) ** 2 + ((Z - 1.658) / 0.0045) ** 2)) * (is_front_face & (nrm[..., 2] < -0.20))
    albedo *= (1.0 - 0.65 * nostril_w)[..., None]

    # 5. Full Realistic Two-Tone Lips locked 100% to MPFB2's exact 3D lip mesh (lower 1.620..1.631, upper 1.631..1.6425)
    lip_x_t = np.clip(AX / 0.0250, 0.0, 1.25)
    mouth_mid_z = 1.6312 - 0.0014 * (lip_x_t ** 2)
    upper_lip_h = 0.0095 * np.maximum(0.0, 1.0 - lip_x_t ** 1.7) * (1.0 + 0.15 * np.cos((AX / 0.006) * math.pi))
    lower_lip_h = 0.0108 * np.maximum(0.0, 1.0 - lip_x_t ** 1.6)
    is_upper_lip = (Z >= mouth_mid_z) & (Z <= mouth_mid_z + upper_lip_h + 0.0025) & (AX < 0.027) & is_front_face
    is_lower_lip = (Z < mouth_mid_z) & (Z >= mouth_mid_z - lower_lip_h - 0.0025) & (AX < 0.027) & is_front_face

    u_lip_w = np.clip(1.0 - np.maximum(0.0, (Z - mouth_mid_z) - upper_lip_h * 0.72) / 0.0032, 0.0, 1.0) * is_upper_lip
    l_lip_w = np.clip(1.0 - np.maximum(0.0, (mouth_mid_z - Z) - lower_lip_h * 0.72) / 0.0032, 0.0, 1.0) * is_lower_lip
    lip_corner_fade = np.clip(1.0 - (lip_x_t ** 2.5), 0.0, 1.0)
    u_lip_w *= lip_corner_fade
    l_lip_w *= lip_corner_fade

    upper_lip_col = np.array([0.36, 0.19, 0.165], dtype=np.float32)  # deeper natural brownish-mauve upper lip
    lower_lip_col = np.array([0.48, 0.27, 0.23], dtype=np.float32)   # warmer natural rosy-terracotta lower lip
    albedo = albedo * (1.0 - u_lip_w[..., None] * 0.76) + upper_lip_col * (u_lip_w[..., None] * 0.76)
    albedo = albedo * (1.0 - l_lip_w[..., None] * 0.70) + lower_lip_col * (l_lip_w[..., None] * 0.70)

    # Crisp dark lip parting shadow directly along exact 3D lip crease
    part_w = np.exp(-((Z - mouth_mid_z) / 0.0018) ** 2) * lip_corner_fade * is_front_face
    albedo *= (1.0 - 0.56 * part_w)[..., None]

    # Subtle natural lip satin sheen (never wet white streak)
    lip_any = np.clip(u_lip_w + l_lip_w, 0.0, 1.0)
    rough = rough * (1.0 - lip_any) + 0.42 * lip_any
    height += lip_any * 0.12 * np.sin(X * 1900.0)

    # 6. Subtle Athletic Chin / Jawline Five-O'Clock Shadow & Neck/Clavicle Shading
    chin_shadow = np.exp(-((AX / 0.036) ** 2 + ((Z - 1.608) / 0.018) ** 2)) * is_front_face
    stubble_tex = 0.5 + 0.5 * np.clip(fine_n, -1.0, 1.0)
    albedo *= (1.0 - 0.095 * chin_shadow * stubble_tex)[..., None]

    # Ear inner concha & under-jaw soft ambient occlusion
    under_jaw = np.clip((-nrm[..., 2] - 0.25) / 0.65, 0.0, 1.0) * ((Z > neck_c.z - 0.02) & (Z < 1.63) & mask)
    albedo *= (1.0 - 0.16 * under_jaw)[..., None]

    # 7. RAZOR-CLEAN BARBERSHOP HIGH SKIN FADE (locked 100% to hair_cards._hairline_z_at_azimuth!)
    az = np.arctan2(X, -(Y - (head_c.y - 0.008)))
    cos_a = np.cos(az)
    sin2_a = np.sin(az) ** 2
    t_back = 0.5 * (1.0 - cos_a)
    fade_top_z = (
        (head_c.z + 0.088) * (1.0 - np.power(np.maximum(0.0, t_back), 1.35))
        + (head_c.z + 0.056) * np.power(np.maximum(0.0, t_back), 1.35)
        + 0.016 * sin2_a * (0.45 + 0.55 * np.maximum(0.0, cos_a))
    )
    # Strong authentic dark buzz-cut fade across temples, sides above ears, and back nape!
    is_side_or_back = np.clip((-cos_a + 0.62) / 0.42, 0.0, 1.0)
    dist_below_line = fade_top_z - Z
    # Rich visible 4.5cm graduated skin fade tapering smoothly from dark roots down to shaved skin above ears
    fade_grad = np.clip(1.0 - dist_below_line / 0.048, 0.0, 1.0) * is_side_or_back
    # Crisp barbershop temple sideburn taper (vertical band right in front of ears: y in [-0.11..-0.075], z in [1.69..1.75])
    temple_sideburn = (
        np.exp(-(((Y + 0.095) / 0.014) ** 2))
        * np.clip((Z - 1.692) / 0.025, 0.0, 1.0)
        * (AX > 0.062)
        * (Z < fade_top_z + 0.005)
        * 0.52
    )
    under_hair = np.clip((Z - (fade_top_z - 0.004)) / 0.007, 0.0, 1.0)
    follicle = 0.78 + 0.22 * np.clip(fine_n * 0.70 + 0.5, 0.0, 1.0)
    fade_strength = np.maximum(under_hair, np.maximum(np.power(fade_grad, 1.25) * 0.90, temple_sideburn) * follicle) * is_head
    fade_col = np.array([0.085, 0.062, 0.048], dtype=np.float32)  # rich dark espresso barbershop fade!
    albedo = albedo * (1.0 - fade_strength[..., None]) + fade_col * fade_strength[..., None]
    rough = rough * (1.0 - fade_strength) + 0.78 * fade_strength
    height += fade_strength * fine_n * 0.24

    # 8. Athletic Body Sheen & Subtle Muscle/Knee/Forearm Shading
    # Subtle athletic moisture sheen on shoulders, clavicles, forearms, quads & knees
    knee_m = (np.abs(Z - knee_l.z) < 0.065) & (Y < 0.0) & mask
    arm_m = (AX > 0.24) & (Z > 0.95) & (Z < 1.48) & mask
    thigh_m = (Z > knee_l.z + 0.04) & (Z < knee_l.z + 0.16) & mask
    rough = np.where(knee_m | thigh_m, np.minimum(rough, 0.43), rough)
    rough = np.where(arm_m, np.minimum(rough, 0.46), rough)
    # Slightly warmer knee/knuckle vascular tint
    albedo = np.where(knee_m[..., None], albedo * 0.93 + skin_warm * 0.07, albedo)
    # Subtle inner-elbow / behind-knee crease shading
    elbow_back = np.exp(-((Z - elbow_l.z) / 0.04) ** 2) * ((AX > 0.30) & (Y > elbow_l.y) & mask)
    albedo *= (1.0 - 0.09 * elbow_back)[..., None]

    # Dilate Body_Base UV islands cleanly before painting the top-right Eyeball corner!
    albedo = _dilate_mask(albedo, mask, iters=8)
    rough = _dilate_mask(rough, mask, iters=8)
    height = _dilate_mask(height, mask, iters=8)

    # 9. Paint Photorealistic Corneal Eyeball into Empty Top-Right Corner (u: 0.75..0.99, v: 0.87..0.995)
    _remap_eyeball_uvs(eye_l, u_center=0.87, v_center=0.935)
    _remap_eyeball_uvs(eye_r, u_center=0.87, v_center=0.935)

    us = (np.arange(W, dtype=np.float32) + 0.5) / W
    vs = (np.arange(H, dtype=np.float32) + 0.5) / H
    UU, VV = np.meshgrid(us, vs)
    in_eye_box = (UU >= 0.74) & (VV >= 0.865)

    # Normalized eyeball disk coordinates (r=0 center of pupil, r=1 outer eyeball edge)
    ex = (UU - 0.87) / 0.095
    ez = (VV - 0.935) / 0.052
    er = np.hypot(ex, ez)
    eang = np.arctan2(ez, ex)

    # Realistic warm white sclera with soft vascular periphery
    sclera = np.array([0.88, 0.85, 0.81], dtype=np.float32) * (1.0 - 0.10 * np.clip((er - 0.45) / 0.55, 0.0, 1.0))[..., None]
    sclera[..., 0] += 0.03 * np.clip((er - 0.58) / 0.42, 0.0, 1.0)  # natural pink outer corner tint

    # Crisp dark limbal ring + deep espresso-brown iris + jet-black pupil matching reference photo!
    iris_r = 0.43
    pupil_r = 0.19
    fibers = 0.5 + 0.5 * np.sin(eang * 34.0 + np.sin(er * 28.0) * 1.6) * np.cos(eang * 19.0 - er * 14.0)
    iris_col = (
        np.array([0.135, 0.072, 0.038], dtype=np.float32)
        + fibers[..., None] * np.array([0.095, 0.052, 0.024], dtype=np.float32)
    )
    # Dark outer limbal ring around iris perimeter
    limbus = np.exp(-((er - iris_r) / 0.038) ** 2)
    iris_col = iris_col * (1.0 - 0.68 * limbus[..., None])

    eye_rgb = sclera.copy()
    is_iris = er <= iris_r + 0.025
    iris_blend = np.clip((iris_r + 0.025 - er) / 0.035, 0.0, 1.0)
    eye_rgb = eye_rgb * (1.0 - iris_blend[..., None]) + iris_col * iris_blend[..., None]

    pupil_blend = np.clip((pupil_r + 0.015 - er) / 0.025, 0.0, 1.0)
    eye_rgb = eye_rgb * (1.0 - pupil_blend[..., None]) + np.array([0.025, 0.020, 0.018], dtype=np.float32) * pupil_blend[..., None]

    albedo = np.where(in_eye_box[..., None], eye_rgb, albedo)
    # Wet corneal specular gloss (`roughness = 0.06`) gives lifelike arena light catchlights!
    rough = np.where(in_eye_box, 0.06, rough)
    height = np.where(in_eye_box, 0.0, height)

    # Convert albedo (currently in perceptual sRGB range) cleanly to sRGB image + Normal + Roughness
    img_col = _pack_blender_image(f"Skin_Face_Albedo_{role}", np.clip(albedo, 0.0, 1.0), colorspace="sRGB")
    img_nrm = _pack_blender_image(f"Skin_Face_Normal_{role}", _downsample_2x(_height_to_opengl_normal(height, strength=1.15)), colorspace="Non-Color")
    rgh_rgb = np.repeat(np.clip(rough, 0.05, 0.96)[..., None], 3, axis=-1)
    img_rgh = _pack_blender_image(f"Skin_Face_Rough_{role}", _downsample_2x(rgh_rgb), colorspace="Non-Color")

    mat = _make_pbr_material(
        "Skin_Face",
        img_col,
        img_nrm,
        img_rgh,
        normal_strength=0.45,
        specular_ior=0.48,
        cull_backfaces=True,
    )
    _assign_material(body, mat)
    _assign_material(eye_l, mat)
    _assign_material(eye_r, mat)
    return mat


# ---------------------------------------------------------------------------
# 2. Volta_Kit PBR Baking (Projected Flat-Lay Jersey + Shorts + Sleeve + Socks)
# ---------------------------------------------------------------------------

def _draw_athletic_digit(
    img: np.ndarray,
    rough: np.ndarray,
    height: np.ndarray,
    digit_str: str,
    cx: float,
    cy: float,
    box_w: float,
    box_h: float,
    fill_rgb: tuple[float, float, float],
    outline_rgb: tuple[float, float, float],
) -> None:
    """Stamp crisp bold athletic varsity jersey numbers (e.g. '4', '1', '10') with neon outline."""
    H, W = img.shape[:2]
    us = (np.arange(W, dtype=np.float32) + 0.5) / W
    vs = (np.arange(H, dtype=np.float32) + 0.5) / H
    UU, VV = np.meshgrid(us, vs)

    # Crisp 7-segment / blocky athletic jersey strokes in local [0..1] x [0..1] box per char
    n_ch = len(digit_str)
    char_w = box_w / max(1, n_ch)
    gap = char_w * 0.14 if n_ch > 1 else 0.0

    def _dist_seg(px, py, ax, ay, bx, by):
        dx, dy = bx - ax, by - ay
        l2 = dx * dx + dy * dy + 1e-8
        t = np.clip(((px - ax) * dx + (py - ay) * dy) / l2, 0.0, 1.0)
        return np.hypot(px - (ax + t * dx), py - (ay + t * dy))

    GLYPHS: dict[str, list[tuple[float, float, float, float]]] = {
        "1": [(0.54, 0.12, 0.54, 0.88), (0.32, 0.72, 0.54, 0.88), (0.32, 0.12, 0.76, 0.12)],
        "0": [(0.24, 0.14, 0.76, 0.14), (0.24, 0.86, 0.76, 0.86), (0.24, 0.14, 0.24, 0.86), (0.76, 0.14, 0.76, 0.86)],
        "4": [(0.68, 0.12, 0.68, 0.88), (0.20, 0.42, 0.82, 0.42), (0.20, 0.42, 0.62, 0.88)],
        "7": [(0.22, 0.86, 0.78, 0.86), (0.78, 0.86, 0.40, 0.12)],
        "9": [(0.24, 0.86, 0.76, 0.86), (0.24, 0.50, 0.76, 0.50), (0.24, 0.50, 0.24, 0.86), (0.76, 0.14, 0.76, 0.86), (0.26, 0.14, 0.76, 0.14)],
    }

    min_d = np.full((H, W), 99.0, dtype=np.float32)
    for idx, ch in enumerate(digit_str):
        segs = GLYPHS.get(ch, GLYPHS["0"])
        x0 = cx - box_w * 0.5 + idx * char_w + gap * 0.5
        cw = char_w - gap
        lx = (UU - x0) / max(1e-4, cw)
        ly = (VV - (cy - box_h * 0.5)) / max(1e-4, box_h)
        in_cell = (lx >= -0.2) & (lx <= 1.2) & (ly >= -0.2) & (ly <= 1.2)
        if not np.any(in_cell):
            continue
        for ax, ay, bx, by in segs:
            d = _dist_seg(lx, ly, ax, ay, bx, by)
            min_d = np.minimum(min_d, np.where(in_cell, d, 99.0))

    fill_m = min_d < 0.095
    out_m = (min_d >= 0.095) & (min_d < 0.145)
    img[out_m] = outline_rgb
    img[fill_m] = fill_rgb
    rough[fill_m | out_m] = 0.42
    height[fill_m | out_m] += 0.45


def _repack_volta_kit_uvs(parts: dict[str, bpy.types.Object], body: bpy.types.Object) -> None:
    """Repack Jersey, Shorts, Sock.L/R, ArmSleeve.R & Wristband.L cleanly into 1 non-overlapping Volta_Kit atlas.

    Atlas Layout (v=0 bottom -> v=1 top):
      - Jersey Torso Front: u in [0.00..0.48], v in [0.44..0.95] (mapped to volta_jersey_flat.jpg FRONT!)
      - Jersey Torso Back:  u in [0.50..0.98], v in [0.44..0.95] (mapped to volta_jersey_flat.jpg BACK!)
      - Jersey Rib Collar:  u in [0.05..0.95], v in [0.96..0.995]
      - Jersey Left Sleeve: u in [0.02..0.14], v in [0.76..0.92] (Wait: give Left Outer Sleeve its own clean patch in [0.76..0.99, 0.20..0.42]? No — better: put Sleeve.L/R on upper outer corners or keep sleeve seamlessly projected + clean number overlay!)
      - Shorts Left Leg:    u in [0.00..0.24], v in [0.00..0.42] (with hexagonal VOLTA thigh crest!)
      - Shorts Right Leg:   u in [0.25..0.49], v in [0.00..0.42] (with sharp cyan chevron flash!)
      - Socks (L & R):      u in [0.51..0.74], v in [0.00..0.42] (ribbed black + cyan/violet cuff & back flash!)
      - ArmSleeve.R:        u in [0.76..0.99], v in [0.20..0.42] (matte carbon compression sleeve!)
      - Wristband.L:        u in [0.76..0.99], v in [0.00..0.18] (matte charcoal-grey wrist band!)
    """
    lm = {k: Vector(v) for k, v in json.loads(body["landmarks"]).items()}
    sh_x = abs(lm["joint-l-shoulder"].x)

    # 1. Jersey UV: exact pixel-aligned front/back + clean collar band
    jersey = parts.get("Jersey")
    if jersey is not None:
        mesh = jersey.data
        uv = mesh.uv_layers.active.data
        verts = mesh.vertices
        z_vals = [v.co.z for v in verts]
        z_min, z_max = min(z_vals), max(z_vals)
        z_span = max(0.05, z_max - z_min)
        neck_z = lm["joint-neck"].z

        l_sh, l_el = lm["joint-l-shoulder"], lm["joint-l-elbow"]
        r_sh, r_el = lm["joint-r-shoulder"], lm["joint-r-elbow"]
        for poly in mesh.polygons:
            c = poly.center
            is_back = poly.normal.y > 0.15 or (abs(poly.normal.y) <= 0.15 and c.y > 0.005)
            # Detect our joined 3D ribbed collar vertices cleanly (stored at v > 0.945 in garments.py!)
            v_orig = uv[poly.loop_indices[0]].uv[1]
            if v_orig > 0.945:
                for li in poly.loop_indices:
                    uv[li].uv = (0.50, 0.98)
                continue

            # Left outer short sleeve (x > sh_x * 0.96) -> dedicated sleeve graphics + "10" patch at [0.76..0.99, 0.205..0.415]
            #Wait: ArmSleeve.R lives at [0.76..0.99, 0.205..0.415]! Put Left & Right Jersey sleeves cleanly in upper-outer
            # margins OR remap Left Sleeve cleanly to u=[0.765..0.990], v=[0.28..0.42] and ArmSleeve.R to [0.765..0.990, 0.16..0.27]!
            if c.x > sh_x * 0.94:
                ab_l = l_el - l_sh
                l2 = ab_l.length_squared + 1e-9
                for li in poly.loop_indices:
                    co = verts[mesh.loops[li].vertex_index].co
                    t_raw = float(np.clip((co - l_sh).dot(ab_l) / l2, 0.0, 0.60))
                    axis_pt = l_sh + ab_l * t_raw
                    t_arm = t_raw / 0.60
                    # Center outer-side sleeve cleanly at su=0.50 (facing +X/+Z outward on A-pose arm!)
                    ang = math.atan2(co.y - axis_pt.y, co.z - axis_pt.z)
                    su = 0.50 + ang / math.tau
                    uv[li].uv = (0.765 + float(np.clip(su, 0.0, 1.0)) * 0.225, 0.285 + (1.0 - t_arm) * 0.132)
                continue

            if c.x < -sh_x * 0.94:
                # Right short sleeve maps cleanly across the vibrant lightning-shard shoulder edge of volta_jersey_flat.jpg!
                ab_r = r_el - r_sh
                l2 = ab_r.length_squared + 1e-9
                for li in poly.loop_indices:
                    co = verts[mesh.loops[li].vertex_index].co
                    t_arm = float(np.clip((co - r_sh).dot(ab_r) / l2, 0.0, 0.60) / 0.60)
                    u_sh = 0.08 + 0.11 * (1.0 - t_arm) if not is_back else 0.91 - 0.11 * (1.0 - t_arm)
                    v_sh = 0.68 + 0.22 * (1.0 - t_arm) + 0.04 * (co.y / 0.10)
                    uv[li].uv = (float(np.clip(u_sh, 0.04, 0.96)), float(np.clip(v_sh, 0.50, 0.92)))
                continue

            for li in poly.loop_indices:
                co = verts[mesh.loops[li].vertex_index].co
                nx = float(np.clip(co.x / (sh_x * 1.08), -0.96, 0.96))
                nz = float(np.clip((co.z - z_min) / max(0.05, (neck_z - 0.025) - z_min), 0.0, 1.0))
                if not is_back:
                    u = 0.245 + nx * 0.225  # [0.029 .. 0.461] -> exact front jersey width!
                else:
                    u = 0.745 - nx * 0.225  # [0.529 .. 0.961] -> mirrored so back "10" reads left-to-right!
                v = 0.45 + nz * 0.495       # [0.45 .. 0.945]
                uv[li].uv = (u, v)

    # 2. Shorts UV: separate Left leg (with Volta shield badge) vs Right leg cleanly!
    shorts = parts.get("Shorts")
    if shorts is not None:
        mesh = shorts.data
        uv = mesh.uv_layers.active.data
        verts = mesh.vertices
        for poly in mesh.polygons:
            is_left = poly.center.x >= 0.0
            u0, u1 = (0.005, 0.240) if is_left else (0.255, 0.490)
            for li in poly.loop_indices:
                lu, lv = uv[li].uv
                uv[li].uv = (u0 + float(np.clip(lu, 0.0, 1.0)) * (u1 - u0), 0.008 + float(np.clip(lv, 0.0, 1.0)) * 0.408)

    # 3. Socks UV -> [0.51 .. 0.74] x [0.008 .. 0.415]
    for sname in ("Sock.L", "Sock.R"):
        sock = parts.get(sname)
        if sock is None:
            continue
        uv = sock.data.uv_layers.active.data
        for poly in sock.data.polygons:
            for li in poly.loop_indices:
                lu, lv = uv[li].uv
                uv[li].uv = (0.515 + float(np.clip(lu, 0.0, 1.0)) * 0.225, 0.008 + float(np.clip(lv, 0.0, 1.0)) * 0.408)

    # 4. ArmSleeve.R -> [0.765 .. 0.990] x [0.140 .. 0.265]
    sleeve = parts.get("ArmSleeve.R")
    if sleeve is not None:
        uv = sleeve.data.uv_layers.active.data
        for poly in sleeve.data.polygons:
            for li in poly.loop_indices:
                lu, lv = uv[li].uv
                uv[li].uv = (0.765 + float(np.clip(lu, 0.0, 1.0)) * 0.225, 0.140 + float(np.clip(lv, 0.0, 1.0)) * 0.125)

    # 5. Wristband.L -> [0.765 .. 0.990] x [0.008 .. 0.125]
    wb = parts.get("Wristband.L")
    if wb is not None:
        uv = wb.data.uv_layers.active.data
        for poly in wb.data.polygons:
            for li in poly.loop_indices:
                lu, lv = uv[li].uv
                uv[li].uv = (0.765 + float(np.clip(lu, 0.0, 1.0)) * 0.225, 0.008 + float(np.clip(lv, 0.0, 1.0)) * 0.115)


def _bake_volta_kit(
    parts: dict[str, bpy.types.Object],
    body: bpy.types.Object,
    preset: dict[str, Any],
    tex_size: int,
) -> bpy.types.Material:
    _repack_volta_kit_uvs(parts, body)
    role = str(preset.get("role", "striker"))
    number = int(preset.get("number", 10))
    is_gk = role == "goalkeeper"

    H = W = tex_size
    albedo = np.full((H, W, 3), 0.085, dtype=np.float32)  # rich matte carbon black (#16171c)
    albedo[..., 0] = 0.080
    albedo[..., 1] = 0.084
    albedo[..., 2] = 0.102
    rough = np.full((H, W), 0.80, dtype=np.float32)
    height = np.zeros((H, W), dtype=np.float32)

    us = (np.arange(W, dtype=np.float32) + 0.5) / W
    vs = (np.arange(H, dtype=np.float32) + 0.5) / H
    UU, VV = np.meshgrid(us, vs)

    # Accent palette (Home Outfield: Electric Cyan / Deep Violet / Hot Magenta; GK: Neon Emerald / Volt Lime / Deep Forest)
    if is_gk:
        c_cyan = np.array([0.16, 0.88, 0.45], dtype=np.float32)
        c_violet = np.array([0.08, 0.46, 0.26], dtype=np.float32)
        c_magenta = np.array([0.65, 0.96, 0.20], dtype=np.float32)
    else:
        c_cyan = np.array([0.16, 0.82, 0.92], dtype=np.float32)
        c_violet = np.array([0.46, 0.22, 0.78], dtype=np.float32)
        c_magenta = np.array([0.88, 0.16, 0.55], dtype=np.float32)

    # --- A. JERSEY REGION (v: 0.44 .. 0.96): Direct High-Res Projection from volta_jersey_flat.jpg! ---
    j_src = _load_image_srgb(JERSEY_FLAT_PATH)
    # Exact detected flat-lay garment boxes:
    # FRONT: x in [0.091..0.455], y in [0.044..0.955]
    # BACK:  x in [0.544..0.909], y in [0.044..0.955]
    in_j_front = (VV >= 0.44) & (VV <= 0.96) & (UU < 0.50)
    in_j_back = (VV >= 0.44) & (VV <= 0.96) & (UU >= 0.50)

    # Map Front atlas u in [0.02..0.47] -> flat-lay x in [0.095..0.452]
    src_u_f = 0.095 + np.clip((UU - 0.020) / 0.450, 0.0, 1.0) * (0.452 - 0.095)
    src_v_j = 0.048 + np.clip((VV - 0.448) / 0.502, 0.0, 1.0) * (0.946 - 0.048)
    front_px = _bilinear_sample(j_src, src_u_f, src_v_j)

    # Map Back atlas u in [0.52..0.97] -> flat-lay x in [0.548..0.905]
    src_u_b = 0.548 + np.clip((UU - 0.520) / 0.450, 0.0, 1.0) * (0.905 - 0.548)
    back_px = _bilinear_sample(j_src, src_u_b, src_v_j)

    j_px = np.where(in_j_back[..., None], back_px, front_px)

    if is_gk:
        # Recolor electric cyan/violet/magenta shards cleanly to Emerald / Volt-Lime for Goalkeeper!
        # Preserve luminance & dark carbon black mesh untouched while shifting colorful ink to GK emerald/lime
        sat = np.max(j_px, axis=-1) - np.min(j_px, axis=-1)
        is_ink = np.clip((sat - 0.08) / 0.18, 0.0, 1.0)
        # Swap red/blue channels cleanly into emerald/lime green while keeping white "10" crisp white
        gk_px = np.stack([
            j_px[..., 0] * 0.28 + j_px[..., 1] * 0.22,
            np.minimum(1.0, j_px[..., 1] * 0.72 + j_px[..., 2] * 0.48 + j_px[..., 0] * 0.25),
            j_px[..., 2] * 0.34 + j_px[..., 1] * 0.16,
        ], axis=-1)
        j_px = j_px * (1.0 - is_ink[..., None]) + gk_px * is_ink[..., None]

    in_jersey = in_j_front | in_j_back
    albedo = np.where(in_jersey[..., None], j_px, albedo)

    # If number != 10 (e.g., Defender #4 or Goalkeeper #1), cleanly replace the baked back "10"
    if number != 10:
        back_num_box = (UU >= 0.65) & (UU <= 0.84) & (VV >= 0.63) & (VV <= 0.83)
        # Fill with clean carbon micro-mesh matching the surrounding upper back
        albedo[back_num_box] = np.array([0.095, 0.100, 0.125], dtype=np.float32)
        _draw_athletic_digit(
            albedo, rough, height,
            str(number),
            cx=0.745, cy=0.735, box_w=0.14, box_h=0.17,
            fill_rgb=(0.94, 0.96, 0.98),
            outline_rgb=tuple(c_cyan.tolist()),
        )

    # Jersey PBR micro-hex breathable mesh normal + satin ink roughness contrast!
    hex_u = np.sin(UU * 420.0) * np.sin(VV * 420.0) + 0.5 * np.sin((UU + VV) * 420.0)
    height = np.where(in_jersey, height + hex_u * 0.12, height)
    # Ink print areas are slightly smoother/more satin (0.48) than matte black breathable mesh (0.80)
    j_sat = np.max(albedo, axis=-1) - np.min(albedo, axis=-1)
    j_lum = np.mean(albedo, axis=-1)
    is_print = np.clip((j_sat * 2.4 + np.maximum(0.0, j_lum - 0.35) * 1.6), 0.0, 1.0)
    rough = np.where(in_jersey, 0.82 - 0.34 * is_print, rough)
    # Raised embroidered VOLTA left-chest shield relief (front left chest: u in [0.32..0.40], v in [0.74..0.84])
    crest_d = np.hypot((UU - 0.355) / 0.036, (VV - 0.785) / 0.044)
    crest_h = np.clip(1.0 - crest_d, 0.0, 1.0)
    height += crest_h * 0.70

    # Ribbed matte carbon V-neck collar strip (v > 0.955)
    in_collar = VV > 0.955
    collar_rib = np.sin(UU * 640.0) * 0.25
    albedo = np.where(in_collar[..., None], np.array([0.078, 0.082, 0.098], dtype=np.float32), albedo)
    height = np.where(in_collar, collar_rib, height)
    rough = np.where(in_collar, 0.86, rough)

    # --- B. SHORTS REGION (u: 0.00..0.50, v: 0.00..0.425): Carbon Black + Cyan/Violet Double-Chevron + Left-Thigh Crest! ---
    in_shorts = (UU < 0.50) & (VV < 0.43)
    # Local coords per leg: Left leg u=[0..0.245], Right leg u=[0.25..0.495]; outer thigh is centered at lu=0.5!
    is_left_leg = UU < 0.25
    s_lu = np.where(is_left_leg, (UU - 0.005) / 0.235, (UU - 0.255) / 0.235)
    s_lv = (VV - 0.008) / 0.408  # 0 at bottom leg hem -> 1 at waistband
    s_outer = np.abs(s_lu - 0.50)  # 0 = dead center of outer thigh!

    # Matte carbon-black performance woven shorts base (subtle micro-weave, zero coarse moire stripes!)
    twill = np.sin((UU * 920.0 + VV * 920.0)) * 0.03
    shorts_col = np.broadcast_to(np.array([0.072, 0.074, 0.088], dtype=np.float32), (H, W, 3)).copy()
    shorts_rgh = np.full((H, W), 0.78, dtype=np.float32)

    # Bottom hem double-trim: crisp electric-cyan band (s_lv: 0..0.045) + violet inner trim (0.045..0.082)
    hem_cyan = (s_lv >= 0.0) & (s_lv < 0.048)
    hem_violet = (s_lv >= 0.048) & (s_lv < 0.085)

    # Geometric outer-thigh double-chevron "<" rising from hem up to s_lv=0.56 along outer thigh
    chev_y = 0.56 - s_outer * 1.95
    chev_band_c = (np.abs(s_lv - chev_y) < 0.022) & (s_outer < 0.28) & (s_lv > 0.04)
    chev_band_v = (np.abs(s_lv - (chev_y + 0.028)) < 0.020) & (s_outer < 0.30) & (s_lv > 0.04)
    chev_fill = (s_lv < chev_y) & (s_lv > 0.08) & (s_outer < 0.25)

    shorts_col = np.where(chev_fill[..., None], np.array([0.105, 0.105, 0.145], dtype=np.float32), shorts_col)
    shorts_col = np.where((hem_violet | chev_band_v)[..., None], c_violet, shorts_col)
    shorts_col = np.where((hem_cyan | chev_band_c)[..., None], c_cyan, shorts_col)
    shorts_rgh = np.where(hem_cyan | hem_violet | chev_band_c | chev_band_v, 0.48, shorts_rgh)

    # Left outer thigh REAL embroidered VOLTA crest cropped straight from volta_jersey_flat.jpg!
    # In volta_jersey_flat.jpg, the crisp embroidered VOLTA chest shield sits at x=[0.312..0.378], y=[0.615..0.735]!
    bx = (s_lu - 0.45) / 0.092
    by = (s_lv - 0.24) / 0.125
    hex_d = np.maximum(np.abs(bx) * 0.90, np.abs(bx) * 0.46 + np.abs(by) * 0.88)
    in_badge = is_left_leg & (hex_d < 1.0) & in_shorts
    src_bu = 0.314 + np.clip((bx + 1.0) * 0.5, 0.0, 1.0) * (0.375 - 0.314)
    src_bv = 0.618 + np.clip((by + 1.0) * 0.5, 0.0, 1.0) * (0.732 - 0.618)
    badge_px = _bilinear_sample(j_src, src_bu, src_bv)
    if is_gk:
        badge_px = np.stack([badge_px[..., 0] * 0.35, np.minimum(1.0, badge_px[..., 1] * 0.8 + badge_px[..., 2] * 0.4), badge_px[..., 2] * 0.35], axis=-1)
    shorts_col = np.where(in_badge[..., None], badge_px, shorts_col)

    albedo = np.where(in_shorts[..., None], shorts_col, albedo)
    rough = np.where(in_shorts, shorts_rgh, rough)
    height = np.where(in_shorts, twill + np.where(in_badge, 0.50, 0.0), height)

    # --- C. MID-CALF RIBBED CREW SOCKS (u: 0.51..0.745, v: 0.00..0.43) ---
    in_socks = (UU >= 0.505) & (UU < 0.75) & (VV < 0.43)
    k_lu = (UU - 0.515) / 0.225
    k_lv = (VV - 0.008) / 0.408
    sock_col = np.broadcast_to(np.array([0.070, 0.072, 0.086], dtype=np.float32), (H, W, 3)).copy()
    sock_cyan = (k_lv > 0.84) & (k_lv < 0.895)
    sock_violet = (k_lv > 0.75) & (k_lv <= 0.84)
    back_u_d = np.abs(k_lu - 0.75)
    sock_v_flash = (k_lv > 0.48) & (k_lv < 0.72) & (back_u_d < (k_lv - 0.46) * 0.42)
    sock_c_flash = (k_lv > 0.36) & (k_lv < 0.52) & (np.abs(back_u_d - (k_lv - 0.34) * 0.38) < 0.028)

    sock_col = np.where((sock_violet | sock_v_flash)[..., None], c_violet * 0.82, sock_col)
    sock_col = np.where((sock_cyan | sock_c_flash)[..., None], c_cyan, sock_col)

    sock_rib = np.sin(UU * 760.0) * 0.16
    albedo = np.where(in_socks[..., None], sock_col, albedo)
    rough = np.where(in_socks, 0.88, rough)
    height = np.where(in_socks, sock_rib, height)

    # --- D. LEFT SHORT SLEEVE WITH LIGHTNING SHARDS + CRISP SLEEVE NUMBER "10"/"4"/"1" (u: 0.755..1.0, v: 0.28..0.425) ---
    in_lsleeve = (UU >= 0.755) & (VV >= 0.280) & (VV < 0.428)
    sl_u = np.clip((UU - 0.765) / 0.225, 0.0, 1.0)
    sl_v = np.clip((VV - 0.285) / 0.132, 0.0, 1.0)
    # Sample rich violet/cyan lightning shards from upper shoulder of volta_jersey_flat.jpg + black cuff trim!
    sl_src_u = 0.33 + sl_u * 0.11
    sl_src_v = 0.56 + sl_v * 0.32
    sl_px = _bilinear_sample(j_src, sl_src_u, sl_src_v)
    if is_gk:
        sl_sat = np.max(sl_px, axis=-1) - np.min(sl_px, axis=-1)
        sl_ink = np.clip((sl_sat - 0.08) / 0.18, 0.0, 1.0)
        sl_gk = np.stack([sl_px[..., 0] * 0.28, np.minimum(1.0, sl_px[..., 1] * 0.72 + sl_px[..., 2] * 0.48), sl_px[..., 2] * 0.34], axis=-1)
        sl_px = sl_px * (1.0 - sl_ink[..., None]) + sl_gk * sl_ink[..., None]
    # Dark black cuff trim along sleeve hem (sl_v < 0.14)
    sl_px = np.where((sl_v < 0.14)[..., None], np.array([0.075, 0.078, 0.095], dtype=np.float32), sl_px)
    albedo = np.where(in_lsleeve[..., None], sl_px, albedo)
    rough = np.where(in_lsleeve, 0.72, rough)
    height = np.where(in_lsleeve, hex_u * 0.10, height)
    # Stamp crisp white-with-cyan-outline jersey number right on outer left sleeve (matching hero photo!)
    _draw_athletic_digit(
        albedo, rough, height,
        str(number),
        cx=0.878, cy=0.352, box_w=0.078, box_h=0.072,
        fill_rgb=(0.94, 0.97, 1.00),
        outline_rgb=tuple(c_cyan.tolist()),
    )

    # --- E. RIGHT COMPRESSION ARM SLEEVE (u: 0.755..1.0, v: 0.135..0.275) ---
    in_sleeve = (UU >= 0.755) & (VV >= 0.135) & (VV < 0.275)
    sleeve_col = np.array([0.085, 0.088, 0.106], dtype=np.float32)
    albedo = np.where(in_sleeve[..., None], sleeve_col, albedo)
    rough = np.where(in_sleeve, 0.62, rough)
    height = np.where(in_sleeve, np.sin(VV * 620.0) * 0.04, height)

    # --- F. LEFT WRIST BAND (u: 0.755..1.0, v: 0.00..0.130) ---
    in_wb = (UU >= 0.755) & (VV < 0.130)
    wb_col = np.array([0.21, 0.22, 0.25], dtype=np.float32)
    albedo = np.where(in_wb[..., None], wb_col, albedo)
    rough = np.where(in_wb, 0.86, rough)
    height = np.where(in_wb, np.sin(VV * 540.0) * 0.16, height)

    img_col = _pack_blender_image(f"Volta_Kit_Albedo_{role}", np.clip(albedo, 0.0, 1.0), colorspace="sRGB")
    img_nrm = _pack_blender_image(f"Volta_Kit_Normal_{role}", _downsample_2x(_height_to_opengl_normal(height, strength=1.55)), colorspace="Non-Color")
    rgh_rgb = np.repeat(np.clip(rough, 0.25, 0.96)[..., None], 3, axis=-1)
    img_rgh = _pack_blender_image(f"Volta_Kit_Rough_{role}", _downsample_2x(rgh_rgb), colorspace="Non-Color")

    mat = _make_pbr_material(
        "Volta_Kit",
        img_col,
        img_nrm,
        img_rgh,
        normal_strength=0.65,
        specular_ior=0.42,
        cull_backfaces=True,
    )
    for k in ("Jersey", "Shorts", "ArmSleeve.R", "Wristband.L", "Sock.L", "Sock.R"):
        _assign_material(parts.get(k), mat)
    return mat


# ---------------------------------------------------------------------------
# 3. Futsal_Shoes PBR Baking (Gum Sole, White EVA Heel, Violet-Charcoal Upper, Cyan Laces, GK Gloves)
# ---------------------------------------------------------------------------

def _repack_footwear_uvs(parts: dict[str, bpy.types.Object]) -> None:
    # Shoe.L/R -> [0.005 .. 0.685] x [0.005 .. 0.995]
    for sname in ("Shoe.L", "Shoe.R"):
        obj = parts.get(sname)
        if obj is None:
            continue
        uv = obj.data.uv_layers.active.data
        for poly in obj.data.polygons:
            for li in poly.loop_indices:
                lu, lv = uv[li].uv
                uv[li].uv = (0.005 + float(np.clip(lu, 0.0, 1.0)) * 0.680, 0.005 + float(np.clip(lv, 0.0, 1.0)) * 0.990)

    # Lace.L/R -> [0.715 .. 0.990] x [0.520 .. 0.990]
    for lname in ("Lace.L", "Lace.R"):
        obj = parts.get(lname)
        if obj is None:
            continue
        uv = obj.data.uv_layers.active.data
        for poly in obj.data.polygons:
            for li in poly.loop_indices:
                lu, lv = uv[li].uv
                uv[li].uv = (0.715 + float(np.clip(lu, 0.0, 1.0)) * 0.275, 0.520 + float(np.clip(lv, 0.0, 1.0)) * 0.470)

    # Glove.L/R -> [0.715 .. 0.990] x [0.010 .. 0.485]
    for gname in ("Glove.L", "Glove.R"):
        obj = parts.get(gname)
        if obj is None:
            continue
        if not obj.data.uv_layers:
            obj.data.uv_layers.new(name="UVMap")
        uv = obj.data.uv_layers.active.data
        for poly in obj.data.polygons:
            for li in poly.loop_indices:
                lu, lv = uv[li].uv
                uv[li].uv = (0.715 + float(np.clip(lu, 0.0, 1.0)) * 0.275, 0.010 + float(np.clip(lv, 0.0, 1.0)) * 0.475)


def _bake_futsal_shoes(
    parts: dict[str, bpy.types.Object],
    preset: dict[str, Any],
    tex_size: int,
) -> bpy.types.Material:
    _repack_footwear_uvs(parts)
    role = str(preset.get("role", "striker"))
    H = W = max(512, tex_size // 2)

    albedo = np.zeros((H, W, 3), dtype=np.float32)
    rough = np.full((H, W), 0.62, dtype=np.float32)
    height = np.zeros((H, W), dtype=np.float32)

    us = (np.arange(W, dtype=np.float32) + 0.5) / W
    vs = (np.arange(H, dtype=np.float32) + 0.5) / H
    UU, VV = np.meshgrid(us, vs)

    # --- A. FUTSAL SHOE SHELL (u: 0..0.70): Gum Outsole + White EVA Heel Wedge + Charcoal-Violet Upper! ---
    in_shoe = UU < 0.70
    su = np.clip((UU - 0.005) / 0.680, 0.0, 1.0)  # 0 toe -> 1 heel
    sv = np.clip((VV - 0.005) / 0.990, 0.0, 1.0)  # 0 sole bottom -> 1 padded collar

    # Dark charcoal-violet synthetic leather + ribbed knit upper matching media_1798870670406_30023425.jpg
    upper_col = (
        np.array([0.165, 0.155, 0.215], dtype=np.float32) * (1.0 - su[..., None] * 0.35)
        + np.array([0.235, 0.185, 0.315], dtype=np.float32) * (su[..., None] * 0.35)
    )
    # Reinforced matte charcoal suede toe bumper (su < 0.24, sv < 0.56)
    toe_cap = (su < 0.25) & (sv >= 0.18) & (sv < 0.58)
    upper_col = np.where(toe_cap[..., None], np.array([0.145, 0.145, 0.170], dtype=np.float32), upper_col)

    # Diagonal knit ridges & stitched forefoot contour lines
    rib_knit = np.sin((su * 160.0 + sv * 95.0)) * 0.22 + np.sin(sv * 220.0) * 0.12
    # Subtle violet heel piping trim near collar (sv in [0.85..0.92])
    collar_pipe = (sv > 0.85) & (sv < 0.91) & (su > 0.35)
    upper_col = np.where(collar_pipe[..., None], np.array([0.42, 0.24, 0.68], dtype=np.float32), upper_col)

    # Sculpted White EVA Heel Midsole Wedge (rear 68%: su > 0.32, tapering thicker toward heel!)
    wedge_top = 0.195 + 0.125 * np.clip((su - 0.30) / 0.55, 0.0, 1.0)
    is_eva = (sv >= 0.175) & (sv < wedge_top) & (su > 0.30)

    # Caramel Gum-Rubber Cupped Outsole (sv < 0.185, wrapping slightly higher around toe bumper!)
    gum_top = 0.185 + 0.035 * np.clip((0.22 - su) / 0.22, 0.0, 1.0)
    is_gum = sv < gum_top

    shoe_col = upper_col.copy()
    shoe_rgh = np.where(toe_cap, 0.78, 0.52)
    shoe_h = rib_knit.copy()

    shoe_col = np.where(is_eva[..., None], np.array([0.91, 0.92, 0.94], dtype=np.float32), shoe_col)
    shoe_rgh = np.where(is_eva, 0.66, shoe_rgh)
    shoe_h = np.where(is_eva, 0.18, shoe_h)

    # Warm honey-caramel gum rubber with herringbone futsal traction tread!
    gum_rgb = np.array([0.58, 0.36, 0.19], dtype=np.float32)
    tread = np.sin(su * 210.0 + np.abs(sv - 0.08) * 160.0) * 0.35
    shoe_col = np.where(is_gum[..., None], gum_rgb, shoe_col)
    shoe_rgh = np.where(is_gum, 0.58, shoe_rgh)
    shoe_h = np.where(is_gum, tread, shoe_h)

    albedo = np.where(in_shoe[..., None], shoe_col, albedo)
    rough = np.where(in_shoe, shoe_rgh, rough)
    height = np.where(in_shoe, shoe_h, height)

    # --- B. VIBRANT ELECTRIC-CYAN BRAIDED SHOELACES (u >= 0.70, v >= 0.50) ---
    in_laces = (UU >= 0.70) & (VV >= 0.50)
    braid = np.sin(UU * 280.0 + VV * 280.0) * np.cos(UU * 280.0 - VV * 280.0)
    lace_col = np.array([0.11, 0.78, 0.92], dtype=np.float32) + braid[..., None] * 0.04
    albedo = np.where(in_laces[..., None], lace_col, albedo)
    rough = np.where(in_laces, 0.76, rough)
    height = np.where(in_laces, braid * 0.45, height)

    # --- C. PRO GK LATEX GLOVES (u >= 0.70, v < 0.50) ---
    in_gloves = (UU >= 0.70) & (VV < 0.50)
    gl_col = np.broadcast_to(np.array([0.92, 0.95, 0.92], dtype=np.float32), (H, W, 3)).copy()
    grip_stripe = ((VV * 16.0) % 1.0) < 0.35
    gl_col = np.where(grip_stripe[..., None], np.array([0.14, 0.85, 0.42], dtype=np.float32), gl_col)
    albedo = np.where(in_gloves[..., None], gl_col, albedo)
    rough = np.where(in_gloves, 0.44, rough)
    height = np.where(in_gloves, np.sin(VV * 180.0) * 0.35, height)

    img_col = _pack_blender_image(f"Futsal_Shoes_Albedo_{role}", np.clip(albedo, 0.0, 1.0), colorspace="sRGB")
    img_nrm = _pack_blender_image(f"Futsal_Shoes_Normal_{role}", _height_to_opengl_normal(height, strength=1.8), colorspace="Non-Color")
    rgh_rgb = np.repeat(np.clip(rough, 0.20, 0.95)[..., None], 3, axis=-1)
    img_rgh = _pack_blender_image(f"Futsal_Shoes_Rough_{role}", rgh_rgb, colorspace="Non-Color")

    mat = _make_pbr_material(
        "Futsal_Shoes",
        img_col,
        img_nrm,
        img_rgh,
        normal_strength=0.75,
        specular_ior=0.48,
        cull_backfaces=True,
    )
    for k in ("Shoe.L", "Shoe.R", "Lace.L", "Lace.R", "Glove.L", "Glove.R"):
        _assign_material(parts.get(k), mat)
    return mat


# ---------------------------------------------------------------------------
# Public Entrypoint
# ---------------------------------------------------------------------------

def bake_character_pbr(
    parts: dict[str, bpy.types.Object],
    preset: dict[str, Any],
    hair_mat: bpy.types.Material | None = None,
    tex_size: int = 1024,
) -> dict[str, bpy.types.Material]:
    """Bake & assign all 4 PBR materials (Skin_Face, Hair_Cards, Volta_Kit, Futsal_Shoes)."""
    role = str(preset.get("role", "striker"))
    body = parts["Body_Base"]
    eye_l = parts.get("Eyeball.L")
    eye_r = parts.get("Eyeball.R")

    skin_mat = _bake_skin_face(body, eye_l, eye_r, tex_size=tex_size, role=role)
    kit_mat = _bake_volta_kit(parts, body, preset=preset, tex_size=tex_size)
    shoe_mat = _bake_futsal_shoes(parts, preset=preset, tex_size=tex_size)

    if hair_mat is None:
        hair_obj = parts.get("Hair_Cards")
        if hair_obj is not None and hair_obj.data.materials:
            hair_mat = hair_obj.data.materials[0]
        else:
            img_a, img_n = hair_cards.bake_curly_hair_card_sheet(out_size=tex_size)
            hair_mat = hair_cards._build_hair_material(img_a, img_n, name="Hair_Cards")
    if parts.get("Hair_Cards") is not None:
        _assign_material(parts["Hair_Cards"], hair_mat)

    return {
        "Skin_Face": skin_mat,
        "Hair_Cards": hair_mat,
        "Volta_Kit": kit_mat,
        "Futsal_Shoes": shoe_mat,
    }
