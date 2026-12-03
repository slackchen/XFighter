import argparse
import json
import os
import time
from collections import deque
import numpy as np
from PIL import Image


def atomic_save_png(im: Image.Image, dst: str) -> None:
    tmp = f"{dst}.tmp_{os.getpid()}.png"
    im.save(tmp)
    for attempt in range(8):
        try:
            os.replace(tmp, dst)
            return
        except (PermissionError, OSError):
            if attempt == 7:
                im.save(dst)
                try:
                    os.remove(tmp)
                except OSError:
                    pass
                return
            time.sleep(0.08 * (attempt + 1))

RAW_DIR = "raw_assets"
IMG_OUT = os.path.join("public", "assets", "images")
os.makedirs(IMG_OUT, exist_ok=True)


def rgb_to_hsv_np(rgb: np.ndarray) -> tuple[np.ndarray, np.ndarray, np.ndarray]:
    """Convert float32 RGB [0..1] (H,W,3) to H (0..360), S (0..1), V (0..1)."""
    r, g, b = rgb[..., 0], rgb[..., 1], rgb[..., 2]
    cmax = np.maximum(np.maximum(r, g), b)
    cmin = np.minimum(np.minimum(r, g), b)
    delta = cmax - cmin

    h = np.zeros_like(cmax)
    mask = delta > 1e-6
    r_eq = mask & (cmax == r)
    g_eq = mask & (cmax == g)
    b_eq = mask & (cmax == b)

    h[r_eq] = (60.0 * (((g[r_eq] - b[r_eq]) / delta[r_eq]) % 6.0))
    h[g_eq] = (60.0 * (((b[g_eq] - r[g_eq]) / delta[g_eq]) + 2.0))
    h[b_eq] = (60.0 * (((r[b_eq] - g[b_eq]) / delta[b_eq]) + 4.0))
    h = np.mod(h, 360.0)

    s = np.where(cmax > 1e-6, delta / np.maximum(cmax, 1e-6), 0.0)
    v = cmax
    return h, s, v


def hsv_to_rgb_np(h: np.ndarray, s: np.ndarray, v: np.ndarray) -> np.ndarray:
    """Convert H (0..360), S (0..1), V (0..1) back to float32 RGB [0..1]."""
    c = v * s
    x = c * (1.0 - np.abs((h / 60.0) % 2.0 - 1.0))
    m = v - c
    sector = (np.floor(h / 60.0).astype(np.int32)) % 6

    r = np.zeros_like(h)
    g = np.zeros_like(h)
    b = np.zeros_like(h)

    for sec, (rr, gg, bb) in enumerate([(c, x, 0), (x, c, 0), (0, c, x), (0, x, c), (x, 0, c), (c, 0, x)]):
        mask = sector == sec
        r[mask] = rr[mask] if isinstance(rr, np.ndarray) else 0.0
        g[mask] = gg[mask] if isinstance(gg, np.ndarray) else 0.0
        b[mask] = bb[mask] if isinstance(bb, np.ndarray) else 0.0

    rgb = np.stack([r + m, g + m, b + m], axis=-1)
    return np.clip(rgb, 0.0, 1.0)


def dilate_mask(mask: np.ndarray, radius: int = 1) -> np.ndarray:
    cur = mask.copy()
    for _ in range(radius):
        padded = np.pad(cur, 1, mode="constant", constant_values=False)
        cur = (
            padded[1:-1, 1:-1]
            | padded[:-2, 1:-1]
            | padded[2:, 1:-1]
            | padded[1:-1, :-2]
            | padded[1:-1, 2:]
            | padded[:-2, :-2]
            | padded[:-2, 2:]
            | padded[2:, :-2]
            | padded[2:, 2:]
        )
    return cur


