"""Procedural high-resolution Volta Live PBR texture synthesizer using NumPy inside Blender."""

from __future__ import annotations

import math
import numpy as np
import bpy


def _rgb(hex_color: str) -> np.ndarray:
    return np.array([int(hex_color[i:i + 2], 16) / 255.0 for i in (1, 3, 5)], dtype=np.float32)


def _to_blender_image(name: str, rgb: np.ndarray) -> bpy.types.Image:
    """Upload an (H, W, 3) float32 sRGB array (row 0 = bottom, v = 0) into a packed Blender image."""
    h, w, _ = rgb.shape
    rgba = np.ones((h, w, 4), dtype=np.float32)
    rgba[:, :, :3] = np.clip(rgb, 0.0, 1.0)
    img = bpy.data.images.new(name, width=w, height=h, alpha=False)
    img.colorspace_settings.name = 'sRGB'
    img.pixels.foreach_set(rgba.ravel())
    img.pack()
    return img


def _fill_poly(canvas: np.ndarray, pts: list[tuple[float, float]], color: np.ndarray, alpha: float = 1.0) -> None:
    """Rasterize a normalized [0,1]x[0,1] polygon onto (H, W, 3) canvas using vectorized ray-casting."""
    h, w, _ = canvas.shape
    xs = [p[0] for p in pts]
    ys = [p[1] for p in pts]
    x0 = max(0, int(math.floor(min(xs) * w)) - 1)
    x1 = min(w, int(math.ceil(max(xs) * w)) + 1)
    y0 = max(0, int(math.floor(min(ys) * h)) - 1)
    y1 = min(h, int(math.ceil(max(ys) * h)) + 1)
    if x1 <= x0 or y1 <= y0:
        return
    u = (np.arange(x0, x1, dtype=np.float32) + 0.5) / w
    v = (np.arange(y0, y1, dtype=np.float32) + 0.5) / h
    uu, vv = np.meshgrid(u, v)
    inside = np.zeros_like(uu, dtype=bool)
    n = len(pts)
    for i in range(n):
        ax, ay = pts[i]
        bx, by = pts[(i + 1) % n]
        cond = ((ay > vv) != (by > vv)) & (uu < (bx - ax) * (vv - ay) / ((by - ay) + 1e-12) + ax)
        inside ^= cond
    sub = canvas[y0:y1, x0:x1]
    if alpha >= 0.999:
        sub[inside] = color
    else:
        sub[inside] = sub[inside] * (1.0 - alpha) + color * alpha


def _draw_segment(canvas: np.ndarray, p0: tuple[float, float], p1: tuple[float, float],
                  thickness: float, color: np.ndarray, alpha: float = 1.0) -> None:
    """Anti-aliased capsule segment in normalized UV coordinates."""
    h, w, _ = canvas.shape
    x0 = max(0, int((min(p0[0], p1[0]) - thickness * 1.8) * w))
    x1 = min(w, int((max(p0[0], p1[0]) + thickness * 1.8) * w) + 1)
    y0 = max(0, int((min(p0[1], p1[1]) - thickness * 1.8) * h))
    y1 = min(h, int((max(p0[1], p1[1]) + thickness * 1.8) * h) + 1)
    if x1 <= x0 or y1 <= y0:
        return
    u = (np.arange(x0, x1, dtype=np.float32) + 0.5) / w
    v = (np.arange(y0, y1, dtype=np.float32) + 0.5) / h
    uu, vv = np.meshgrid(u, v)
    dx, dy = p1[0] - p0[0], p1[1] - p0[1]
    l2 = dx * dx + dy * dy + 1e-12
    t = np.clip(((uu - p0[0]) * dx + (vv - p0[1]) * dy) / l2, 0.0, 1.0)
    dist = np.hypot(uu - (p0[0] + t * dx), vv - (p0[1] + t * dy))
    edge = max(1.2 / w, thickness * 0.28)
    mask = np.clip((thickness - dist) / edge, 0.0, 1.0) * alpha
    sub = canvas[y0:y1, x0:x1]
    sub[:] = sub * (1.0 - mask[..., None]) + color * mask[..., None]


