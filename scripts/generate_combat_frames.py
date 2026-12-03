import argparse
import json
import math
import os
import sys
import numpy as np
from PIL import Image, ImageDraw

sys.path.insert(0, os.path.dirname(__file__))
from process_sprites import apply_p2_palette, atomic_save_png
from generate_locomotion_frames import (
    apply_upper_lean,
    crop_and_anchor,
    pad_sprite,
    smoothstep,
    warp_rgba,
)

IMG_OUT = os.path.join("public", "assets", "images")
RAW_DIR = "raw_assets"


def drop_and_lean_grounded(
    im: Image.Image,
    anchor_x: int,
    anchor_y: int,
    y_hip: float,
    y_knee: float,
    y_foot: float,
    x_split: float,
    drop_px: float,
    lean_rad: float,
    knee_bow: float = 20.0,
    front_foot_dx: float = 0.0,
    back_foot_dx: float = 0.0,
    min_leg_x: float = 0.0,
) -> tuple[Image.Image, int, int]:
    """
    Lower and/or lean upper body rigidly (1:1 undistorted head/weapon!) while
    compressing legs smoothly down to pinned boots on the floor.
    """
    pad_arr, px, py = pad_sprite(im, pad_x=130, pad_top=70, pad_bot=55)
    h, w, _ = pad_arr.shape
    Y, X = np.mgrid[0:h, 0:w].astype(np.float32)

    ax_c = anchor_x + px
    ay_c = anchor_y + py
    hip_out_y = py + y_hip + drop_px

    w_up_out = 1.0 - smoothstep(hip_out_y - 24.0, hip_out_y + 18.0, Y)
    if min_leg_x > 0:
        diag_x = px + min_leg_x - 0.82 * np.maximum(0.0, Y - hip_out_y)
        w_leg_guard = smoothstep(diag_x - 5.0, diag_x + 5.0, X)
        w_body_out = np.maximum(w_up_out, 1.0 - w_leg_guard)
    else:
        w_leg_guard = np.ones_like(X)
        w_body_out = w_up_out

    lean_dx, lean_dy = apply_upper_lean(X, Y, ax_c, hip_out_y, lean_rad, w_body_out)
    dy_leg_grad = drop_px * (1.0 - smoothstep(hip_out_y - 6.0, py + y_foot - 14.0, Y))

    knee_y_out = py + y_knee + drop_px * 0.45
    w_knee_out = (
        np.exp(-((Y - knee_y_out) / 48.0) ** 2)
        * smoothstep(hip_out_y - 8.0, hip_out_y + 22.0, Y)
        * w_leg_guard
    )
    split_c = px + x_split
    w_left_all = (1.0 - smoothstep(split_c - 20.0, split_c + 20.0, X)) * smoothstep(hip_out_y - 8.0, py + y_foot - 12.0, Y) * w_leg_guard
    w_right_all = smoothstep(split_c - 20.0, split_c + 20.0, X) * smoothstep(hip_out_y - 8.0, py + y_foot - 12.0, Y) * w_leg_guard

    w_l_knee = (1.0 - smoothstep(split_c - 20.0, split_c + 20.0, X)) * w_knee_out
    w_r_knee = smoothstep(split_c - 20.0, split_c + 20.0, X) * w_knee_out

    dx = (
        (-knee_bow * w_l_knee + knee_bow * w_r_knee)
        + back_foot_dx * w_left_all
        + front_foot_dx * w_right_all
        + lean_dx
    )
    dy = drop_px * w_body_out + dy_leg_grad * (1.0 - w_body_out) + lean_dy
    warped = warp_rgba(pad_arr, dx, dy)
    return crop_and_anchor(warped, ax_c, ay_c, grounded=True)


def rotate_air_pose(
    im: Image.Image,
    anchor_x: int,
    anchor_y: int,
    pivot_rel_y: float,
    angle_rad: float,
    hair_dy: float = 0.0,
    squash_x: float = 1.0,
    squash_y: float = 1.0,
    bottom_pad: float | None = None,
) -> tuple[Image.Image, int, int]:
    """Rotate air pose around center of mass; optionally keep X centered and bottom near f.y."""
    if abs(squash_x - 1.0) > 1e-3 or abs(squash_y - 1.0) > 1e-3:
        nw = max(1, int(round(im.width * squash_x)))
        nh = max(1, int(round(im.height * squash_y)))
        work_im = im.resize((nw, nh), resample=Image.Resampling.BICUBIC)
        sax = int(round(anchor_x * squash_x))
        say = int(round(anchor_y * squash_y))
    else:
        work_im = im
        sax = anchor_x
        say = anchor_y

    # Add subtle trailing hair wave before exact rigid rotation
    pad_arr, px, py = pad_sprite(work_im, pad_x=40, pad_top=40, pad_bot=40)
    h, w, _ = pad_arr.shape
    Y, X = np.mgrid[0:h, 0:w].astype(np.float32)
    ax_c = sax + px
    if abs(hair_dy) > 0.1:
        w_trail = 1.0 - smoothstep(ax_c - 90.0, ax_c + 10.0, X)
        pad_arr = warp_rgba(pad_arr, np.zeros_like(X), hair_dy * w_trail)

    # Embed inside centered canvas around pivot so Image.rotate preserves exact anchor offset
    src_im = Image.fromarray(pad_arr, mode="RGBA")
    piv_x = sax + px
    piv_y = say + py + pivot_rel_y
    rad = max(piv_x, src_im.width - piv_x, piv_y, src_im.height - piv_y) + 32
    sq = Image.new("RGBA", (int(rad * 2), int(rad * 2)), (0, 0, 0, 0))
    sq.paste(src_im, (int(rad - piv_x), int(rad - piv_y)), src_im)

    # Pillow rotates counterclockwise for positive degrees; positive angle_rad = lean forward (clockwise)
    deg = -math.degrees(angle_rad)
    rot_sq = sq.rotate(deg, resample=Image.Resampling.BICUBIC, expand=False)
    rot_arr = np.array(rot_sq)
    if bottom_pad is not None:
        ys_r, xs_r = np.where(rot_arr[..., 3] > 28)
        if len(xs_r) > 0:
            rot_ax = float(np.median(xs_r))
            bw_r = max(1, int(xs_r.max()) - int(xs_r.min()))
            core_mask = (xs_r >= int(xs_r.min()) + bw_r * 0.14) & (xs_r <= int(xs_r.min()) + bw_r * 0.86)
            base_y = float(np.percentile(ys_r[core_mask], 96)) if np.any(core_mask) else float(ys_r.max())
            rot_ay = min(float(ys_r.max()) - 2.0, base_y - float(bottom_pad))
        else:
            rot_ax = float(rad)
            rot_ay = float(rad)
    else:
        ca, sa = math.cos(angle_rad), math.sin(angle_rad)
        foot_dx = (sax + px) - piv_x
        foot_dy = (say + py) - piv_y
        rot_ax = rad + foot_dx * ca - foot_dy * sa
        rot_ay = rad + foot_dx * sa + foot_dy * ca
    return crop_and_anchor(rot_arr, rot_ax, rot_ay, grounded=False)