def remove_chroma_green(im: Image.Image, aggressive_pockets: bool = True, strict_neon: bool = False) -> Image.Image:
    """
    Border-seeded BFS + tight enclosed neon-chroma pocket removal + smooth edge feathering + green despill.
    Tightened enclosed-pocket threshold avoids punching holes in subtle shaded details (e.g., eyes).
    When strict_neon=True, restricts background masking to vivid pure neon green (#00FF00) so darker muted slates remain opaque.
    """
    rgb_u8 = np.array(im.convert("RGB"), dtype=np.uint8)
    rgb = rgb_u8.astype(np.float32) / 255.0
    h, w, _ = rgb.shape
    hue, sat, val = rgb_to_hsv_np(rgb)

    r_f = rgb_u8[..., 0].astype(np.float32)
    g_f = rgb_u8[..., 1].astype(np.float32)
    b_f = rgb_u8[..., 2].astype(np.float32)
    green_excess = g_f - np.maximum(r_f, b_f)

    if strict_neon:
        is_green_cand = (hue >= 88.0) & (hue <= 152.0) & (sat >= 0.56) & (val >= 0.46) & (green_excess >= 62.0)
        is_pure_neon_green = (hue >= 92.0) & (hue <= 148.0) & (sat >= 0.65) & (val >= 0.55) & (green_excess >= 85.0)
    else:
        # Exterior flood-fill candidates
        is_green_cand = (hue >= 70.0) & (hue <= 170.0) & (sat >= 0.26) & (val >= 0.20) & (green_excess >= 16.0)
        # Tight interior pocket seed: pure bright neon chroma green only
        is_pure_neon_green = (hue >= 88.0) & (hue <= 155.0) & (sat >= 0.44) & (val >= 0.28) & (green_excess >= 38.0)

    bg_mask = np.zeros((h, w), dtype=bool)
    q: deque[tuple[int, int]] = deque()
    for x in range(w):
        for y in (0, h - 1):
            if is_green_cand[y, x] and not bg_mask[y, x]:
                bg_mask[y, x] = True
                q.append((y, x))
    for y in range(h):
        for x in (0, w - 1):
            if is_green_cand[y, x] and not bg_mask[y, x]:
                bg_mask[y, x] = True
                q.append((y, x))

    while q:
        cy, cx = q.popleft()
        for ny, nx in ((cy - 1, cx), (cy + 1, cx), (cy, cx - 1), (cy, cx + 1)):
            if 0 <= ny < h and 0 <= nx < w and not bg_mask[ny, nx] and is_green_cand[ny, nx]:
                bg_mask[ny, nx] = True
                q.append((ny, nx))

    if aggressive_pockets:
        pocket_seeds = is_pure_neon_green & (~bg_mask)
        py_idx, px_idx = np.where(pocket_seeds)
        for sy, sx in zip(py_idx.tolist(), px_idx.tolist()):
            if bg_mask[sy, sx]:
                continue
            bg_mask[sy, sx] = True
            q.append((sy, sx))
            while q:
                cy, cx = q.popleft()
                for ny, nx in ((cy - 1, cx), (cy + 1, cx), (cy, cx - 1), (cy, cx + 1)):
                    if 0 <= ny < h and 0 <= nx < w and not bg_mask[ny, nx] and is_green_cand[ny, nx]:
                        if green_excess[ny, nx] >= 26.0 and sat[ny, nx] >= 0.34:
                            bg_mask[ny, nx] = True
                            q.append((ny, nx))

    alpha = np.where(bg_mask, 0.0, 255.0).astype(np.float32)
    edge_zone = dilate_mask(bg_mask, 2) & (~bg_mask)
    soft_green = edge_zone & (green_excess > 6.0) & (hue >= 62.0) & (hue <= 176.0)
    ramp = np.clip(1.0 - (green_excess - 6.0) / 36.0, 0.0, 1.0)
    alpha[soft_green] = ramp[soft_green] * 255.0

    despill_zone = dilate_mask(bg_mask, 3) & (alpha > 0.0)
    out_rgb = rgb_u8.astype(np.float32)
    spill_mask = despill_zone & (out_rgb[..., 1] > np.maximum(out_rgb[..., 0], out_rgb[..., 2]))
    cap = 0.5 * (out_rgb[..., 0] + out_rgb[..., 2]) + 4.0
    out_rgb[..., 1] = np.where(spill_mask, np.minimum(out_rgb[..., 1], cap), out_rgb[..., 1])

    tiny_green = dilate_mask(bg_mask, 1) & (green_excess > 14.0) & (sat > 0.28)
    alpha[tiny_green] = np.minimum(alpha[tiny_green], 42.0)

    rgba = np.dstack([
        np.clip(out_rgb[..., 0], 0, 255),
        np.clip(out_rgb[..., 1], 0, 255),
        np.clip(out_rgb[..., 2], 0, 255),
        np.clip(alpha, 0, 255),
    ]).astype(np.uint8)
    return Image.fromarray(rgba, mode="RGBA")


def remove_chroma_magenta(im: Image.Image, aggressive_pockets: bool = True) -> Image.Image:
    """Border-seeded BFS + interior pocket removal + magenta despill for #FF00FF chroma assets."""
    rgb_u8 = np.array(im.convert("RGB"), dtype=np.uint8)
    rgb = rgb_u8.astype(np.float32) / 255.0
    h, w, _ = rgb.shape
    hue, sat, val = rgb_to_hsv_np(rgb)

    r_f = rgb_u8[..., 0].astype(np.float32)
    g_f = rgb_u8[..., 1].astype(np.float32)
    b_f = rgb_u8[..., 2].astype(np.float32)
    mag_excess = np.minimum(r_f, b_f) - g_f

    is_mag_cand = (hue >= 275.0) & (hue <= 332.0) & (sat >= 0.30) & (val >= 0.25) & (mag_excess >= 24.0)
    is_pure_mag = (hue >= 285.0) & (hue <= 322.0) & (sat >= 0.50) & (val >= 0.40) & (mag_excess >= 55.0)

    bg_mask = np.zeros((h, w), dtype=bool)
    q: deque[tuple[int, int]] = deque()
    for x in range(w):
        for y in (0, h - 1):
            if is_mag_cand[y, x] and not bg_mask[y, x]:
                bg_mask[y, x] = True
                q.append((y, x))
    for y in range(h):
        for x in (0, w - 1):
            if is_mag_cand[y, x] and not bg_mask[y, x]:
                bg_mask[y, x] = True
                q.append((y, x))

    while q:
        cy, cx = q.popleft()
        for ny, nx in ((cy - 1, cx), (cy + 1, cx), (cy, cx - 1), (cy, cx + 1)):
            if 0 <= ny < h and 0 <= nx < w and not bg_mask[ny, nx] and is_mag_cand[ny, nx]:
                bg_mask[ny, nx] = True
                q.append((ny, nx))

    if aggressive_pockets:
        pocket_seeds = is_pure_mag & (~bg_mask)
        py_idx, px_idx = np.where(pocket_seeds)
        for sy, sx in zip(py_idx.tolist(), px_idx.tolist()):
            if bg_mask[sy, sx]:
                continue
            bg_mask[sy, sx] = True
            q.append((sy, sx))
            while q:
                cy, cx = q.popleft()
                for ny, nx in ((cy - 1, cx), (cy + 1, cx), (cy, cx - 1), (cy, cx + 1)):
                    if 0 <= ny < h and 0 <= nx < w and not bg_mask[ny, nx] and is_mag_cand[ny, nx]:
                        bg_mask[ny, nx] = True
                        q.append((ny, nx))

    alpha = np.where(bg_mask, 0.0, 255.0).astype(np.float32)
    edge_zone = dilate_mask(bg_mask, 2) & (~bg_mask)
    soft_mag = edge_zone & (mag_excess > 10.0) & (hue >= 270.0) & (hue <= 338.0)
    ramp = np.clip(1.0 - (mag_excess - 10.0) / 40.0, 0.0, 1.0)
    alpha[soft_mag] = ramp[soft_mag] * 255.0

    rgba = np.dstack([
        rgb_u8[..., 0],
        rgb_u8[..., 1],
        rgb_u8[..., 2],
        np.clip(alpha, 0, 255).astype(np.uint8),
    ])
    return Image.fromarray(rgba, mode="RGBA")