def _draw_digits(canvas: np.ndarray, text: str, cx: float, cy: float,
                 height: float, color: np.ndarray, stroke: float, outline: np.ndarray | None = None) -> None:
    """Crisp sharp athletic football numerals (modern squared sports font)."""
    segs = {
        "a": ((-.24, .46), (.24, .46)),
        "b": ((.24, .46), (.24, .01)),
        "c": ((.24, -.01), (.24, -.46)),
        "d": ((-.24, -.46), (.24, -.46)),
        "e": ((-.24, -.01), (-.24, -.46)),
        "f": ((-.24, .46), (-.24, .01)),
        "g": ((-.24, .0), (.24, .0)),
    }
    font = {
        "0": "abcdef", "1": "bc", "2": "abged", "3": "abgcd", "4": "fgbc",
        "5": "afgcd", "6": "afgecd", "7": "abc", "8": "abcdefg", "9": "abfgcd",
    }
    spacing = height * 0.64
    for idx, ch in enumerate(text):
        ox = cx + (idx - (len(text) - 1) * 0.5) * spacing
        if ch == "1":
            # Crisp serifed athletic "1"
            p_top = (ox + 0.02 * height, cy + 0.46 * height)
            p_bot = (ox + 0.02 * height, cy - 0.46 * height)
            p_flg = (ox - 0.14 * height, cy + 0.34 * height)
            for p0, p1 in ((p_top, p_bot), (p_top, p_flg)):
                if outline is not None:
                    _draw_segment(canvas, p0, p1, stroke * 1.48, outline)
                _draw_segment(canvas, p0, p1, stroke, color)
            continue
        for key in font.get(ch, ""):
            (ax, ay), (bx, by) = segs[key]
            p0 = (ox + ax * height, cy + ay * height)
            p1 = (ox + bx * height, cy + by * height)
            if outline is not None:
                _draw_segment(canvas, p0, p1, stroke * 1.48, outline)
            _draw_segment(canvas, p0, p1, stroke, color)