def build_grounded_recoil(
    im: Image.Image,
    anchor_x: int,
    anchor_y: int,
    angle_deg: float,
    squash_x: float = 1.0,
    squash_y: float = 1.0,
    rear_pivot_dx: float = -45.0,
    shift_x: float = 0.0,
) -> tuple[Image.Image, int, int]:
    """
    Create a completely coherent, kink-free grounded recoil pose by uniformly
    scaling the intact body/weapon sprite and rotating rigidly around the rear ankle.
    Positive angle_deg rotates counterclockwise (head/torso whipping backward).
    """
    if abs(squash_x - 1.0) > 1e-3 or abs(squash_y - 1.0) > 1e-3:
        new_w = max(1, int(round(im.width * squash_x)))
        new_h = max(1, int(round(im.height * squash_y)))
        src = im.resize((new_w, new_h), resample=Image.Resampling.BICUBIC)
        sax = anchor_x * squash_x
        say = anchor_y * squash_y
    else:
        src = im.convert("RGBA")
        sax = float(anchor_x)
        say = float(anchor_y)

    piv_x = sax + rear_pivot_dx
    piv_y = say - 12.0
    rad = int(math.ceil(max(piv_x, src.width - piv_x, piv_y, src.height - piv_y))) + 48
    sq = Image.new("RGBA", (rad * 2, rad * 2), (0, 0, 0, 0))
    sq.paste(src, (int(round(rad - piv_x)), int(round(rad - piv_y))), src)

    rot_sq = sq.rotate(angle_deg, resample=Image.Resampling.BICUBIC, expand=False)
    rot_arr = np.array(rot_sq)
    # Rotating foot anchor counterclockwise by +angle_deg
    th = -math.radians(angle_deg)
    ca, sa = math.cos(th), math.sin(th)
    dx = sax - piv_x
    dy = say - piv_y
    rot_ax = rad + dx * ca - dy * sa + shift_x
    rot_ay = rad + dx * sa + dy * ca
    out_im, out_ax, out_ay = crop_and_anchor(rot_arr, rot_ax, rot_ay, grounded=True)
    return out_im, out_ax, out_ay


def _lay_flat_pose(
    im: Image.Image,
    y_hip: float,
    rot_deg: float,
    flatten_y: float,
    stretch_x: float,
    converge_legs: bool = False,
    x_split: float = 188.0,
    y_foot: float = 530.0,
) -> tuple[Image.Image, int, int]:
    """
    Lay fighter completely flat (0 deg horizontal) along the stone floor:
    optionally converges wide stance legs, rotates +96 deg CCW so head and boots
    rest level, applies gravity settle resize, and tucks loose hair/cape tips up
    onto the horizontal floor line so anchorY sits directly under back/hips/heels.
    """
    pad_arr, px, py = pad_sprite(im, pad_x=72, pad_top=48, pad_bot=48)
    h, w, _ = pad_arr.shape
    Y, X = np.mgrid[0:h, 0:w].astype(np.float32)
    piv_y = py + y_hip

    if converge_legs:
        split_c = px + x_split
        y_foot_c = py + y_foot
        w_y = smoothstep(piv_y - 14.0, y_foot_c - 18.0, Y)
        w_right = smoothstep(split_c - 16.0, split_c + 48.0, X)
        w_left = 1.0 - smoothstep(split_c - 22.0, split_c + 14.0, X)
        dx_conv = (-116.0 * w_right + 28.0 * w_left) * w_y
        dy_conv = (-12.0 * w_right) * w_y
        base_arr = warp_rgba(pad_arr, dx_conv, dy_conv)
    else:
        w_lower = smoothstep(piv_y - 10.0, piv_y + 130.0, Y)
        base_arr = warp_rgba(pad_arr, 24.0 * w_lower, -16.0 * w_lower)

    base_im = Image.fromarray(base_arr, mode="RGBA")
    fallen_im = base_im.rotate(rot_deg, resample=Image.Resampling.BICUBIC, expand=True)

    sw = max(1, int(round(fallen_im.width * stretch_x)))
    sh = max(1, int(round(fallen_im.height * flatten_y)))
    flat_im = fallen_im.resize((sw, sh), resample=Image.Resampling.BICUBIC)
    arr = np.array(flat_im)

    alpha = arr[..., 3]
    ys, xs = np.where(alpha > 28)
    if len(ys) == 0:
        return flat_im, sw // 2, sh - 4

    x0_b, x1_b = int(xs.min()), int(xs.max())
    bw = max(1, x1_b - x0_b)

    # Gently tuck loose left hair ribbons & lower drape up so silhouette looks grounded on flat stone
    ah, aw, _ = arr.shape
    YY, XX = np.mgrid[0:ah, 0:aw].astype(np.float32)
    y_body_ref = int(np.percentile(ys[(xs >= x0_b + bw * 0.20) & (xs <= x0_b + bw * 0.65)], 68)) if bw > 20 else int(np.percentile(ys, 70))
    if int(ys.max()) > y_body_ref + 16:
        w_hang_x = 1.0 - smoothstep(x0_b + bw * 0.35, x0_b + bw * 0.72, XX)
        below = np.maximum(0.0, YY - float(y_body_ref - 14))
        dy_settle = -0.58 * below * w_hang_x
        arr = warp_rgba(arr, np.zeros_like(XX), dy_settle)
        alpha = arr[..., 3]
        ys, xs = np.where(alpha > 28)

    pad = 4
    x0 = max(0, int(xs.min()) - pad)
    x1 = min(arr.shape[1], int(xs.max()) + 1 + pad)
    y0 = max(0, int(ys.min()) - pad)
    y1 = min(arr.shape[0], int(ys.max()) + 1 + pad)
    crop = Image.fromarray(arr[y0:y1, x0:x1], mode="RGBA")
    body_ax = int(np.median(xs)) - x0

    # Pin anchorY right under the resting torso/back/hip plane (not suspended by a dangling sleeve, hand, or spear tip!)
    crop_bw = max(1, int(xs.max()) - int(xs.min()))
    torso_mask = (xs >= int(xs.min()) + crop_bw * 0.16) & (xs <= int(xs.min()) + crop_bw * 0.66)
    torso_floor = int(np.percentile(ys[torso_mask], 76)) if np.any(torso_mask) else int(np.percentile(ys, 80))
    body_ay = min(int(ys.max()) - y0, max(torso_floor - y0, int(ys.max()) - y0 - 48))
    return crop, body_ax, body_ay


def build_knockdown_ground(
    im: Image.Image,
    anchor_x: int,
    anchor_y: int,
    y_hip: float,
    converge_legs: bool = False,
    x_split: float = 188.0,
    y_foot: float = 530.0,
    rot_deg: float = 95.0,
) -> tuple[Image.Image, int, int]:
    """Completely flat lying-down rest pose parallel to the shrine floor."""
    return _lay_flat_pose(
        im,
        y_hip=y_hip,
        rot_deg=rot_deg,
        flatten_y=0.85,
        stretch_x=1.04,
        converge_legs=converge_legs,
        x_split=x_split,
        y_foot=y_foot,
    )