def clean_stray_components(im: Image.Image, min_ratio: float = 0.004) -> Image.Image:
    arr = np.array(im)
    alpha = arr[..., 3]
    h, w = alpha.shape
    mask = alpha > 24

    mask[:2, :] = False
    mask[-2:, :] = False
    mask[:, :2] = False
    mask[:, -2:] = False

    visited = np.zeros_like(mask)
    comps: list[tuple[int, list[tuple[int, int]]]] = []

    ys, xs = np.where(mask)
    for sy, sx in zip(ys.tolist(), xs.tolist()):
        if visited[sy, sx]:
            continue
        q = deque([(sy, sx)])
        visited[sy, sx] = True
        pts = []
        while q:
            cy, cx = q.popleft()
            pts.append((cy, cx))
            for ny, nx in ((cy - 1, cx), (cy + 1, cx), (cy, cx - 1), (cy, cx + 1),
                           (cy - 1, cx - 1), (cy - 1, cx + 1), (cy + 1, cx - 1), (cy + 1, cx + 1)):
                if 0 <= ny < h and 0 <= nx < w and mask[ny, nx] and not visited[ny, nx]:
                    visited[ny, nx] = True
                    q.append((ny, nx))
        comps.append((len(pts), pts))

    if not comps:
        return im
    max_area = max(c[0] for c in comps)
    keep = np.zeros_like(mask)
    for area, pts in comps:
        if area >= max(35, int(max_area * min_ratio)):
            for py, px in pts:
                keep[py, px] = True

    arr[..., 3] = np.where(keep, arr[..., 3], 0)
    return Image.fromarray(arr, mode="RGBA")


def crop_to_content(im: Image.Image, pad: int = 4) -> Image.Image:
    arr = np.array(im)
    ys, xs = np.where(arr[..., 3] > 16)
    if len(ys) == 0:
        return im
    y0 = max(0, int(ys.min()) - pad)
    y1 = min(arr.shape[0], int(ys.max()) + 1 + pad)
    x0 = max(0, int(xs.min()) - pad)
    x1 = min(arr.shape[1], int(xs.max()) + 1 + pad)
    return im.crop((x0, y0, x1, y1))


def split_2x2_sheet(sheet_rgba: Image.Image) -> list[Image.Image]:
    """Find cleanest natural split near center and extract [TL, TR, BL, BR] sprites."""
    arr = np.array(sheet_rgba)
    h, w, _ = arr.shape
    opaque = (arr[..., 3] > 28).astype(np.int32)

    col_sums = opaque.sum(axis=0)
    row_sums = opaque.sum(axis=1)

    x_lo, x_hi = int(w * 0.40), int(w * 0.60)
    y_lo, y_hi = int(h * 0.40), int(h * 0.60)
    mid_x = x_lo + int(np.argmin(col_sums[x_lo:x_hi]))
    mid_y = y_lo + int(np.argmin(row_sums[y_lo:y_hi]))

    cells = [
        sheet_rgba.crop((0, 0, mid_x, mid_y)),
        sheet_rgba.crop((mid_x, 0, w, mid_y)),
        sheet_rgba.crop((0, mid_y, mid_x, h)),
        sheet_rgba.crop((mid_x, mid_y, w, h)),
    ]
    return [crop_to_content(clean_stray_components(c), pad=4) for c in cells]


def split_2x2_by_components(sheet_rgba: Image.Image, left_bias_x: float = 0.52) -> list[Image.Image]:
    """Split a 2x2 sheet horizontally at the cleanest row gap, then assign connected components by X centroid."""
    arr = np.array(sheet_rgba)
    h, w, _ = arr.shape
    opaque = (arr[..., 3] > 28).astype(np.int32)
    row_sums = opaque.sum(axis=1)
    y_lo, y_hi = int(h * 0.40), int(h * 0.60)
    mid_y = y_lo + int(np.argmin(row_sums[y_lo:y_hi]))

    out_cells: list[Image.Image] = []
    for y_start, y_end in ((0, mid_y), (mid_y, h)):
        row_arr = arr[y_start:y_end].copy()
        rh, rw, _ = row_arr.shape
        mask = row_arr[..., 3] > 28
        visited = np.zeros_like(mask)
        left_mask = np.zeros_like(mask)
        right_mask = np.zeros_like(mask)
        split_x = rw * left_bias_x

        ys, xs = np.where(mask)
        comps: list[tuple[int, float, list[tuple[int, int]]]] = []
        for sy, sx in zip(ys.tolist(), xs.tolist()):
            if visited[sy, sx]:
                continue
            q = deque([(sy, sx)])
            visited[sy, sx] = True
            pts: list[tuple[int, int]] = []
            sum_x = 0
            while q:
                cy, cx = q.popleft()
                pts.append((cy, cx))
                sum_x += cx
                for ny, nx in ((cy - 1, cx), (cy + 1, cx), (cy, cx - 1), (cy, cx + 1),
                               (cy - 1, cx - 1), (cy - 1, cx + 1), (cy + 1, cx - 1), (cy + 1, cx + 1)):
                    if 0 <= ny < rh and 0 <= nx < rw and mask[ny, nx] and not visited[ny, nx]:
                        visited[ny, nx] = True
                        q.append((ny, nx))
            comps.append((len(pts), sum_x / max(1, len(pts)), pts))

        max_area = max((c[0] for c in comps), default=0)
        for area, cx_mean, pts in comps:
            if area < max(35, int(max_area * 0.004)):
                continue
            target_mask = left_mask if cx_mean < split_x else right_mask
            for py, px in pts:
                target_mask[py, px] = True

        for sub_mask in (left_mask, right_mask):
            sub_arr = row_arr.copy()
            sub_arr[..., 3] = np.where(sub_mask, sub_arr[..., 3], 0)
            out_cells.append(crop_to_content(Image.fromarray(sub_arr, mode="RGBA"), pad=4))
    return out_cells