def make_volta_jersey_image(number: int, is_keeper: bool = False) -> bpy.types.Image:
    """
    Generate 512x512 Volta Live street jersey texture matching the reference photo.
    UV convention:
      u in [0.00, 0.50]: front torso (0.25 = exact center front chest)
      u in [0.50, 1.00]: back torso (0.75 = exact center back)
      v in [0.00, 0.78]: torso hem (0.0) -> shoulder (0.78)
      v in [0.78, 1.00]: sleeves (left sleeve has number printed around u=0.25, v=0.89)
    """
    w = h = 512
    img = np.zeros((h, w, 3), dtype=np.float32)
    yy, xx = np.mgrid[0:h, 0:w].astype(np.float32)
    v = (yy + 0.5) / h

    base = _rgb("#11131b")
    charcoal = _rgb("#1b1f2b")
    cyan = _rgb("#28d5e5") if not is_keeper else _rgb("#c8ff2e")
    violet = _rgb("#7d3cff") if not is_keeper else _rgb("#14b86a")
    deep_violet = _rgb("#4b1c99") if not is_keeper else _rgb("#0b7045")
    magenta = _rgb("#ec2b8a") if not is_keeper else _rgb("#28d5e5")
    white = _rgb("#eef3f9")

    # Carbon-black breathable athletic micro-mesh weave
    mesh_pat = ((np.sin(xx * 1.65) * np.sin(yy * 1.65)) > 0.15).astype(np.float32)
    img[:] = base + (charcoal - base) * (0.45 * mesh_pat[..., None])

    # Bold geometric angular Volta Live shards on FRONT (exact dark/violet/cyan/magenta balance from photo!)
    front_polys = [
        # Deep violet angular street panels
        ([(0.02, 0.52), (0.22, 0.76), (0.35, 0.60), (0.14, 0.30)], deep_violet, 0.86),
        ([(0.22, 0.42), (0.46, 0.74), (0.49, 0.42), (0.28, 0.14)], violet, 0.84),
        ([(0.06, 0.08), (0.24, 0.30), (0.17, 0.02)], deep_violet, 0.82),
        # High-contrast dark carbon jagged cutouts (keeps jersey primarily sleek dark street-black like photo!)
        ([(0.00, 0.42), (0.20, 0.66), (0.27, 0.56), (0.04, 0.24)], base, 0.90),
        ([(0.16, 0.22), (0.36, 0.46), (0.32, 0.34), (0.14, 0.12)], base, 0.88),
        ([(0.34, 0.02), (0.50, 0.26), (0.50, 0.02)], base, 0.92),
        # Sharp electric cyan lightning bolts sweeping diagonally
        ([(0.27, 0.76), (0.37, 0.76), (0.20, 0.50), (0.16, 0.55)], cyan, 0.94),
        ([(0.36, 0.54), (0.48, 0.69), (0.46, 0.58), (0.34, 0.44)], cyan, 0.92),
        ([(0.26, 0.16), (0.43, 0.40), (0.41, 0.26), (0.29, 0.06)], cyan, 0.94),
        ([(0.10, 0.02), (0.29, 0.15), (0.23, 0.02)], cyan, 0.88),
        # Razor-sharp neon magenta accent lightning wedges
        ([(0.03, 0.62), (0.14, 0.72), (0.15, 0.67), (0.05, 0.57)], magenta, 0.95),
        ([(0.27, 0.44), (0.39, 0.52), (0.37, 0.48), (0.26, 0.40)], magenta, 0.96),
        ([(0.37, 0.50), (0.30, 0.34), (0.33, 0.34), (0.39, 0.48)], magenta, 0.94),
        ([(0.13, 0.16), (0.24, 0.21), (0.22, 0.17), (0.11, 0.13)], magenta, 0.90),
    ]
    for pts, col, alpha in front_polys:
        _fill_poly(img, pts, col, alpha)

    # Athletic micro-halftone mesh texture over colored graphics
    dot_mask = ((np.sin(xx * 0.95) * np.sin(yy * 0.95)) > 0.32) & (v < 0.78)
    img[dot_mask] = img[dot_mask] * 0.82 + base * 0.18

    # Stylized angular "VOLTA" street-graffiti diagonal tag across center chest
    tag = [
        # V
        ((0.155, 0.425), (0.176, 0.345), 0.0055, cyan),
        ((0.176, 0.345), (0.205, 0.440), 0.0055, cyan),
        # O
        ((0.212, 0.415), (0.235, 0.435), 0.0048, cyan),
        ((0.235, 0.435), (0.228, 0.365), 0.0048, cyan),
        ((0.228, 0.365), (0.206, 0.352), 0.0048, cyan),
        ((0.206, 0.352), (0.212, 0.415), 0.0048, cyan),
        # L
        ((0.248, 0.445), (0.240, 0.365), 0.0050, cyan),
        ((0.240, 0.365), (0.266, 0.378), 0.0050, cyan),
        # T
        ((0.268, 0.455), (0.305, 0.472), 0.0052, cyan),
        ((0.286, 0.462), (0.278, 0.375), 0.0052, cyan),
        # A
        ((0.302, 0.382), (0.326, 0.472), 0.0052, cyan),
        ((0.326, 0.472), (0.340, 0.395), 0.0052, cyan),
        ((0.308, 0.418), (0.336, 0.428), 0.0045, magenta),
        # Bold underline lightning slash
        ((0.175, 0.312), (0.345, 0.368), 0.0065, violet),
        ((0.205, 0.278), (0.325, 0.325), 0.0048, magenta),
    ]
    for p0, p1, thick, col in tag:
        _draw_segment(img, p0, p1, thick, col, 0.94)

    # Crisp VOLTA Crest Shield centered cleanly on left pectoral (u=0.315, v=0.565)
    cx, cy = 0.315, 0.565
    shield_o = [(cx, cy + 0.042), (cx + 0.028, cy + 0.026), (cx + 0.024, cy - 0.022),
                (cx, cy - 0.042), (cx - 0.024, cy - 0.022), (cx - 0.028, cy + 0.026)]
    shield_i = [(cx, cy + 0.032), (cx + 0.020, cy + 0.020), (cx + 0.017, cy - 0.016),
                (cx, cy - 0.032), (cx - 0.017, cy - 0.016), (cx - 0.020, cy + 0.020)]
    _fill_poly(img, shield_o, cyan)
    _fill_poly(img, shield_i, base)
    _draw_segment(img, (cx - 0.016, cy + 0.005), (cx + 0.016, cy + 0.005), 0.0052, white)
    _draw_segment(img, (cx - 0.011, cy - 0.010), (cx + 0.011, cy - 0.010), 0.0042, magenta)
    _draw_segment(img, (cx - 0.009, cy + 0.018), (cx + 0.009, cy + 0.018), 0.0036, violet)

    # Back geometric Volta pattern + sleek bold back number
    back_polys = [
        ([(0.52, 0.58), (0.72, 0.76), (0.64, 0.42), (0.51, 0.34)], deep_violet, 0.85),
        ([(0.82, 0.76), (0.98, 0.58), (0.96, 0.28), (0.78, 0.50)], violet, 0.82),
        ([(0.53, 0.12), (0.76, 0.22), (0.62, 0.02)], cyan, 0.82),
        ([(0.80, 0.05), (0.97, 0.26), (0.93, 0.03)], cyan, 0.84),
        ([(0.54, 0.50), (0.64, 0.62), (0.62, 0.54), (0.52, 0.44)], magenta, 0.86),
        ([(0.86, 0.44), (0.97, 0.56), (0.95, 0.48), (0.84, 0.38)], magenta, 0.86),
    ]
    for pts, col, alpha in back_polys:
        _fill_poly(img, pts, col, alpha)
    _fill_poly(img, [(0.66, 0.24), (0.84, 0.24), (0.84, 0.64), (0.66, 0.64)], base, 0.76)
    _draw_digits(img, str(number), 0.75, 0.45, 0.20, white, 0.0105, cyan)

    # Clean dark ribbed V-neck neckline shading
    _fill_poly(img, [(0.19, 0.74), (0.25, 0.665), (0.31, 0.74), (0.31, 0.78), (0.19, 0.78)], base, 1.0)

    # Sleeves strip (v in [0.78, 1.00]): cyan/violet/magenta athletic chevron + sleeve number on left sleeve
    sleeve_mask = v >= 0.78
    img[sleeve_mask] = base + (charcoal - base) * (0.45 * mesh_pat[sleeve_mask, None])
    for ox in (0.0, 0.5):
        _fill_poly(img, [(ox + 0.02, 0.81), (ox + 0.22, 0.99), (ox + 0.32, 0.99), (ox + 0.12, 0.81)], deep_violet, 0.90)
        _fill_poly(img, [(ox + 0.16, 0.81), (ox + 0.34, 0.99), (ox + 0.40, 0.99), (ox + 0.22, 0.81)], cyan, 0.92)
        _fill_poly(img, [(ox + 0.35, 0.82), (ox + 0.46, 0.95), (ox + 0.48, 0.89), (0.38 + ox, 0.80)], magenta, 0.88)
        _fill_poly(img, [(ox, 0.78), (ox + 0.5, 0.78), (ox + 0.5, 0.815), (ox, 0.815)], base, 1.0)
        _fill_poly(img, [(ox, 0.812), (ox + 0.5, 0.812), (ox + 0.5, 0.820), (ox, 0.820)], violet, 0.85)
    _draw_digits(img, str(number), 0.25, 0.90, 0.088, white, 0.0055, base)

    return _to_blender_image(f"VoltaJersey_{number}", img)