def build_knockdown_slam(
    im: Image.Image,
    anchor_x: int,
    anchor_y: int,
    y_hip: float,
    converge_legs: bool = False,
    x_split: float = 188.0,
    y_foot: float = 530.0,
    rot_deg: float = 97.0,
) -> tuple[Image.Image, int, int]:
    """Flattened floor-impact bounce pose on first slam into stone tiles."""
    return _lay_flat_pose(
        im,
        y_hip=y_hip,
        rot_deg=rot_deg,
        flatten_y=0.72,
        stretch_x=1.09,
        converge_legs=converge_legs,
        x_split=x_split,
        y_foot=y_foot,
    )


def measure_weapon_tip(im: Image.Image, ax: int, ay: int) -> tuple[int, int]:
    a = np.array(im)[..., 3] > 36
    ys, xs = np.where(a)
    if len(xs) == 0:
        return 180, -240
    max_x = int(xs.max())
    tip_ys = ys[xs >= max_x - 14]
    tip_y = int(np.median(tip_ys))
    return max_x - ax, tip_y - ay


def generate_character_combat(char_id: str) -> None:
    print(f"[CombatFrames] Generating 22 dedicated combat/damage poses for {char_id}...")
    sprite_dir = os.path.join(IMG_OUT, f"{char_id}_sprites")
    meta_path = os.path.join(sprite_dir, "meta.json")
    with open(meta_path, "r", encoding="utf-8") as fp:
        meta = json.load(fp)

    def load(name: str) -> tuple[Image.Image, int, int]:
        info = meta[name]
        return (
            Image.open(os.path.join(sprite_dir, info["file"])).convert("RGBA"),
            int(info["anchorX"]),
            int(info["anchorY"]),
        )

    def load_opt(name: str, fallback: str) -> tuple[Image.Image, int, int]:
        key = name if name in meta else fallback
        return load(key)

    def variant(
        src: tuple[Image.Image, int, int],
        angle_deg: float = 0.0,
        squash_x: float = 1.0,
        squash_y: float = 1.0,
        shift_x: float = 0.0,
        grounded: bool = True,
    ) -> tuple[Image.Image, int, int]:
        im, ax, ay = src
        if grounded:
            return build_grounded_recoil(
                im, ax, ay,
                angle_deg=angle_deg,
                squash_x=squash_x,
                squash_y=squash_y,
                rear_pivot_dx=-28.0,
                shift_x=shift_x,
            )
        # Airborne rigid clean scale + tiny angle adjustment
        nw = max(16, int(round(im.width * squash_x)))
        nh = max(16, int(round(im.height * squash_y)))
        scaled = im.resize((nw, nh), resample=Image.Resampling.BICUBIC)
        return rotate_air_pose(scaled, int(round(ax * squash_x)), int(round(ay * squash_y)), -nh * 0.44, -math.radians(angle_deg), hair_dy=-angle_deg * 0.6)

    stance_im, st_ax, st_ay = load("stance")
    dash_im, da_ax, da_ay = load("dash")
    aerial_im, ae_ax, ae_ay = load("aerial")
    crouch_im, cr_ax, cr_ay = load("crouch_0")

    poses: dict[str, tuple[Image.Image, int, int]] = {}

    if char_id == "rin":
        guard_im, gu_ax, gu_ay = load("guard")
        crouch_real = load_opt("crouch_real", "crouch_0")

        # Hand-drawn base pairs from sheet_b1..d2 (with safe fallbacks)
        p_5l = load_opt("atk_5l", "stance")
        p_5m = load_opt("atk_5m", "thrust")
        p_5h_prep = load_opt("atk_5h_prep", "guard")
        p_5h = load_opt("atk_5h", "atk_5m")
        p_2l_prep = load_opt("atk_2l_prep", "crouch_real")
        p_2l = load_opt("atk_2l", "crouch_real")
        p_2m = load_opt("atk_2m", "crouch_real")
        p_2m_smear_base = load_opt("atk_2m_smear_base", "atk_2m")
        p_2h = load_opt("atk_2h", "atk_5h_prep")
        p_jl = load_opt("atk_jl", "aerial")
        p_jm = load_opt("atk_jm", "atk_jl")
        p_jh_prep = load_opt("atk_jh_prep", "aerial")
        p_jh = load_opt("atk_jh", "aerial")
        p_sp1 = load_opt("atk_sp1", "atk_5m")
        p_sp2 = load_opt("atk_sp2", "aerial")
        p_sp3_prep = load_opt("atk_sp3_prep", "crouch_real")
        p_sp3 = load_opt("atk_sp3", "dash")
        p_block = load_opt("block_high", "guard")

        # Multi-frame move timeline variants (subtle squash/coil/smear — zero broken limb warps!)
        poses["atk_5l_prep"] = variant(p_5l, angle_deg=4.5, squash_x=0.97, squash_y=1.02, shift_x=-6.0)
        poses["atk_5l"] = p_5l
        poses["atk_5l_follow"] = variant(p_5l, angle_deg=-3.5, squash_x=1.02, squash_y=0.98, shift_x=4.0)

        poses["atk_5m_prep"] = variant(p_5m, angle_deg=6.0, squash_x=0.96, squash_y=1.02, shift_x=-10.0)
        poses["atk_5m_smear"] = variant(p_5m, angle_deg=-5.0, squash_x=1.06, squash_y=0.96, shift_x=12.0)
        poses["atk_5m"] = p_5m
        poses["atk_5m_follow"] = variant(p_5m, angle_deg=-2.5, squash_x=1.01, squash_y=0.98, shift_x=6.0)

        poses["atk_5h_coil"] = variant(p_5h_prep, angle_deg=7.0, squash_x=0.97, squash_y=0.98, shift_x=-12.0)
        poses["atk_5h_prep"] = p_5h_prep
        poses["atk_5h_smear"] = variant(p_5h, angle_deg=-5.5, squash_x=1.06, squash_y=0.95, shift_x=14.0)
        poses["atk_5h"] = p_5h
        poses["atk_5h_follow"] = variant(p_5h, angle_deg=-2.0, squash_x=1.02, squash_y=0.98, shift_x=6.0)
        poses["atk_5h_settle"] = variant(stance_im_pair := (stance_im, st_ax, st_ay), angle_deg=-4.5, squash_x=1.02, squash_y=0.97, shift_x=4.0)

        poses["atk_2l_prep"] = p_2l_prep
        poses["atk_2l"] = p_2l
        poses["atk_2l_follow"] = variant(p_2l, angle_deg=-3.0, squash_x=1.02, squash_y=0.98, shift_x=4.0)

        poses["atk_2m_prep"] = variant(crouch_real, angle_deg=5.0, squash_x=0.97, squash_y=0.99, shift_x=-8.0)
        poses["atk_2m_smear"] = variant(p_2m_smear_base, angle_deg=-3.0, squash_x=1.05, squash_y=0.97, shift_x=10.0)
        poses["atk_2m"] = p_2m
        poses["atk_2m_follow"] = variant(p_2m, angle_deg=-1.5, squash_x=1.0, squash_y=1.0, shift_x=4.0)

        poses["atk_2h_prep"] = variant(crouch_real, angle_deg=6.0, squash_x=0.98, squash_y=0.95, shift_x=-6.0)
        poses["atk_2h_smear"] = variant(p_2h, angle_deg=-4.0, squash_x=0.97, squash_y=1.05, shift_x=6.0)
        poses["atk_2h"] = p_2h
        poses["atk_2h_follow"] = variant(p_2h, angle_deg=2.5, squash_x=1.0, squash_y=1.0, shift_x=2.0)

        poses["atk_jl_prep"] = (aerial_im, ae_ax, ae_ay)
        poses["atk_jl"] = p_jl
        poses["atk_jm_prep"] = variant(p_jm, angle_deg=6.0, squash_x=0.97, squash_y=1.0, grounded=False)
        poses["atk_jm"] = p_jm
        poses["atk_jh_prep"] = p_jh_prep
        poses["atk_jh_smear"] = variant(p_jh, angle_deg=-6.0, squash_x=1.05, squash_y=0.97, grounded=False)
        poses["atk_jh"] = p_jh

        poses["atk_sp1_prep"] = variant(p_sp1, angle_deg=6.0, squash_x=0.97, squash_y=1.01, shift_x=-8.0)
        poses["atk_sp1"] = p_sp1
        poses["atk_sp1_follow"] = variant(p_sp1, angle_deg=-3.5, squash_x=1.02, squash_y=0.98, shift_x=6.0)

        poses["atk_sp2_prep"] = p_sp3_prep
        poses["atk_sp2_0"] = variant(p_sp2, angle_deg=4.0, squash_x=0.97, squash_y=1.04, grounded=False)
        poses["atk_sp2"] = p_sp2
        poses["atk_sp2_1"] = variant(p_sp2, angle_deg=-4.5, squash_x=0.96, squash_y=1.06, grounded=False)

        poses["atk_sp3_prep"] = p_sp3_prep
        poses["atk_sp3"] = p_sp3
        poses["atk_sp3_follow"] = variant(p_sp3, angle_deg=-3.5, squash_x=1.04, squash_y=0.97, shift_x=8.0)

        # Defense: Guard Impact Recoil + Low Crouch Guard
        poses["block_high"] = p_block
        poses["block_high_hit"] = variant(p_block, angle_deg=5.8, squash_x=0.97, squash_y=1.02, shift_x=-8.0)
        poses["block_low"] = variant(crouch_real, angle_deg=3.5, squash_x=0.98, squash_y=0.99, shift_x=-4.0)
        poses["block_low_hit"] = variant(crouch_real, angle_deg=7.5, squash_x=0.96, squash_y=0.97, shift_x=-10.0)

        # Legacy move-pose aliases
        poses["atk_windup"] = poses["atk_5l_prep"]
        poses["atk_light"] = poses["atk_5l"]
        poses["atk_mid"] = poses["atk_5m"]
        poses["atk_heavy_prep"] = poses["atk_5h_prep"]
        poses["atk_heavy_cleave"] = poses["atk_5h"]
        poses["atk_crouch_low"] = poses["atk_2m"]
        poses["atk_crouch_up"] = poses["atk_2h"]
        poses["atk_air_slash"] = poses["atk_jm"]
        poses["atk_special_up"] = poses["atk_sp2"]
        poses["atk_special_fwd"] = poses["atk_sp3"]

        # Hurt, Flat Knockdown & 4-stage Wakeup (auto-uses real hurt/knockdown when rin_sheet_f exists)
        hurt_src = load_opt("hurt_real", "guard")
        if "hurt_real" in meta:
            poses["hurt_snap"] = variant(hurt_src, angle_deg=7.5, squash_x=1.01, squash_y=0.98, shift_x=12.0)
            poses["hurt_heavy"] = variant(hurt_src, angle_deg=4.5, squash_x=1.03, squash_y=0.95, shift_x=8.0)
            poses["hurt_reel_1"] = variant(hurt_src, angle_deg=5.5, squash_x=1.04, squash_y=0.94, shift_x=10.0)
            poses["hurt_light"] = variant(hurt_src, angle_deg=2.5, squash_x=1.01, squash_y=0.97, shift_x=6.0)
            poses["hurt_reel_2"] = variant(hurt_src, angle_deg=1.5, squash_x=1.01, squash_y=0.98, shift_x=4.0)
            poses["hurt_recover"] = variant(guard_im_pair := (guard_im, gu_ax, gu_ay), angle_deg=3.0, squash_x=1.01, squash_y=0.98, shift_x=3.0)
            poses["hurt_air_up"] = rotate_air_pose(hurt_src[0], hurt_src[1], hurt_src[2], -230, -0.42, hair_dy=28.0, squash_x=0.97, squash_y=1.04, bottom_pad=14)
            poses["hurt_air"] = rotate_air_pose(hurt_src[0], hurt_src[1], hurt_src[2], -230, -0.84, hair_dy=16.0, squash_x=1.01, squash_y=0.99, bottom_pad=10)
            poses["hurt_air_down"] = rotate_air_pose(hurt_src[0], hurt_src[1], hurt_src[2], -230, -1.26, hair_dy=-26.0, squash_x=1.03, squash_y=0.96, bottom_pad=6)
        else:
            poses["hurt_snap"] = build_grounded_recoil(guard_im, gu_ax, gu_ay, angle_deg=13.5, squash_x=1.01, squash_y=0.98, rear_pivot_dx=-50.0, shift_x=18.0)
            poses["hurt_heavy"] = build_grounded_recoil(guard_im, gu_ax, gu_ay, angle_deg=10.5, squash_x=1.04, squash_y=0.93, rear_pivot_dx=-50.0, shift_x=14.0)
            poses["hurt_reel_1"] = build_grounded_recoil(guard_im, gu_ax, gu_ay, angle_deg=11.5, squash_x=1.05, squash_y=0.92, rear_pivot_dx=-50.0, shift_x=16.0)
            poses["hurt_light"] = build_grounded_recoil(guard_im, gu_ax, gu_ay, angle_deg=8.5, squash_x=1.02, squash_y=0.96, rear_pivot_dx=-50.0, shift_x=10.0)
            poses["hurt_reel_2"] = build_grounded_recoil(guard_im, gu_ax, gu_ay, angle_deg=6.0, squash_x=1.02, squash_y=0.96, rear_pivot_dx=-50.0, shift_x=7.0)
            poses["hurt_recover"] = build_grounded_recoil(guard_im, gu_ax, gu_ay, angle_deg=2.8, squash_x=1.01, squash_y=0.98, rear_pivot_dx=-50.0, shift_x=3.0)
            poses["hurt_air_up"] = rotate_air_pose(guard_im, gu_ax, gu_ay, -230, -0.42, hair_dy=28.0, squash_x=0.97, squash_y=1.04, bottom_pad=14)
            poses["hurt_air"] = rotate_air_pose(guard_im, gu_ax, gu_ay, -230, -0.84, hair_dy=16.0, squash_x=1.01, squash_y=0.99, bottom_pad=10)
            poses["hurt_air_down"] = rotate_air_pose(guard_im, gu_ax, gu_ay, -230, -1.26, hair_dy=-26.0, squash_x=1.03, squash_y=0.96, bottom_pad=6)

        if "knockdown_real" in meta:
            kd_im, kd_ax, kd_ay = load("knockdown_real")
            kd_sw = max(16, int(round(kd_im.width * 1.05)))
            kd_sh = max(16, int(round(kd_im.height * 0.84)))
            poses["knockdown_slam"] = (kd_im.resize((kd_sw, kd_sh), Image.Resampling.BICUBIC), int(round(kd_ax * 1.05)), int(round(kd_ay * 0.84)))
            poses["knockdown_ground"] = (kd_im, kd_ax, kd_ay)
        else:
            poses["knockdown_slam"] = build_knockdown_slam(guard_im, gu_ax, gu_ay, 298, converge_legs=True, x_split=188.0, y_foot=534.0, rot_deg=93.5)
            poses["knockdown_ground"] = build_knockdown_ground(guard_im, gu_ax, gu_ay, 298, converge_legs=True, x_split=188.0, y_foot=534.0, rot_deg=91.5)

        poses["wakeup_push"] = variant(crouch_real, angle_deg=-10.0, squash_x=1.05, squash_y=0.86, shift_x=6.0)
        poses["wakeup_rise"] = variant(crouch_real, angle_deg=-3.5, squash_x=1.01, squash_y=0.98, shift_x=2.0)
    elif char_id == "lia":
        lunge_im, lu_ax, lu_ay = load("lunge")
        heroic_im, he_ax, he_ay = load("heroic")
        has_new_sheets = "atk_5m" in meta

        if has_new_sheets:
            p_5l = load("atk_5l")
            p_5m = load("atk_5m")
            p_5h_prep = load("atk_5h_prep")
            p_5h = load("atk_5h")
            crouch_real = load("crouch_real")
            p_2l = load("atk_2l")
            p_2m = load("atk_2m")
            p_2h = load("atk_2h")
            p_jl = load("atk_jl")
            p_jm = load("atk_jm")
            p_jh = load("atk_jh")
            p_sp1 = load("atk_sp1")
            p_sp2_prep = load("atk_sp2_prep")
            p_sp2 = load("atk_sp2")
            p_sp3 = load("atk_sp3")
            p_block = load("block_high")
        else:
            # High-craft procedural silhouettes across Lia's unified-scale poses until lia_sheet_b..f are generated
            p_5l = drop_and_lean_grounded(lunge_im, lu_ax, lu_ay, 323, 435, 516, 294, drop_px=8.0, lean_rad=0.10, knee_bow=12.0, front_foot_dx=22.0)
            p_5m = drop_and_lean_grounded(lunge_im, lu_ax, lu_ay, 323, 435, 516, 294, drop_px=18.0, lean_rad=0.17, knee_bow=18.0, front_foot_dx=34.0, back_foot_dx=-12.0)
            p_5h_prep = drop_and_lean_grounded(heroic_im, he_ax, he_ay, 326, 436, 542, 120, drop_px=26.0, lean_rad=-0.18, knee_bow=20.0, back_foot_dx=-14.0)
            p_5h = drop_and_lean_grounded(lunge_im, lu_ax, lu_ay, 323, 435, 516, 294, drop_px=38.0, lean_rad=0.23, knee_bow=26.0, front_foot_dx=42.0, back_foot_dx=-18.0)
            crouch_real = (crouch_im, cr_ax, cr_ay)
            p_2l = drop_and_lean_grounded(lunge_im, lu_ax, lu_ay, 323, 435, 516, 294, drop_px=48.0, lean_rad=0.11, knee_bow=26.0, front_foot_dx=24.0)
            p_2m = drop_and_lean_grounded(lunge_im, lu_ax, lu_ay, 323, 435, 516, 294, drop_px=56.0, lean_rad=0.18, knee_bow=30.0, front_foot_dx=40.0)
            p_2h = drop_and_lean_grounded(stance_im, st_ax, st_ay, 318, 418, 515, 228, drop_px=14.0, lean_rad=-0.17, knee_bow=18.0, front_foot_dx=22.0, min_leg_x=144.0)
            p_jl = rotate_air_pose(aerial_im, ae_ax, ae_ay, -220, 0.16, hair_dy=-10.0)
            p_jm = rotate_air_pose(lunge_im, lu_ax, lu_ay, -220, 0.24, hair_dy=-14.0)
            p_jh = rotate_air_pose(heroic_im, he_ax, he_ay, -230, 0.36, hair_dy=-20.0)
            p_sp1 = drop_and_lean_grounded(stance_im, st_ax, st_ay, 318, 418, 515, 228, drop_px=16.0, lean_rad=0.12, knee_bow=16.0, front_foot_dx=22.0, min_leg_x=144.0)
            p_sp2_prep = drop_and_lean_grounded(stance_im, st_ax, st_ay, 318, 418, 515, 228, drop_px=26.0, lean_rad=-0.15, knee_bow=18.0, back_foot_dx=-14.0, min_leg_x=144.0)
            p_sp2 = rotate_air_pose(dash_im, da_ax, da_ay, -195, 0.08, hair_dy=0.0)
            p_sp3 = rotate_air_pose(dash_im, da_ax, da_ay, -205, 0.42, hair_dy=-24.0)
            p_block = variant((stance_im, st_ax, st_ay), angle_deg=3.0, squash_x=0.99, squash_y=0.99)

        poses["atk_5l_prep"] = variant(p_5l, angle_deg=4.5, squash_x=0.97, squash_y=1.01, shift_x=-6.0)
        poses["atk_5l"] = p_5l
        poses["atk_5l_follow"] = variant(p_5l, angle_deg=-3.0, squash_x=1.02, squash_y=0.98, shift_x=4.0)

        poses["atk_5m_prep"] = variant(p_5m, angle_deg=6.0, squash_x=0.96, squash_y=1.02, shift_x=-10.0)
        poses["atk_5m_smear"] = variant(p_5m, angle_deg=-5.0, squash_x=1.06, squash_y=0.96, shift_x=12.0)
        poses["atk_5m"] = p_5m
        poses["atk_5m_follow"] = variant(p_5m, angle_deg=-2.0, squash_x=1.01, squash_y=0.99, shift_x=5.0)

        poses["atk_5h_coil"] = variant(p_5h_prep, angle_deg=6.5, squash_x=0.97, squash_y=0.98, shift_x=-10.0)
        poses["atk_5h_prep"] = p_5h_prep
        poses["atk_5h_smear"] = variant(p_5h, angle_deg=-5.0, squash_x=1.06, squash_y=0.95, shift_x=14.0)
        poses["atk_5h"] = p_5h
        poses["atk_5h_follow"] = variant(p_5h, angle_deg=-2.0, squash_x=1.01, squash_y=0.98, shift_x=6.0)
        poses["atk_5h_settle"] = variant((stance_im, st_ax, st_ay), angle_deg=-4.0, squash_x=1.01, squash_y=0.98, shift_x=4.0)

        poses["atk_2l_prep"] = crouch_real
        poses["atk_2l"] = p_2l
        poses["atk_2l_follow"] = variant(p_2l, angle_deg=-2.5, squash_x=1.01, squash_y=0.99, shift_x=4.0)

        poses["atk_2m_prep"] = variant(crouch_real, angle_deg=4.5, squash_x=0.97, squash_y=0.99, shift_x=-8.0)
        poses["atk_2m_smear"] = variant(p_2m, angle_deg=-3.5, squash_x=1.05, squash_y=0.96, shift_x=10.0)
        poses["atk_2m"] = p_2m
        poses["atk_2m_follow"] = variant(p_2m, angle_deg=-1.5, squash_x=1.0, squash_y=1.0, shift_x=4.0)

        poses["atk_2h_prep"] = variant(crouch_real, angle_deg=5.5, squash_x=0.98, squash_y=0.96, shift_x=-6.0)
        poses["atk_2h_smear"] = variant(p_2h, angle_deg=-4.0, squash_x=0.97, squash_y=1.05, shift_x=6.0)
        poses["atk_2h"] = p_2h
        poses["atk_2h_follow"] = variant(p_2h, angle_deg=2.0, squash_x=1.0, squash_y=1.0, shift_x=2.0)

        poses["atk_jl_prep"] = (aerial_im, ae_ax, ae_ay)
        poses["atk_jl"] = p_jl
        poses["atk_jm_prep"] = variant(p_jm, angle_deg=5.0, squash_x=0.97, squash_y=1.0, grounded=False)
        poses["atk_jm"] = p_jm
        if has_new_sheets:
            poses["atk_jh_prep"] = variant(p_5h_prep, angle_deg=4.0, squash_x=0.97, squash_y=1.02, grounded=False)
        else:
            poses["atk_jh_prep"] = rotate_air_pose(heroic_im, he_ax, he_ay, -240, -0.18, hair_dy=12.0)
        poses["atk_jh_smear"] = variant(p_jh, angle_deg=-5.5, squash_x=1.05, squash_y=0.97, grounded=False)
        poses["atk_jh"] = p_jh

        poses["atk_sp1_prep"] = variant(p_sp1, angle_deg=5.5, squash_x=0.97, squash_y=1.01, shift_x=-8.0)
        poses["atk_sp1"] = p_sp1
        poses["atk_sp1_follow"] = variant(p_sp1, angle_deg=-3.0, squash_x=1.02, squash_y=0.98, shift_x=6.0)

        poses["atk_sp2_prep"] = p_sp2_prep
        poses["atk_sp2_0"] = variant(p_sp2, angle_deg=-2.5, squash_x=1.06, squash_y=0.94, grounded=False)
        poses["atk_sp2"] = p_sp2
        poses["atk_sp2_1"] = variant(p_sp2, angle_deg=3.0, squash_x=1.03, squash_y=0.98, grounded=False)

        poses["atk_sp3_prep"] = poses["atk_jh_prep"]
        poses["atk_sp3"] = p_sp3
        poses["atk_sp3_follow"] = variant(p_sp3, angle_deg=4.0, squash_x=1.03, squash_y=0.97, grounded=False)

        poses["block_high"] = p_block
        poses["block_high_hit"] = variant(p_block, angle_deg=5.5, squash_x=0.97, squash_y=1.02, shift_x=-8.0)
        poses["block_low"] = variant(crouch_real, angle_deg=3.5, squash_x=0.98, squash_y=0.99, shift_x=-4.0)
        poses["block_low_hit"] = variant(crouch_real, angle_deg=7.5, squash_x=0.96, squash_y=0.97, shift_x=-10.0)

        poses["atk_windup"] = poses["atk_5l_prep"]
        poses["atk_light"] = poses["atk_5l"]
        poses["atk_mid"] = poses["atk_5m"]
        poses["atk_heavy_prep"] = poses["atk_5h_prep"]
        poses["atk_heavy_cleave"] = poses["atk_5h"]
        poses["atk_crouch_low"] = poses["atk_2m"]
        poses["atk_crouch_up"] = poses["atk_2h"]
        poses["atk_air_slash"] = poses["atk_jm"]
        poses["atk_special_up"] = poses["atk_sp2"]
        poses["atk_special_fwd"] = poses["atk_sp3"]

        # Detailed, Anatomically Coherent Hurt, Flat Knockdown, Slam & 4-stage Wakeup for Lia
        hurt_src = load_opt("hurt_real", "stance")
        if "hurt_real" in meta:
            poses["hurt_snap"] = variant(hurt_src, angle_deg=7.5, squash_x=1.01, squash_y=0.98, shift_x=12.0)
            poses["hurt_heavy"] = variant(hurt_src, angle_deg=4.5, squash_x=1.03, squash_y=0.95, shift_x=8.0)
            poses["hurt_reel_1"] = variant(hurt_src, angle_deg=5.5, squash_x=1.04, squash_y=0.94, shift_x=10.0)
            poses["hurt_light"] = variant(hurt_src, angle_deg=2.5, squash_x=1.01, squash_y=0.97, shift_x=6.0)
            poses["hurt_reel_2"] = variant(hurt_src, angle_deg=1.5, squash_x=1.01, squash_y=0.98, shift_x=4.0)
            poses["hurt_recover"] = variant((stance_im, st_ax, st_ay), angle_deg=2.8, squash_x=1.01, squash_y=0.98, shift_x=3.0)
            poses["hurt_air_up"] = rotate_air_pose(hurt_src[0], hurt_src[1], hurt_src[2], -230, -0.42, hair_dy=28.0, squash_x=0.97, squash_y=1.04, bottom_pad=14)
            poses["hurt_air"] = rotate_air_pose(hurt_src[0], hurt_src[1], hurt_src[2], -230, -0.84, hair_dy=16.0, squash_x=1.01, squash_y=0.99, bottom_pad=10)
            poses["hurt_air_down"] = rotate_air_pose(hurt_src[0], hurt_src[1], hurt_src[2], -230, -1.26, hair_dy=-26.0, squash_x=1.03, squash_y=0.96, bottom_pad=6)
        else:
            poses["hurt_snap"] = build_grounded_recoil(stance_im, st_ax, st_ay, angle_deg=13.5, squash_x=1.01, squash_y=0.98, rear_pivot_dx=-42.0, shift_x=18.0)
            poses["hurt_heavy"] = build_grounded_recoil(stance_im, st_ax, st_ay, angle_deg=10.5, squash_x=1.04, squash_y=0.93, rear_pivot_dx=-42.0, shift_x=14.0)
            poses["hurt_reel_1"] = build_grounded_recoil(stance_im, st_ax, st_ay, angle_deg=11.5, squash_x=1.05, squash_y=0.92, rear_pivot_dx=-42.0, shift_x=16.0)
            poses["hurt_light"] = build_grounded_recoil(stance_im, st_ax, st_ay, angle_deg=8.5, squash_x=1.02, squash_y=0.96, rear_pivot_dx=-42.0, shift_x=10.0)
            poses["hurt_reel_2"] = build_grounded_recoil(stance_im, st_ax, st_ay, angle_deg=6.0, squash_x=1.02, squash_y=0.96, rear_pivot_dx=-42.0, shift_x=7.0)
            poses["hurt_recover"] = build_grounded_recoil(stance_im, st_ax, st_ay, angle_deg=2.8, squash_x=1.01, squash_y=0.98, rear_pivot_dx=-42.0, shift_x=3.0)
            poses["hurt_air_up"] = rotate_air_pose(aerial_im, ae_ax, ae_ay, -230, -0.42, hair_dy=28.0, squash_x=0.97, squash_y=1.04, bottom_pad=14)
            poses["hurt_air"] = rotate_air_pose(aerial_im, ae_ax, ae_ay, -230, -0.84, hair_dy=16.0, squash_x=1.01, squash_y=0.99, bottom_pad=10)
            poses["hurt_air_down"] = rotate_air_pose(aerial_im, ae_ax, ae_ay, -230, -1.26, hair_dy=-26.0, squash_x=1.03, squash_y=0.96, bottom_pad=6)

        if "knockdown_real" in meta:
            kd_im, kd_ax, kd_ay = load("knockdown_real")
            kd_sw = max(16, int(round(kd_im.width * 1.05)))
            kd_sh = max(16, int(round(kd_im.height * 0.84)))
            poses["knockdown_slam"] = (kd_im.resize((kd_sw, kd_sh), Image.Resampling.BICUBIC), int(round(kd_ax * 1.05)), int(round(kd_ay * 0.84)))
            poses["knockdown_ground"] = (kd_im, kd_ax, kd_ay)
        else:
            poses["knockdown_slam"] = build_knockdown_slam(heroic_im, he_ax, he_ay, 330, converge_legs=False)
            poses["knockdown_ground"] = build_knockdown_ground(heroic_im, he_ax, he_ay, 330, converge_legs=False)

        if "crouch_real" in meta:
            poses["wakeup_push"] = variant(crouch_real, angle_deg=-9.5, squash_x=1.05, squash_y=0.86, shift_x=6.0)
            poses["wakeup_rise"] = variant(crouch_real, angle_deg=-3.5, squash_x=1.01, squash_y=0.98, shift_x=2.0)
        else:
            poses["wakeup_push"] = drop_and_lean_grounded(
                crouch_im, cr_ax, cr_ay, 275, 368, 444, 265,
                drop_px=34.0, lean_rad=0.24, knee_bow=24.0, min_leg_x=144.0
            )
            poses["wakeup_rise"] = drop_and_lean_grounded(
                crouch_im, cr_ax, cr_ay, 275, 368, 444, 265,
                drop_px=18.0, lean_rad=0.14, knee_bow=18.0, min_leg_x=144.0
            )
    else:
        # Enka & Kirisame share [stance, guard, lunge, heroic, dash, aerial] base poses
        lunge_im, lu_ax, lu_ay = load("lunge")
        guard_im, gu_ax, gu_ay = load("guard")
        heroic_im, he_ax, he_ay = load("heroic")
        if char_id == "enka":
            st_l = (290, 395, 514, 179)
            lu_l = (278, 385, 500, 200)
            he_l = (315, 425, 558, 196)
            cr_l = (255, 360, 456, 179)
        elif char_id == "kirisame":
            st_l = (242, 326, 423, 207)
            lu_l = (268, 365, 474, 204)
            he_l = (306, 408, 532, 178)
            cr_l = (216, 302, 376, 207)
        elif char_id == "shione":
            st_l = (255, 362, 470, 180)
            lu_l = (232, 315, 401, 240)
            he_l = (290, 402, 520, 145)
            cr_l = (232, 330, 418, 180)
        else:
            st_l = (270, 378, 492, 228)
            lu_l = (278, 385, 500, 260)
            he_l = (306, 420, 540, 265)
            cr_l = (245, 345, 438, 228)

        poses["atk_windup"] = drop_and_lean_grounded(
            stance_im, st_ax, st_ay, *st_l,
            drop_px=18.0, lean_rad=-0.16, knee_bow=14.0, back_foot_dx=-10.0
        )
        poses["atk_light"] = drop_and_lean_grounded(
            stance_im, st_ax, st_ay, *st_l,
            drop_px=12.0, lean_rad=0.15, knee_bow=12.0, front_foot_dx=24.0
        )
        poses["atk_mid"] = drop_and_lean_grounded(
            lunge_im, lu_ax, lu_ay, *lu_l,
            drop_px=14.0, lean_rad=0.10, knee_bow=14.0, front_foot_dx=26.0
        )
        poses["atk_heavy_prep"] = drop_and_lean_grounded(
            stance_im, st_ax, st_ay, *st_l,
            drop_px=34.0, lean_rad=-0.19, knee_bow=24.0, back_foot_dx=-16.0
        )
        poses["atk_heavy_cleave"] = drop_and_lean_grounded(
            lunge_im, lu_ax, lu_ay, *lu_l,
            drop_px=36.0, lean_rad=0.20, knee_bow=24.0, front_foot_dx=38.0, back_foot_dx=-16.0
        )
        poses["atk_crouch_low"] = drop_and_lean_grounded(
            lunge_im, lu_ax, lu_ay, *lu_l,
            drop_px=48.0, lean_rad=0.12, knee_bow=24.0, front_foot_dx=28.0
        )
        poses["atk_crouch_up"] = drop_and_lean_grounded(
            stance_im, st_ax, st_ay, *st_l,
            drop_px=16.0, lean_rad=-0.18, knee_bow=18.0, front_foot_dx=20.0
        )
        poses["atk_air_slash"] = rotate_air_pose(lunge_im, lu_ax, lu_ay, -220, 0.24, hair_dy=-14.0)
        poses["atk_special_up"] = rotate_air_pose(aerial_im, ae_ax, ae_ay, -235, -0.26, hair_dy=18.0)
        poses["atk_special_fwd"] = rotate_air_pose(dash_im, da_ax, da_ay, -205, 0.14, hair_dy=-10.0)

        # Coherent Hurt, Flat Knockdown, Slam & Wakeup
        poses["hurt_snap"] = build_grounded_recoil(guard_im, gu_ax, gu_ay, angle_deg=13.5, squash_x=1.01, squash_y=0.98, rear_pivot_dx=-46.0, shift_x=18.0)
        poses["hurt_heavy"] = build_grounded_recoil(guard_im, gu_ax, gu_ay, angle_deg=10.5, squash_x=1.04, squash_y=0.93, rear_pivot_dx=-46.0, shift_x=14.0)
        poses["hurt_reel_1"] = build_grounded_recoil(guard_im, gu_ax, gu_ay, angle_deg=11.5, squash_x=1.05, squash_y=0.92, rear_pivot_dx=-46.0, shift_x=16.0)
        poses["hurt_light"] = build_grounded_recoil(guard_im, gu_ax, gu_ay, angle_deg=8.5, squash_x=1.02, squash_y=0.96, rear_pivot_dx=-46.0, shift_x=10.0)
        poses["hurt_reel_2"] = build_grounded_recoil(guard_im, gu_ax, gu_ay, angle_deg=6.0, squash_x=1.02, squash_y=0.96, rear_pivot_dx=-46.0, shift_x=7.0)
        poses["hurt_recover"] = build_grounded_recoil(guard_im, gu_ax, gu_ay, angle_deg=2.8, squash_x=1.01, squash_y=0.98, rear_pivot_dx=-46.0, shift_x=3.0)
        poses["hurt_air_up"] = rotate_air_pose(guard_im, gu_ax, gu_ay, -230, -0.42, hair_dy=28.0, squash_x=0.97, squash_y=1.04, bottom_pad=14)
        poses["hurt_air"] = rotate_air_pose(guard_im, gu_ax, gu_ay, -230, -0.84, hair_dy=16.0, squash_x=1.01, squash_y=0.99, bottom_pad=10)
        poses["hurt_air_down"] = rotate_air_pose(guard_im, gu_ax, gu_ay, -230, -1.26, hair_dy=-26.0, squash_x=1.03, squash_y=0.96, bottom_pad=6)
        poses["knockdown_slam"] = build_knockdown_slam(heroic_im, he_ax, he_ay, he_l[0], converge_legs=True, x_split=he_l[3], y_foot=he_l[2], rot_deg=93.5)
        poses["knockdown_ground"] = build_knockdown_ground(heroic_im, he_ax, he_ay, he_l[0], converge_legs=True, x_split=he_l[3], y_foot=he_l[2], rot_deg=91.5)
        poses["wakeup_rise"] = drop_and_lean_grounded(
            crouch_im, cr_ax, cr_ay, *cr_l,
            drop_px=24.0, lean_rad=0.18, knee_bow=20.0
        )

    for pose_name, (im, ax, ay) in poses.items():
        f1 = f"{pose_name}.png"
        f2 = f"{pose_name}_p2.png"
        atomic_save_png(im, os.path.join(sprite_dir, f1))
        atomic_save_png(apply_p2_palette(im, char_id), os.path.join(sprite_dir, f2))
        meta[pose_name] = {
            "file": f1,
            "fileP2": f2,
            "width": im.width,
            "height": im.height,
            "anchorX": ax,
            "anchorY": ay,
        }
        tx, ty = measure_weapon_tip(im, ax, ay)
        print(f"    {pose_name:18s}: {im.width}x{im.height} anchor=({ax},{ay}) tip_rel=({tx:+d},{ty:+d})")

    with open(meta_path, "w", encoding="utf-8") as fp:
        json.dump(meta, fp, indent=2)

    # Diagnostic contact sheet
    ordered = list(poses.keys())
    cell_w, cell_h = 560, 650
    strip = Image.new("RGBA", (cell_w * len(ordered), cell_h), (16, 18, 34, 255))
    draw = ImageDraw.Draw(strip)
    floor_y = 600
    draw.line([(0, floor_y), (strip.width, floor_y)], fill=(255, 42, 160, 255), width=4)
    for idx, name in enumerate(ordered):
        im, ax, ay = poses[name]
        cx = idx * cell_w + cell_w // 2
        draw.line([(cx, 30), (cx, floor_y)], fill=(70, 90, 140, 180), width=2)
        strip.paste(im, (cx - ax, floor_y - ay), im)
        draw.text((idx * cell_w + 18, 16), name, fill=(255, 220, 100, 255))

    debug_path = os.path.join(RAW_DIR, f"debug_combat_{char_id}.png")
    strip.convert("RGB").save(debug_path)
    print(f"  -> Wrote {len(poses)} combat/damage poses + {debug_path}")

    if char_id in ("rin", "lia"):
        # Multi-row console animation contact sheet with standing (cyan) & crouching (yellow) head reference lines
        grid_keys = [
            "stance", "crouch_enter", "crouch_0", "block_high", "block_high_hit", "block_low", "block_low_hit",
            "atk_5l_prep", "atk_5l", "atk_5m_prep", "atk_5m", "atk_5h_prep", "atk_5h",
            "atk_2l_prep", "atk_2l", "atk_2m_smear", "atk_2m", "atk_2h_prep", "atk_2h",
            "atk_jl", "atk_jm", "atk_jh_prep", "atk_jh", "atk_sp1", "atk_sp2_0", "atk_sp2_1", "atk_sp3_prep", "atk_sp3",
            "hurt_snap", "hurt_air_up", "hurt_air", "hurt_air_down", "knockdown_slam", "knockdown_ground", "wakeup_push", "wakeup_rise", "victory_real",
        ]
        all_keys = [k for k in grid_keys if k in meta]
        cols = 7
        rows = max(1, (len(all_keys) + cols - 1) // cols)
        cw, ch = 480, 680
        sheet = Image.new("RGBA", (cw * cols, ch * rows), (14, 16, 30, 255))
        sdraw = ImageDraw.Draw(sheet)
        for idx, k in enumerate(all_keys):
            r, c = divmod(idx, cols)
            x0 = c * cw
            y0 = r * ch
            fy = y0 + ch - 46
            sdraw.line([(x0, fy), (x0 + cw, fy)], fill=(255, 42, 160, 255), width=3)
            sdraw.line([(x0, fy - 520), (x0 + cw, fy - 520)], fill=(38, 198, 255, 130), width=1)
            sdraw.line([(x0, fy - 365), (x0 + cw, fy - 365)], fill=(250, 204, 21, 130), width=1)
            im_k, ax_k, ay_k = load(k)
            cx = x0 + cw // 2
            sdraw.line([(cx, y0 + 28), (cx, fy)], fill=(70, 90, 140, 140), width=1)
            sheet.paste(im_k, (cx - ax_k, fy - ay_k), im_k)
            sdraw.text((x0 + 12, y0 + 10), k, fill=(255, 225, 110, 255))
        cpath = os.path.join(RAW_DIR, f"debug_console_{char_id}.png")
        sheet.convert("RGB").save(cpath)
        print(f"  -> Wrote multi-row contact sheet {cpath} ({len(all_keys)} poses)")


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description="Generate combat, hurt, and flat knockdown frames.")
    parser.add_argument("--chars", nargs="*", default=["rin", "lia"], help="Character IDs")
    args = parser.parse_args()
    for cid in args.chars:
        generate_character_combat(cid)
    print("[CombatFrames] Done!")