def split_2x2_smart_islands(sheet_rgba: Image.Image) -> list[Image.Image]:
    """
    Split a 2x2 sheet in full 2D by finding the 4 largest character body islands [TL, TR, BL, BR]
    and attaching smaller accessory islands (wing crystals, scabbard tips) to their nearest body.
    Cleanly handles weapons/boots crossing BOTH horizontal and vertical midlines without clipping!
    """
    arr = np.array(sheet_rgba)
    h, w, _ = arr.shape
    mask = arr[..., 3] > 28
    visited = np.zeros_like(mask)
    labeled = np.zeros((h, w), dtype=np.int32)
    comps: list[tuple[int, float, float, tuple[int, int, int, int], int]] = []
    ys_all, xs_all = np.where(mask)
    cid = 0
    for sy, sx in zip(ys_all.tolist(), xs_all.tolist()):
        if visited[sy, sx]:
            continue
        cid += 1
        q = deque([(sy, sx)])
        visited[sy, sx] = True
        labeled[sy, sx] = cid
        sx_sum = sy_sum = area = 0
        minx = maxx = sx
        miny = maxy = sy
        while q:
            cy, cx = q.popleft()
            area += 1
            sx_sum += cx
            sy_sum += cy
            if cx < minx: minx = cx
            if cx > maxx: maxx = cx
            if cy < miny: miny = cy
            if cy > maxy: maxy = cy
            for ny, nx in ((cy-1,cx),(cy+1,cx),(cy,cx-1),(cy,cx+1),(cy-1,cx-1),(cy-1,cx+1),(cy+1,cx-1),(cy+1,cx+1)):
                if 0 <= ny < h and 0 <= nx < w and mask[ny, nx] and not visited[ny, nx]:
                    visited[ny, nx] = True
                    labeled[ny, nx] = cid
                    q.append((ny, nx))
        if area >= 25:
            comps.append((area, sx_sum / area, sy_sum / area, (minx, miny, maxx, maxy), cid))

    if len(comps) < 4:
        return split_2x2_by_components(sheet_rgba, 0.50)

    mains = sorted(comps, key=lambda c: -c[0])[:4]
    top_two = sorted(mains, key=lambda c: c[2])[:2]
    bot_two = [c for c in mains if c not in top_two]
    tl, tr = sorted(top_two, key=lambda c: c[1])
    bl, br = sorted(bot_two, key=lambda c: c[1])
    ordered_mains = [tl, tr, bl, br]

    min_keep_area = 15
    slot_cids = [[m[4]] for m in ordered_mains]
    for area, cx, cy, _bbox, comp_id in comps:
        if any(comp_id == m[4] for m in ordered_mains):
            continue
        if area < min_keep_area:
            continue
        best_i = 0
        best_d = 1e18
        for i, (_, mcx, mcy, (mx0, my0, mx1, my1), _) in enumerate(ordered_mains):
            dx = max(mx0 - cx, 0.0, cx - mx1)
            dy = max(my0 - cy, 0.0, cy - my1)
            d = (dx * dx + dy * dy) + 0.05 * ((cx - mcx) ** 2 + (cy - mcy) ** 2)
            if d < best_d:
                best_d = d
                best_i = i
        slot_cids[best_i].append(comp_id)

    out_cells: list[Image.Image] = []
    for cids in slot_cids:
        sub_mask = np.isin(labeled, cids)
        sub_arr = arr.copy()
        sub_arr[..., 3] = np.where(sub_mask, sub_arr[..., 3], 0)
        out_cells.append(crop_to_content(Image.fromarray(sub_arr, mode="RGBA"), pad=4))
    return out_cells