def make_volta_kit_atlas(is_keeper: bool = False) -> bpy.types.Image:
    """
    512x512 atlas:
      - Top-Left  [0.0..0.5, 0.5..1.0]: Matte black Volta shorts + cyan/violet chevron trim + thigh badge
      - Top-Right [0.5..1.0, 0.5..1.0]: Matte black mid-calf crew socks + cyan/violet bands & flash
      - Bot-Left  [0.0..0.5, 0.0..0.5]: Right-arm matte black compression sleeve
      - Bot-Right [0.5..1.0, 0.0..0.5]: Left-wrist dark slate athletic wrap/tape
    """
    w = h = 512
    img = np.zeros((h, w, 3), dtype=np.float32)
    yy, xx = np.mgrid[0:h, 0:w].astype(np.float32)
    u = (xx + 0.5) / w
    v = (yy + 0.5) / h

    black = _rgb("#12141c")
    charcoal = _rgb("#1d202c")
    cyan = _rgb("#28d5e5") if not is_keeper else _rgb("#c8ff2e")
    violet = _rgb("#7d3cff") if not is_keeper else _rgb("#14b86a")
    white = _rgb("#eef3f9")

    weave = (np.sin(xx * 1.4) * np.sin(yy * 1.4) * 0.5 + 0.5) * 0.022
    img[:] = black + weave[..., None]

    # 1. Shorts quadrant (u: 0..0.5, v: 0.5..1.0; u=0.25 = outer thigh)
    _fill_poly(img, [(0.0, 0.500), (0.5, 0.500), (0.5, 0.532), (0.0, 0.532)], cyan)
    _fill_poly(img, [(0.0, 0.532), (0.5, 0.532), (0.5, 0.556), (0.0, 0.556)], violet)
    _fill_poly(img, [(0.11, 0.53), (0.25, 0.78), (0.39, 0.53), (0.35, 0.53), (0.25, 0.72), (0.15, 0.53)], violet)
    _fill_poly(img, [(0.14, 0.53), (0.25, 0.73), (0.36, 0.53), (0.33, 0.53), (0.25, 0.68), (0.17, 0.53)], cyan)
    cx, cy = 0.25, 0.595
    badge_o = [(cx, cy + 0.042), (cx + 0.028, cy + 0.026), (cx + 0.024, cy - 0.024),
               (cx, cy - 0.040), (cx - 0.024, cy - 0.024), (cx - 0.028, cy + 0.026)]
    badge_i = [(cx, cy + 0.032), (cx + 0.020, cy + 0.019), (cx + 0.017, cy - 0.017),
               (cx, cy - 0.030), (cx - 0.017, cy - 0.017), (cx - 0.020, cy + 0.019)]
    _fill_poly(img, badge_o, cyan)
    _fill_poly(img, badge_i, _rgb("#282144"))
    _draw_segment(img, (cx - 0.012, cy + 0.005), (cx + 0.012, cy + 0.005), 0.005, white)
    _draw_segment(img, (cx - 0.008, cy - 0.010), (cx + 0.008, cy - 0.010), 0.004, cyan)

    # 2. Crew Socks quadrant (u: 0.5..1.0, v: 0.5..1.0)
    rib = (np.sin(xx * 2.2) * 0.5 + 0.5) * 0.026
    sock_m = (u >= 0.5) & (v >= 0.5)
    img[sock_m] = _rgb("#14161f") + rib[sock_m, None]
    _fill_poly(img, [(0.50, 0.905), (1.00, 0.905), (1.00, 0.942), (0.50, 0.942)], cyan)
    _fill_poly(img, [(0.50, 0.852), (1.00, 0.852), (1.00, 0.892), (0.50, 0.892)], violet)
    _fill_poly(img, [(0.70, 0.852), (0.80, 0.852), (0.75, 0.742)], violet, 0.92)
    _fill_poly(img, [(0.73, 0.852), (0.77, 0.852), (0.75, 0.790)], cyan, 0.90)

    # 3. Right Compression Arm Sleeve quadrant (u: 0..0.5, v: 0..0.5)
    sleeve_m = (u < 0.5) & (v < 0.5)
    sheen = np.exp(-((u - 0.25) / 0.14) ** 2) * 0.032
    img[sleeve_m] = _rgb("#161922") + sheen[sleeve_m, None]
    _draw_segment(img, (0.25, 0.02), (0.25, 0.48), 0.004, charcoal)

    # 4. Left Wristband / Athletic Tape quadrant (u: 0.5..1.0, v: 0..0.5)
    wrist_m = (u >= 0.5) & (v < 0.5)
    img[wrist_m] = _rgb("#2c303b") + weave[wrist_m, None]
    _fill_poly(img, [(0.50, 0.00), (1.00, 0.00), (1.00, 0.05), (0.50, 0.05)], _rgb("#1b1e27"))
    _fill_poly(img, [(0.50, 0.45), (1.00, 0.45), (1.00, 0.50), (0.50, 0.50)], _rgb("#1b1e27"))

    return _to_blender_image("VoltaKitAtlas" + ("_GK" if is_keeper else ""), img)


def make_skin_face_atlas() -> bpy.types.Image:
    """
    Generate 512x512 realistic athletic bronze skin + expressive natural human face texture.
    Left half  [0.0..0.5, 0.0..1.0]: Head cylindrical map (u=0.25 is front face -Y, u=0 & 0.5 seam-matched back +Y)
    Right half [0.5..1.0, 0.0..1.0]: Athletic body/limb skin with realistic muscle tone & clean nose-skin zone.
    """
    w = h = 512
    yy, xx = np.mgrid[0:h, 0:w].astype(np.float32)
    u = (xx + 0.5) / w
    v = (yy + 0.5) / h

    skin_base = _rgb("#b67a54")
    skin_hi = _rgb("#cd9067")
    skin_lo = _rgb("#7e4a2f")
    skin_warm = _rgb("#a86448")
    hair_dark = _rgb("#181310")
    brow_dark = _rgb("#211813")
    lip_upper = _rgb("#7c4438")
    lip_lower = _rgb("#9c5d4c")
    sclera = _rgb("#e7dfd6")
    iris_outer = _rgb("#28170e")
    iris_inner = _rgb("#4a2d1b")
    pupil = _rgb("#090707")

    rng = np.random.default_rng(104)
    grain = rng.normal(0.0, 0.009, (h, w, 1)).astype(np.float32)
    img = np.broadcast_to(skin_base, (h, w, 3)).copy() + grain

    # --- LEFT HALF: HEAD & FACE (u in 0..0.5, exact symmetric wrap around back u=0 / u=0.5!) ---
    face_m = u < 0.5
    # Exact cylindrical angular distance from front center (0 at u=0.25, +/-0.5 at back u=0 & u=0.5)
    du = (u - 0.25) * 2.0
    adu = np.abs(du)

    # Smooth 3D facial lighting relief baked softly into albedo
    forehead_hi = np.exp(-((adu / 0.14) ** 2 + ((v - 0.72) / 0.08) ** 2)) * 0.34
    nose_hi = np.exp(-((adu / 0.025) ** 2 + ((v - 0.44) / 0.10) ** 2)) * 0.42
    cheek_hi = np.exp(-(((adu - 0.095) / 0.055) ** 2 + ((v - 0.42) / 0.06) ** 2)) * 0.32
    chin_hi = np.exp(-((adu / 0.055) ** 2 + ((v - 0.11) / 0.045) ** 2)) * 0.28
    hi = np.clip(forehead_hi + nose_hi + cheek_hi + chin_hi, 0.0, 0.65)
    img[face_m] = img[face_m] * (1.0 - hi[face_m, None]) + skin_hi * hi[face_m, None]

    # Natural eye-socket depth, sub-cheek hollow, philtrum, chin/jaw contour & subtle athletic stubble
    socket_sh = np.exp(-(((adu - 0.078) / 0.052) ** 2 + ((v - 0.53) / 0.058) ** 2)) * 0.42
    cheek_hollow = np.exp(-(((adu - 0.135) / 0.055) ** 2 + ((v - 0.29) / 0.085) ** 2)) * 0.26
    jaw_sh = np.clip((0.10 - v) / 0.10, 0.0, 1.0) * 0.32
    nose_wing = np.exp(-(((adu - 0.036) / 0.022) ** 2 + ((v - 0.36) / 0.028) ** 2)) * 0.42
    nostril = np.exp(-(((adu - 0.017) / 0.010) ** 2 + ((v - 0.345) / 0.012) ** 2)) * 0.72
    stubble = (np.exp(-((adu / 0.115) ** 2 + ((v - 0.15) / 0.115) ** 2))
               * np.clip((0.30 - v) / 0.05, 0.0, 1.0)) * 0.20
    sh = np.clip(socket_sh + cheek_hollow + jaw_sh + nose_wing + nostril + stubble, 0.0, 0.78)
    img[face_m] = img[face_m] * (1.0 - sh[face_m, None]) + skin_lo * sh[face_m, None]

    # High skin fade hairline (symmetric across back seam u=0 / u=0.5!):
    # Smooth barbershop high-fade gradient up the sides & nape, crisp hairline on forehead at v=0.77!
    front_cut = np.exp(-((adu / 0.145) ** 6))
    fade_start = 0.42 + 0.335 * front_cut
    fade_full = 0.72 + 0.075 * front_cut
    fade_t = np.clip((v - fade_start) / (fade_full - fade_start + 1e-6), 0.0, 1.0)
    # Periodic buzz grain symmetric across u=0 and u=0.5 so back of head has ZERO seam!
    fade_grain = 0.90 + 0.10 * np.sin(u * 400.0 * math.pi) * np.cos(v * 260.0 * math.pi)
    fade_a = (fade_t ** 1.45) * 0.94 * fade_grain
    img[face_m] = img[face_m] * (1.0 - fade_a[face_m, None]) + hair_dark * fade_a[face_m, None]

    # Expressive realistic human eyes (taller natural almond shape, NO squinting!)
    # Note: u in [0..0.5] covers 360 deg circumference (~2.2x aspect vs v height), so du spans narrower than dv!
    for s in (-1.0, 1.0):
        ex = 0.25 + s * 0.040
        ey = 0.525
        # Soft upper eyelid crease & under-eye shadow
        _draw_segment(img, (ex - 0.022, ey + 0.032), (ex + 0.022, ey + 0.030), 0.0045, skin_lo, 0.58)
        _draw_segment(img, (ex - 0.018, ey - 0.026), (ex + 0.018, ey - 0.026), 0.0040, skin_lo, 0.36)
        # Tall natural almond sclera
        eye_poly = [
            (ex - 0.022, ey - 0.002),
            (ex - 0.012, ey + 0.020),
            (ex + 0.002, ey + 0.024),
            (ex + 0.016, ey + 0.018),
            (ex + 0.023, ey - 0.002),
            (ex + 0.013, ey - 0.018),
            (ex - 0.010, ey - 0.018),
        ]
        _fill_poly(img, eye_poly, sclera, 0.96)
        # Circular iris in real 3D surface proportions (compensate ~1.9x UV aspect ratio!)
        d_eye = np.hypot((u - ex) * 1.90, v - ey)
        img[d_eye < 0.0195] = iris_outer
        img[d_eye < 0.0145] = iris_inner
        img[d_eye < 0.0095] = pupil
        # Dual crisp studio catchlights
        d_spec = np.hypot((u - (ex - 0.0032)) * 1.90, v - (ey + 0.006))
        img[d_spec < 0.0042] = np.array([0.97, 0.98, 1.0], dtype=np.float32)
        # Thick upper lash line & subtle lower lash line
        _draw_segment(img, (ex - 0.023, ey - 0.001), (ex - 0.006, ey + 0.022), 0.0048, hair_dark, 0.95)
        _draw_segment(img, (ex - 0.006, ey + 0.022), (ex + 0.014, ey + 0.019), 0.0048, hair_dark, 0.95)
        _draw_segment(img, (ex + 0.014, ey + 0.019), (ex + 0.023, ey - 0.001), 0.0040, hair_dark, 0.90)
        _draw_segment(img, (ex - 0.016, ey - 0.017), (ex + 0.016, ey - 0.017), 0.0024, skin_lo, 0.65)
        # Strong athletic dark eyebrows matching the photo's intense expression
        brow_pts = [
            (ex - s * 0.026, ey + 0.056), (ex + s * 0.008, ey + 0.072),
            (ex + s * 0.030, ey + 0.058), (ex + s * 0.027, ey + 0.044),
            (ex + s * 0.006, ey + 0.056), (ex - s * 0.025, ey + 0.042),
        ]
        _fill_poly(img, brow_pts, brow_dark, 0.94)

    # Full, natural sculpted athletic lips (matching reference footballer!)
    lip_y = 0.248
    upper_lip = [(0.214, lip_y), (0.236, lip_y + 0.026), (0.250, lip_y + 0.018),
                 (0.264, lip_y + 0.026), (0.286, lip_y), (0.250, lip_y - 0.004)]
    lower_lip = [(0.217, lip_y - 0.002), (0.250, lip_y - 0.005), (0.283, lip_y - 0.002),
                 (0.268, lip_y - 0.028), (0.250, lip_y - 0.034), (0.232, lip_y - 0.028)]
    _fill_poly(img, upper_lip, lip_upper, 0.90)
    _fill_poly(img, lower_lip, lip_lower, 0.88)
    # Soft highlight on center lower lip + clean mouth line + under-lip shadow
    lip_hi = np.exp(-(((u - 0.25) / 0.016) ** 2 + ((v - (lip_y - 0.018)) / 0.009) ** 2)) * 0.30
    img[face_m] = img[face_m] * (1.0 - lip_hi[face_m, None]) + skin_hi * lip_hi[face_m, None]
    _draw_segment(img, (0.216, lip_y - 0.002), (0.284, lip_y - 0.002), 0.0032, _rgb("#4a251c"), 0.88)
    _draw_segment(img, (0.232, lip_y - 0.042), (0.268, lip_y - 0.042), 0.0055, skin_lo, 0.42)

    # --- RIGHT HALF: CLEAN ATHLETIC BODY, NOSE & LIMB SKIN (u in 0.5..1.0) ---
    body_m = u >= 0.5
    bu = (u - 0.5) * 2.0
    muscle_hi = np.exp(-((bu - 0.5) / 0.26) ** 2) * 0.22
    joint_sh = np.exp(-((v - 0.52) / 0.08) ** 2) * 0.14
    img[body_m] = img[body_m] * (1.0 - muscle_hi[body_m, None]) + skin_hi * muscle_hi[body_m, None]
    img[body_m] = img[body_m] * (1.0 - joint_sh[body_m, None]) + skin_warm * joint_sh[body_m, None]

    return _to_blender_image("VoltaSkinFace", img)