def apply_p2_palette(im: Image.Image, char_id: str) -> Image.Image:
    """Shift primary costume/accent colors in HSV while protecting natural anime skin tones."""
    arr = np.array(im.convert("RGBA"))
    rgb = arr[..., :3].astype(np.float32) / 255.0
    alpha = arr[..., 3]
    hue, sat, val = rgb_to_hsv_np(rgb)

    skin_mask = (hue >= 6.0) & (hue <= 44.0) & (sat <= 0.56) & (val >= 0.48)

    if char_id == "rin":
        target = (~skin_mask) & (alpha > 0) & ((hue <= 28.0) | (hue >= 318.0)) & (sat >= 0.28)
        new_hue = np.where(target, (hue + 218.0) % 360.0, hue)
        new_sat = np.where(target, np.clip(sat * 1.05, 0.0, 1.0), sat)
    elif char_id == "enka":
        # Protect warm peach skin; shift crimson scarf/jacket, chestnut ponytail, and molten amber gauntlet fire to royal violet/sapphire
        enka_skin = (hue >= 8.0) & (hue <= 42.0) & (sat <= 0.55) & (val >= 0.52)
        target = (~enka_skin) & (alpha > 0) & ((hue <= 54.0) | (hue >= 325.0)) & (sat >= 0.26)
        new_hue = np.where(target, (hue + 242.0) % 360.0, hue)
        new_sat = np.where(target, np.clip(sat * 1.06, 0.0, 1.0), sat)
    elif char_id == "kirisame":
        # Shift bright violet-magenta hair tips, trim, eyes, and dagger plasma to cyber emerald-mint
        target = (~skin_mask) & (alpha > 0) & (hue >= 246.0) & (hue <= 325.0) & (sat >= 0.32)
        new_hue = np.where(target, (hue - 122.0) % 360.0, hue)
        new_sat = np.where(target, np.clip(sat * 1.08, 0.0, 1.0), sat)
    elif char_id == "shione":
        # Shift sapphire mantle, ice scythe, and silver-cyan tips to crimson-rose blood ice
        target = (~skin_mask) & (alpha > 0) & (hue >= 172.0) & (hue <= 255.0) & (sat >= 0.20)
        new_hue = np.where(target, (hue + 148.0) % 360.0, hue)
        new_sat = np.where(target, np.clip(sat * 1.08, 0.0, 1.0), sat)
    elif char_id == "serena":
        # Protect pale peach skin (low sat, light value); shift sunlit blonde/amber hair, trim, and wings to eclipse indigo-violet
        serena_skin = (hue >= 4.0) & (hue <= 36.0) & (sat <= 0.42) & (val >= 0.65)
        target = (~serena_skin) & (alpha > 0) & (hue >= 14.0) & (hue <= 66.0) & (sat >= 0.22)
        new_hue = np.where(target, (hue + 212.0) % 360.0, hue)
        new_sat = np.where(target, np.clip(sat * 1.06, 0.0, 1.0), sat)
    else:
        target = (~skin_mask) & (alpha > 0) & (hue >= 175.0) & (hue <= 268.0) & (sat >= 0.22)
        new_hue = np.where(target, (hue + 148.0) % 360.0, hue)
        new_sat = np.where(target, np.clip(sat * 1.08, 0.0, 1.0), sat)

    new_rgb = (hsv_to_rgb_np(new_hue, new_sat, val) * 255.0).astype(np.uint8)
    out = np.dstack([new_rgb, alpha])
    return Image.fromarray(out, mode="RGBA")


def compute_foot_anchor(im: Image.Image) -> tuple[int, int]:
    arr = np.array(im)
    alpha = arr[..., 3]
    ys, xs = np.where(alpha > 32)
    if len(ys) == 0:
        return im.width // 2, im.height
    bottom_y = int(ys.max())
    top_y = int(ys.min())
    body_h = max(1, bottom_y - top_y)
    # Compute horizontal center of mass from lower-torso/hip/thigh band (42%..78% down),
    # which stays immune to uneven boot heights and extended horizontal weapons!
    band_top = top_y + int(body_h * 0.42)
    band_bot = top_y + int(body_h * 0.78)
    band_xs = xs[(ys >= band_top) & (ys <= band_bot)]
    anchor_x = int(np.median(band_xs)) if len(band_xs) > 0 else int(np.median(xs))
    return anchor_x, bottom_y


def crop_hud_bust(portrait_rgba: Image.Image, size: int = 256, char_id: str = "") -> Image.Image:
    arr = np.array(portrait_rgba)
    opaque = arr[..., 3] > 32
    ys, xs = np.where(opaque)
    x0, x1 = int(xs.min()), int(xs.max())
    y0, y1 = int(ys.min()), int(ys.max())
    h = y1 - y0
    crop_h = int(h * 0.35)
    by0_offset = -6
    if char_id == "kirisame":
        # Kirisame leans forward with flowing braids trailing left; center crop on her upper head mass
        head_band = opaque[y0 : y0 + int(h * 0.24), :]
        col_mass = head_band.sum(axis=0)
        cx = int(np.argmax(col_mass)) if col_mass.max() > 0 else x0 + int((x1 - x0) * 0.62)
    elif char_id == "shione":
        crop_h = int(h * 0.29)
        by0_offset = int(h * 0.065)
        cx = x0 + int((x1 - x0) * 0.53)
    elif char_id == "serena":
        crop_h = int(h * 0.28)
        by0_offset = int(h * 0.075)
        cx = x0 + int((x1 - x0) * 0.51)
    else:
        # Bias slightly left of horizontal bbox center since weapons extend right
        cx = x0 + int((x1 - x0) * 0.44)
    half = int(crop_h * 0.52)
    bx0 = max(0, cx - half)
    bx1 = min(portrait_rgba.width, cx + half)
    if bx1 - bx0 < half * 2:
        bx0 = max(0, bx1 - half * 2)
    by0 = max(0, y0 + by0_offset)
    by1 = min(portrait_rgba.height, by0 + (bx1 - bx0))
    bust = portrait_rgba.crop((bx0, by0, bx1, by1))
    return bust.resize((size, size), Image.Resampling.LANCZOS)