def make_futsal_boots_atlas(is_keeper: bool = False) -> bpy.types.Image:
    """
    Generate 512x256 texture atlas:
      - Left half  [0.0..0.5]: Street Volta futsal shoe (caramel gum sole + white heel midsole + charcoal/violet ribbed knit upper)
      - Right half [0.5..1.0]: Goalkeeper pro latex gloves
    """
    w, h = 512, 256
    yy, xx = np.mgrid[0:h, 0:w].astype(np.float32)
    u = (xx + 0.5) / w
    v = (yy + 0.5) / h

    img = np.zeros((h, w, 3), dtype=np.float32)
    gum = _rgb("#b67d46")
    gum_dark = _rgb("#8f5d30")
    white = _rgb("#eef2f6")
    upper_dark = _rgb("#211f2b")
    upper_purple = _rgb("#4a3b68")
    cyan = _rgb("#28d5e5")

    boot_m = u < 0.5
    ribs = (np.sin(xx * 0.90 + yy * 0.25) * 0.5 + 0.5) * 0.14
    grad = np.clip((u / 0.5), 0.0, 1.0)
    upper = upper_dark * (1.0 - grad[..., None] * 0.52) + upper_purple * (grad[..., None] * 0.52) + ribs[..., None] * 0.16
    img[boot_m] = upper[boot_m]

    _fill_poly(img, [(0.0, 0.90), (0.5, 0.90), (0.5, 0.955), (0.0, 0.955)], upper_purple)
    _fill_poly(img, [(0.0, 0.955), (0.5, 0.955), (0.5, 1.00), (0.0, 1.00)], cyan, 0.85)
    _fill_poly(img, [(0.14, 0.20), (0.50, 0.20), (0.50, 0.33), (0.18, 0.29)], white)
    tread = ((np.sin(xx * 2.2) * np.sin(yy * 2.2)) > 0.2).astype(np.float32)
    sole_m = boot_m & (v <= 0.22)
    img[sole_m] = gum * (1.0 - 0.18 * tread[sole_m, None]) + gum_dark * (0.18 * tread[sole_m, None])

    glove_m = u >= 0.5
    img[glove_m] = _rgb("#171b24")
    _fill_poly(img, [(0.52, 0.05), (0.74, 0.05), (0.74, 0.95), (0.52, 0.95)], white)
    _fill_poly(img, [(0.75, 0.30), (0.98, 0.58), (0.98, 0.72), (0.75, 0.44)], _rgb("#c8ff2e") if is_keeper else cyan)
    _fill_poly(img, [(0.75, 0.08), (0.98, 0.08), (0.98, 0.22), (0.75, 0.22)], cyan)

    return _to_blender_image("VoltaBootsAtlas" + ("_GK" if is_keeper else ""), img)


def make_frosted_hair_image() -> bpy.types.Image:
    """
    Generate 256x256 lush curly sponge-twist frosted-blonde hair texture:
      v = 0.00..0.30: deep espresso roots (#16110e)
      v = 0.30..0.62: warm dark brown coils (#5a3e28)
      v = 0.62..1.00: frosted sandy-blonde / golden curl tips (#d8bc8e / #ead2a6)
    """
    w = h = 256
    yy, xx = np.mgrid[0:h, 0:w].astype(np.float32)
    v = (yy + 0.5) / h
    rng = np.random.default_rng(77)

    root = _rgb("#16110e")
    mid = _rgb("#5b4029")
    tip = _rgb("#d6b989")
    bright = _rgb("#ead3a8")

    coils = (np.sin(xx * 0.55 + np.sin(yy * 0.45) * 2.4) * 0.5 + 0.5) * 0.20
    noise = rng.normal(0.0, 0.032, (h, w)).astype(np.float32)
    t = np.clip(v + coils * 0.42 + noise, 0.0, 1.0)

    img = np.zeros((h, w, 3), dtype=np.float32)
    low_m = t < 0.45
    u_lo = np.clip(t / 0.45, 0.0, 1.0)
    u_hi = np.clip((t - 0.45) / 0.55, 0.0, 1.0)
    img[low_m] = root * (1.0 - u_lo[low_m, None]) + mid * u_lo[low_m, None]
    img[~low_m] = mid * (1.0 - u_hi[~low_m, None]) + tip * u_hi[~low_m, None]

    frost = np.clip((t - 0.72) / 0.28, 0.0, 1.0) * (0.45 + coils * 1.8)
    frost = np.clip(frost, 0.0, 0.80)
    img = img * (1.0 - frost[..., None]) + bright * frost[..., None]

    return _to_blender_image("VoltaFrostedHair", img)