def process_character(char_id: str) -> None:
    print(f"[Sprites] Processing {char_id}...")
    sprite_dir = os.path.join(IMG_OUT, f"{char_id}_sprites")
    os.makedirs(sprite_dir, exist_ok=True)

    # 1. Master Portrait & HUD Bust
    portrait_raw = Image.open(os.path.join(RAW_DIR, f"{char_id}_portrait.png"))
    portrait_clean = crop_to_content(clean_stray_components(remove_chroma_green(portrait_raw)), pad=8)
    target_ph = 960
    p_scale = target_ph / portrait_clean.height
    portrait = portrait_clean.resize((int(round(portrait_clean.width * p_scale)), target_ph), Image.Resampling.LANCZOS)
    portrait.save(os.path.join(IMG_OUT, f"{char_id}_portrait.png"))

    portrait_p2 = apply_p2_palette(portrait, char_id)
    portrait_p2.save(os.path.join(IMG_OUT, f"{char_id}_portrait_p2.png"))

    hud = crop_hud_bust(portrait, 256, char_id)
    hud.save(os.path.join(IMG_OUT, f"{char_id}_hud.png"))
    apply_p2_palette(hud, char_id).save(os.path.join(IMG_OUT, f"{char_id}_hud_p2.png"))

    # 2. Cut-in banner (1280x420 crisp eye/face horizontal strip)
    cutin_raw = Image.open(os.path.join(RAW_DIR, f"{char_id}_cutin.png")).convert("RGB")
    cw, ch = cutin_raw.size
    target_crop_h = int(cw * (420.0 / 1280.0))
    cy_mid = int(ch * (0.52 if char_id == "shione" else 0.45))
    y_top = max(0, cy_mid - target_crop_h // 2)
    y_bot = min(ch, y_top + target_crop_h)
    cutin = cutin_raw.crop((0, y_top, cw, y_bot)).resize((1280, 420), Image.Resampling.LANCZOS)
    cutin.save(os.path.join(IMG_OUT, f"{char_id}_cutin.png"))

    # 3. Extract 4 cells from sheet_a (and optional multi-sheet expansion for rin/lia)
    raw_sheet = Image.open(os.path.join(RAW_DIR, f"{char_id}_sheet_a.png"))
    rgba_sheet = remove_chroma_green(raw_sheet)
    cells = split_2x2_by_components(rgba_sheet, 0.54) if char_id == "serena" else split_2x2_sheet(rgba_sheet)

    def load_optional_sheet(suffix: str, smart_islands: bool = True) -> list[Image.Image] | None:
        path = os.path.join(RAW_DIR, f"{char_id}_{suffix}.png")
        if not os.path.exists(path):
            return None
        s_raw = Image.open(path)
        s_rgba = remove_chroma_green(s_raw)
        return split_2x2_smart_islands(s_rgba) if smart_islands else split_2x2_by_components(s_rgba, 0.50)

    rin_target_heights: dict[str, float] = {}
    lia_target_heights: dict[str, float] = {}

    if char_id == "rin":
        pose_dict: dict[str, Image.Image] = {
            "stance": cells[0],
            "guard": cells[1],
            "dash": cells[2],
            "aerial": cells[3],
        }
        rin_target_heights = {
            "stance": 520.0,
            "guard": 526.0,
            "dash": 472.0,
            "aerial": 526.0,
        }
        if b1 := load_optional_sheet("sheet_b1", smart_islands=False):
            pose_dict["atk_5l"] = b1[0]
            pose_dict["atk_5m"] = b1[1]
            pose_dict["atk_jm"] = b1[2]
            rin_target_heights.update({"atk_5l": 520.0, "atk_5m": 516.0, "atk_jm": 516.0})
        if b2 := load_optional_sheet("sheet_b2", smart_islands=False):
            pose_dict["atk_5h_prep"] = b2[0]
            pose_dict["atk_5h"] = b2[1]
            pose_dict["atk_2h"] = b2[2]
            pose_dict["atk_sp1"] = b2[3]
            rin_target_heights.update({
                "atk_5h_prep": 548.0,
                "atk_5h": 438.0,
                "atk_2h": 542.0,
                "atk_sp1": 452.0,
            })
        if c1 := load_optional_sheet("sheet_c1", smart_islands=False):
            pose_dict["crouch_real"] = c1[0]
            rin_target_heights["crouch_real"] = 472.0
        if c2 := load_optional_sheet("sheet_c2", smart_islands=False):
            pose_dict["atk_2l"] = c2[0]
            pose_dict["atk_2l_prep"] = c2[1]
            pose_dict["atk_2m"] = c2[2]
            pose_dict["atk_sp3_prep"] = c2[3]
            rin_target_heights.update({
                "atk_2l": 366.0,
                "atk_2l_prep": 384.0,
                "atk_2m": 412.0,
                "atk_sp3_prep": 368.0,
            })
        if c3 := load_optional_sheet("sheet_c3", smart_islands=False):
            pose_dict["atk_2m_smear_base"] = c3[2]
            rin_target_heights["atk_2m_smear_base"] = 412.0
        if d1 := load_optional_sheet("sheet_d1", smart_islands=False):
            pose_dict["atk_jh"] = d1[1]
            pose_dict["atk_sp2"] = d1[2]
            pose_dict["atk_sp3"] = d1[3]
            rin_target_heights.update({
                "atk_jh": 474.0,
                "atk_sp2": 580.0,
                "atk_sp3": 398.0,
            })
        if d2 := load_optional_sheet("sheet_d2", smart_islands=False):
            pose_dict["atk_jl"] = d2[0]
            pose_dict["atk_jh_prep"] = d2[2]
            rin_target_heights.update({"atk_jl": 468.0, "atk_jh_prep": 414.0})
        if sf := load_optional_sheet("sheet_f"):
            pose_dict["block_high"] = sf[0]
            pose_dict["hurt_real"] = sf[1]
            pose_dict["knockdown_real"] = sf[2]
            pose_dict["victory_real"] = sf[3]
            rin_target_heights.update({
                "block_high": 595.0,
                "hurt_real": 476.0,
                "victory_real": 528.0,
            })
        else:
            pose_dict["block_high"] = cells[1]
            pose_dict["victory_real"] = cells[1]
            rin_target_heights.update({"block_high": 526.0, "victory_real": 526.0})

        pose_dict["atk_super_0"] = pose_dict.get("atk_sp1", cells[1])
        rin_target_heights["atk_super_0"] = 452.0
        pose_dict["thrust"] = pose_dict.get("atk_5m", cells[1])
        rin_target_heights["thrust"] = 516.0
        portrait_target_h = 516.0
    elif char_id == "lia":
        pose_dict = {
            "stance": cells[0],
            "lunge": cells[1],
            "dash": cells[2],
            "aerial": cells[3],
        }
        lia_target_heights = {
            "stance": 540.0,
            "lunge": 522.0,
            "dash": 466.0,
            "aerial": 544.0,
        }
        # Ingest all 5 new hand-drawn sprite sheets (lia_sheet_b..f) — zero portrait mixing!
        if lb := load_optional_sheet("sheet_b"):
            pose_dict["atk_5l"], pose_dict["atk_5m"], pose_dict["atk_5h_prep"], pose_dict["atk_5h"] = lb
            lia_target_heights.update({"atk_5l": 506.0, "atk_5m": 484.0, "atk_5h_prep": 565.0, "atk_5h": 498.0})
        if lc := load_optional_sheet("sheet_c"):
            pose_dict["crouch_real"], pose_dict["atk_2l"], pose_dict["atk_2m"], pose_dict["atk_2h"] = lc
            lia_target_heights.update({"crouch_real": 442.0, "atk_2l": 412.0, "atk_2m": 395.0, "atk_2h": 678.0})
        if ld := load_optional_sheet("sheet_d"):
            pose_dict["atk_jl"], pose_dict["atk_jm"], pose_dict["atk_jh"], pose_dict["atk_sp3"] = ld
            lia_target_heights.update({"atk_jl": 505.0, "atk_jm": 515.0, "atk_jh": 536.0, "atk_sp3": 524.0})
        if le := load_optional_sheet("sheet_e"):
            pose_dict["atk_sp1"], pose_dict["atk_sp2_prep"], pose_dict["atk_sp2"], pose_dict["atk_super_0"] = le
            lia_target_heights.update({"atk_sp1": 538.0, "atk_sp2_prep": 472.0, "atk_sp2": 446.0, "atk_super_0": 628.0})
        if lf := load_optional_sheet("sheet_f"):
            pose_dict["block_high"], pose_dict["hurt_real"], pose_dict["knockdown_real"], pose_dict["victory_real"] = lf
            pose_dict["heroic"] = lf[3]
            lia_target_heights.update({"block_high": 496.0, "hurt_real": 536.0, "victory_real": 588.0, "heroic": 588.0})
        else:
            pose_dict["heroic"] = portrait_clean
            pose_dict["block_high"] = cells[0]
            pose_dict["victory_real"] = portrait_clean
            pose_dict["atk_super_0"] = portrait_clean
            lia_target_heights.update({"heroic": 548.0, "block_high": 540.0, "victory_real": 548.0, "atk_super_0": 548.0})
        portrait_target_h = 565.0
    else:
        # Enka / Kirisame / Shione / Serena 2x2 sheets contain: [TL: stance, TR: guard, BL: lunge, BR: heroic]
        # NEVER mix portrait_clean into gameplay sprites — keep all 6 poses from sheet_a at ONE uniform scale!
        dash_pose = crop_to_content(
            cells[2].rotate(-8.0, resample=Image.Resampling.BICUBIC, expand=True),
            pad=4,
        )
        aerial_src = cells[0] if char_id == "enka" else cells[1]
        pose_dict = {
            "stance": cells[0],
            "guard": cells[1],
            "lunge": cells[2],
            "heroic": cells[3],
            "dash": dash_pose,
            "aerial": aerial_src,
        }
        portrait_target_h = 525.0

    stance_h = max(100, pose_dict["stance"].height)
    if char_id == "enka":
        uniform_scale = 520.0 / float(stance_h)
    elif char_id == "kirisame":
        # Anchor Kirisame scale to upright heroic height (540px) so crouched stance (430px) & upright poses share exact 1:1 head/body proportions!
        uniform_scale = 540.0 / float(max(100, pose_dict["heroic"].height))
    elif char_id == "shione":
        uniform_scale = 525.0 / float(max(100, pose_dict["heroic"].height))
    elif char_id == "serena":
        uniform_scale = 545.0 / float(max(100, pose_dict["heroic"].height))
    else:
        uniform_scale = 520.0 / float(stance_h)

    meta: dict[str, dict] = {}
    for pose_name, cell in pose_dict.items():
        if char_id not in ("rin", "lia"):
            pose_scale = uniform_scale
        elif pose_name == "knockdown_real":
            kd_target_w = 650.0 if char_id == "lia" else 630.0
            pose_scale = kd_target_w / float(max(120, cell.width))
        elif char_id == "rin" and pose_name in rin_target_heights:
            pose_scale = rin_target_heights[pose_name] / float(max(80, cell.height))
        elif char_id == "lia" and pose_name in lia_target_heights:
            pose_scale = lia_target_heights[pose_name] / float(max(80, cell.height))
        elif pose_name in ("thrust", "heroic"):
            pose_scale = portrait_target_h / float(max(100, cell.height))
        else:
            pose_scale = uniform_scale
            scaled_h = cell.height * pose_scale
            if scaled_h > 620.0:
                pose_scale *= 600.0 / scaled_h
            elif scaled_h < 420.0:
                pose_scale *= 455.0 / scaled_h

        nw = max(16, int(round(cell.width * pose_scale)))
        nh = max(16, int(round(cell.height * pose_scale)))
        resized = cell.resize((nw, nh), Image.Resampling.LANCZOS)
        resized_p2 = apply_p2_palette(resized, char_id)

        f1 = f"{pose_name}.png"
        f2 = f"{pose_name}_p2.png"
        atomic_save_png(resized, os.path.join(sprite_dir, f1))
        atomic_save_png(resized_p2, os.path.join(sprite_dir, f2))

        if pose_name == "knockdown_real":
            arr_kd = np.array(resized)
            ys_kd, xs_kd = np.where(arr_kd[..., 3] > 28)
            ax = int(np.median(xs_kd)) if len(xs_kd) else nw // 2
            bw_kd = max(1, int(xs_kd.max()) - int(xs_kd.min())) if len(xs_kd) else nw
            tmask = (xs_kd >= int(xs_kd.min()) + bw_kd * 0.14) & (xs_kd <= int(xs_kd.min()) + bw_kd * 0.78) if len(xs_kd) else []
            ay = min(nh - 4, int(np.percentile(ys_kd[tmask], 95))) if len(xs_kd) and np.any(tmask) else nh - 6
        else:
            ax, ay = compute_foot_anchor(resized)
        meta[pose_name] = {
            "file": f1,
            "fileP2": f2,
            "width": nw,
            "height": nh,
            "anchorX": ax,
            "anchorY": ay,
        }
        print(f"    {pose_name:12s} -> {nw}x{nh} anchor=({ax},{ay})")

    with open(os.path.join(sprite_dir, "meta.json"), "w", encoding="utf-8") as fp:
        json.dump(meta, fp, indent=2)


def process_stage_and_keyart() -> None:
    print("[Sprites] Processing Key Art & Stage layers...")
    keyart = Image.open(os.path.join(RAW_DIR, "keyart_title.png")).convert("RGB")
    keyart.resize((1920, 1080), Image.Resampling.LANCZOS).save(os.path.join(IMG_OUT, "keyart_title.png"))

    sky = Image.open(os.path.join(RAW_DIR, "stage_sky.png")).convert("RGB")
    sky.resize((1920, 1080), Image.Resampling.LANCZOS).save(os.path.join(IMG_OUT, "stage_sky.png"))

    floor = Image.open(os.path.join(RAW_DIR, "stage_floor.png")).convert("RGB")
    floor.resize((1024, 1024), Image.Resampling.LANCZOS).save(os.path.join(IMG_OUT, "stage_floor.png"))

    mid_raw = Image.open(os.path.join(RAW_DIR, "stage_midground.png"))
    mid_rgba = remove_chroma_green(mid_raw, aggressive_pockets=True)
    arr = np.array(mid_rgba)
    arr[-4:, :, 3] = 0
    mid_clean = Image.fromarray(arr, mode="RGBA").resize((1920, 1080), Image.Resampling.LANCZOS)
    mid_clean.save(os.path.join(IMG_OUT, "stage_midground.png"))
    print("[Sprites] Stage & Key Art processed!")


def process_stage2() -> None:
    print("[Sprites] Processing Stage 2 (skybridge) layers...")
    sky2 = Image.open(os.path.join(RAW_DIR, "stage2_sky.png")).convert("RGB")
    sky2.resize((1920, 1080), Image.Resampling.LANCZOS).save(os.path.join(IMG_OUT, "stage2_sky.png"))

    floor2 = Image.open(os.path.join(RAW_DIR, "stage2_floor.png")).convert("RGB")
    floor2.resize((1024, 1024), Image.Resampling.LANCZOS).save(os.path.join(IMG_OUT, "stage2_floor.png"))

    mid2_raw = Image.open(os.path.join(RAW_DIR, "stage2_midground.png"))
    mid2_rgba = remove_chroma_green(mid2_raw, aggressive_pockets=True, strict_neon=True)
    arr = np.array(mid2_rgba)
    arr[-4:, :, 3] = 0
    mid2_clean = Image.fromarray(arr, mode="RGBA").resize((1920, 1080), Image.Resampling.LANCZOS)
    mid2_clean.save(os.path.join(IMG_OUT, "stage2_midground.png"))
    print("[Sprites] Stage 2 processed cleanly!")


def process_stage3() -> None:
    print("[Sprites] Processing Stage 3 (sanctum) layers...")
    sky3 = Image.open(os.path.join(RAW_DIR, "stage3_sky.png")).convert("RGB")
    sky3.resize((1920, 1080), Image.Resampling.LANCZOS).save(os.path.join(IMG_OUT, "stage3_sky.png"))

    floor3 = Image.open(os.path.join(RAW_DIR, "stage3_floor.png")).convert("RGB")
    floor3.resize((1024, 1024), Image.Resampling.LANCZOS).save(os.path.join(IMG_OUT, "stage3_floor.png"))

    mid3_raw = Image.open(os.path.join(RAW_DIR, "stage3_midground.png"))
    mid3_rgba = remove_chroma_green(mid3_raw, aggressive_pockets=True, strict_neon=True)
    arr = np.array(mid3_rgba)
    arr[-4:, :, 3] = 0
    mid3_clean = Image.fromarray(arr, mode="RGBA").resize((1920, 1080), Image.Resampling.LANCZOS)
    mid3_clean.save(os.path.join(IMG_OUT, "stage3_midground.png"))
    print("[Sprites] Stage 3 processed cleanly!")


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description="Process chroma sprites and stages.")
    parser.add_argument("--chars", nargs="*", default=None, help="Character IDs to process (default: rin lia)")
    parser.add_argument("--stage1", action="store_true", help="Process stage 1 & keyart")
    parser.add_argument("--stage2", action="store_true", help="Process stage 2 (skybridge)")
    parser.add_argument("--stage3", action="store_true", help="Process stage 3 (sanctum)")
    args = parser.parse_args()

    if args.chars is None and not args.stage1 and not args.stage2 and not args.stage3:
        process_stage_and_keyart()
        process_character("rin")
        process_character("lia")
    else:
        if args.stage1:
            process_stage_and_keyart()
        if args.stage2:
            process_stage2()
        if args.stage3:
            process_stage3()
        for cid in (args.chars or []):
            process_character(cid)
    print("[Sprites] Requested sprite & stage assets processed successfully!")