def _extract_rgb(image: bpy.types.Image) -> np.ndarray:
    w, h = image.size
    arr = np.empty(w * h * 4, dtype=np.float32)
    image.pixels.foreach_get(arr)
    return arr.reshape(h, w, 4)[:, :, :3].copy()


def _resize_nn(rgb: np.ndarray, out_h: int, out_w: int) -> np.ndarray:
    in_h, in_w, _ = rgb.shape
    ys = (np.arange(out_h) * in_h // out_h)
    xs = (np.arange(out_w) * in_w // out_w)
    return rgb[ys[:, None], xs[None, :]]


def make_unified_volta_atlas(number: int, is_keeper: bool = False) -> bpy.types.Image:
    """
    Pack all 5 Volta PBR maps into a single 1024x1024 sRGB atlas (1 draw call per player!).
    Blender UV layout (v=0 bottom, v=1 top):
      - Top-Left  [u: 0.00..0.50, v: 0.50..1.00] (512x512): Volta Jersey (front, back, sleeves)
      - Top-Right [u: 0.50..1.00, v: 0.50..1.00] (512x512): Sculpted Face & Athletic Skin
      - Bot-Left  [u: 0.00..0.50, v: 0.00..0.50] (512x512): Shorts, Crew Socks, Compression Sleeve, Wristband
      - Bot-Right [u: 0.50..1.00, v: 0.00..0.50] (512x512):
          * Top strip    [u: 0.50..1.00, v: 0.25..0.50] (512x256): Gum-sole Futsal Shoes & GK Gloves
          * Bottom-Left  [u: 0.50..0.75, v: 0.00..0.25] (256x256): Frosted Curly High-Fade Hair
          * Bottom-Right [u: 0.75..1.00, v: 0.00..0.25] (256x256): Electric Cyan 3D Shoelaces
    """
    atlas = np.zeros((1024, 1024, 3), dtype=np.float32)

    img_jersey = make_volta_jersey_image(number, is_keeper)
    img_skin = make_skin_face_atlas()
    img_kit = make_volta_kit_atlas(is_keeper)
    img_boots = make_futsal_boots_atlas(is_keeper)
    img_hair = make_frosted_hair_image()

    atlas[512:1024, 0:512] = _extract_rgb(img_jersey)
    atlas[512:1024, 512:1024] = _extract_rgb(img_skin)
    atlas[0:512, 0:512] = _extract_rgb(img_kit)
    atlas[256:512, 512:1024] = _extract_rgb(img_boots)
    atlas[0:256, 512:768] = _extract_rgb(img_hair)
    # Bright electric cyan shoelace swatch (bottom-right 256x256)
    atlas[0:256, 768:1024] = _rgb("#28d5e5")

    # Remove intermediate temporary images so only the unified atlas is packed into .blend / .glb
    for tmp in (img_jersey, img_skin, img_kit, img_boots, img_hair):
        bpy.data.images.remove(tmp)

    # Supersample 2x2 box-filter 1024x1024 -> crisp anti-aliased 512x512 atlas (4x faster WebGL & smaller GLB!)
    atlas_512 = atlas.reshape(512, 2, 512, 2, 3).mean(axis=(1, 3))
    return _to_blender_image(f"VoltaAtlas_{number}", atlas_512)
