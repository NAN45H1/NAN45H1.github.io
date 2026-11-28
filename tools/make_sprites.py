#!/usr/bin/env python3
"""Build all of Mike's character sprites from the single base sprite.

Everything is derived from assets/sprites/base/mike.png with plain pixel
operations (Pillow). No AI generation, no smooth scaling or rotation.

Usage (from the repo root):
    py tools/make_sprites.py            # run every implemented step
    py tools/make_sprites.py --step 1   # base prep + palette + hoodie mask only
    py tools/make_sprites.py --step 2   # six forms + 8x contact sheet

Steps:
    1  face right, list palette, build hoodie mask (+ 8x red preview)
    2  six forms (recolored hoodie + hand-drawn props) -> <form>/base.png
       + companions: robotic/companion (mirror-bot), automation/companion (robot-arm)
    3  animations                                               [todo]
    4  sheets, sprites.json, preview.html                       [todo]
"""
from __future__ import annotations

import argparse
import json
import math
from collections import Counter
from dataclasses import dataclass, field
from pathlib import Path

from PIL import Image, ImageDraw, ImageFont

# --------------------------------------------------------------------------
# Paths
# --------------------------------------------------------------------------
ROOT = Path(__file__).resolve().parents[1]
SPRITES = ROOT / "assets" / "sprites"
BASE_DIR = SPRITES / "base"
BASE_SRC = BASE_DIR / "mike.png"
BASE_RIGHT = BASE_DIR / "mike-right.png"
MASK_PREVIEW = BASE_DIR / "hoodie-mask-preview.png"
PALETTE_TXT = BASE_DIR / "palette.txt"

FRAME = 64

# --------------------------------------------------------------------------
# Tunables. Re-check these if you redraw mike.png.
# --------------------------------------------------------------------------
# Which way mike.png faces. The current file already faces RIGHT (nose and
# sneaker toes point to +x), so it is copied as-is. Set this to "left" if you
# swap in a left-facing sprite and it will be mirrored.
BASE_FACING = "right"

# Rows that may contain hoodie pixels (inclusive). Hair, hoodie and outline
# are all near-black, so the split between them is positional:
#   rows  0-22  hair (the mullet ends on row 22)
#   rows 23-40  hoodie: collar, body, both sleeves, hem band on row 40
#   row  41     black line between hem and pants
#   rows 42+    pants and shoes
HOODIE_TOP = 23
HOODIE_BOTTOM = 41

OUTLINE = (0, 0, 0)


# --------------------------------------------------------------------------
# Helpers
# --------------------------------------------------------------------------
def hexc(rgb) -> str:
    return "#{:02x}{:02x}{:02x}".format(*rgb[:3])


def lum(rgb) -> float:
    r, g, b = rgb[:3]
    return 0.299 * r + 0.587 * g + 0.114 * b


def is_dark_neutral(rgb) -> bool:
    """Near-black, unsaturated: outline, hair and hoodie colors.

    Pants grays (#2f3132 and lighter) and the dark skin-shadow browns are
    excluded.
    """
    r, g, b = rgb[:3]
    return max(r, g, b) <= 0x28 and max(r, g, b) - min(r, g, b) <= 6


def neighbors4(x: int, y: int):
    yield x - 1, y
    yield x + 1, y
    yield x, y - 1
    yield x, y + 1


def load_rgba(path: Path) -> Image.Image:
    return Image.open(path).convert("RGBA")


# --------------------------------------------------------------------------
# Step 1: base prep
# --------------------------------------------------------------------------
def make_base_right() -> Image.Image:
    src = load_rgba(BASE_SRC)
    if src.size != (FRAME, FRAME):
        raise SystemExit(f"{BASE_SRC} is {src.size}, expected {FRAME}x{FRAME}")
    img = src.transpose(Image.FLIP_LEFT_RIGHT) if BASE_FACING == "left" else src.copy()
    img.save(BASE_RIGHT)
    return img


def palette(img: Image.Image) -> list[tuple[tuple[int, int, int, int], int]]:
    get = getattr(img, "get_flattened_data", img.getdata)  # getdata is deprecated in Pillow 13
    counts = Counter(p for p in get() if p[3] > 0)
    return counts.most_common()


def hoodie_roles(img: Image.Image) -> dict[tuple[int, int], str]:
    """Classify every hoodie pixel.

    Returns {(x, y): role} where role is
      "shade"   - hoodie fill; recolored by mapping its shade to the new ramp
      "line"    - black fold/seam line fully inside the hoodie; recolored to
                  the darkest shade of the new color
      "outline" - black (or #080909) pixel on the hoodie's edge, touching the
                  background, hair, skin or pants; stays as-is
    Only "shade" and "line" pixels are part of the recolor mask.
    """
    w, h = img.size
    px = img.load()

    zone = set()
    for y in range(HOODIE_TOP, HOODIE_BOTTOM + 1):
        for x in range(w):
            p = px[x, y]
            if p[3] > 0 and is_dark_neutral(p):
                zone.add((x, y))

    def transparent(x, y):
        return not (0 <= x < w and 0 <= y < h) or px[x, y][3] == 0

    roles = {}
    for x, y in zone:
        rgb = px[x, y][:3]
        nbrs = list(neighbors4(x, y))
        if rgb == OUTLINE:
            interior = all(n in zone for n in nbrs)
            roles[(x, y)] = "line" if interior else "outline"
        else:
            # The darkest shade doubles as outline where it sits on the
            # silhouette edge; keep it so the outline stays unbroken.
            on_edge = any(transparent(*n) for n in nbrs)
            roles[(x, y)] = "outline" if on_edge and lum(rgb) < 12 else "shade"
    return roles


def write_palette(img: Image.Image, roles: dict) -> str:
    px = img.load()
    hoodie = Counter()
    hair = Counter()
    for y in range(img.height):
        for x in range(img.width):
            p = px[x, y]
            if p[3] == 0:
                continue
            if roles.get((x, y)) in ("shade", "line"):
                hoodie[p] += 1
            elif y < HOODIE_TOP and is_dark_neutral(p):
                hair[p] += 1

    lines = [
        f"Palette of {BASE_RIGHT.relative_to(ROOT).as_posix()} "
        f"({sum(c for _, c in palette(img))} opaque pixels)",
        "",
        f"{'#':>3}  {'color':<9} {'alpha':>5} {'pixels':>6}  {'in hoodie mask':>14}  {'in hair':>7}",
    ]
    for i, (p, n) in enumerate(palette(img), 1):
        lines.append(
            f"{i:>3}  {hexc(p):<9} {p[3]:>5} {n:>6}  {hoodie[p] or '':>14}  {hair[p] or '':>7}"
        )
    text = "\n".join(lines) + "\n"
    PALETTE_TXT.write_text(text, encoding="utf-8")
    return text


def write_mask_preview(img: Image.Image, roles: dict, scale: int = 8) -> None:
    """Original on the left, hoodie mask overlay on the right, 8x nearest."""
    size = FRAME * scale
    pad = 16
    legend_h = 56
    bg = (184, 192, 200, 255)
    W = pad * 3 + size * 2
    H = pad * 2 + size + legend_h
    sheet = Image.new("RGBA", (W, H), bg)

    big = img.resize((size, size), Image.NEAREST)
    sheet.alpha_composite(big, (pad, pad))

    overlay = Image.new("RGBA", (FRAME, FRAME), (0, 0, 0, 0))
    opx = overlay.load()
    for (x, y), role in roles.items():
        if role == "shade":
            opx[x, y] = (255, 32, 32, 190)
        elif role == "line":
            opx[x, y] = (255, 150, 0, 190)
    right = img.copy()
    right.alpha_composite(overlay)
    right = right.resize((size, size), Image.NEAREST)
    ox = pad * 2 + size
    sheet.alpha_composite(right, (ox, pad))

    d = ImageDraw.Draw(sheet)
    try:
        font = ImageFont.load_default(size=15)
    except TypeError:  # very old Pillow
        font = ImageFont.load_default()
    ly = pad * 2 + size - 4
    n_shade = sum(1 for r in roles.values() if r == "shade")
    n_line = sum(1 for r in roles.values() if r == "line")
    d.rectangle([pad, ly + 4, pad + 14, ly + 18], fill=(255, 32, 32, 255))
    d.text((pad + 22, ly + 3), f"hoodie fill, recolored by shade ({n_shade} px)", fill=(0, 0, 0, 255), font=font)
    d.rectangle([pad, ly + 28, pad + 14, ly + 42], fill=(255, 150, 0, 255))
    d.text((pad + 22, ly + 27),
           f"black seam/fold lines inside the hoodie -> darkest new shade ({n_line} px)",
           fill=(0, 0, 0, 255), font=font)
    d.text((ox, ly + 3), "unmarked black = outline, stays black", fill=(0, 0, 0, 255), font=font)
    d.text((ox, ly + 27), f"hair = rows 0-{HOODIE_TOP - 1}, never in the mask", fill=(0, 0, 0, 255), font=font)

    sheet.save(MASK_PREVIEW)


def step1() -> None:
    img = make_base_right()
    roles = hoodie_roles(img)
    print(write_palette(img, roles))
    write_mask_preview(img, roles)
    flip_note = "flipped" if BASE_FACING == "left" else "already faces right, copied unflipped"
    print(f"wrote {BASE_RIGHT.relative_to(ROOT).as_posix()} ({flip_note})")
    print(f"wrote {PALETTE_TXT.relative_to(ROOT).as_posix()}")
    print(f"wrote {MASK_PREVIEW.relative_to(ROOT).as_posix()}")
    counts = Counter(roles.values())
    print(f"hoodie mask: {counts['shade']} fill + {counts['line']} line px; "
          f"{counts['outline']} edge px left black")


# --------------------------------------------------------------------------
# Step 2: six forms
# --------------------------------------------------------------------------
FORMS: dict[str, str | None] = {
    "hardware": "#a78bfa",
    "robotic": "#8b5cf6",
    "print": "#6d5ff0",
    "automation": "#4f6bed",
    "sleepless": None,  # keeps the original black hoodie
    "shoegaze": "#2547a8",
}
CONTACT_SHEET = SPRITES / "forms-contact-sheet.png"

# Hoodie shadows lean toward deep indigo rather than plain black.
SHADOW_TINT = (20, 12, 46)

# Colors sampled from mike.png, for redrawn hands and the pants patch.
SKIN = {"F": "#e8b880", "k": "#dbad7f", "p": "#dd9f6a", "m": "#b27c5a", "s": "#935b36", "x": "#986947"}
PANTS = {"E": "#2f3132", "J": "#3f4041", "G": "#494b4a"}

HEAD_BOTTOM = HOODIE_TOP - 1  # last row of hair + face


def rgb(h: str) -> tuple[int, int, int]:
    h = h.lstrip("#")
    return tuple(int(h[i:i + 2], 16) for i in (0, 2, 4))


def mix(a, b, t: float):
    return tuple(round(a[i] * (1 - t) + b[i] * t) for i in range(3))


def shade_levels(img: Image.Image, roles: dict) -> dict:
    """Name each original hoodie color by luminance: base (most used), the
    darker ones mid/dark/darkest, the lighter ones light."""
    px = img.load()
    counts = Counter(px[p][:3] for p, r in roles.items() if r == "shade")
    base = counts.most_common(1)[0][0]
    darker = sorted((c for c in counts if lum(c) < lum(base)), key=lum, reverse=True)
    lighter = sorted((c for c in counts if lum(c) > lum(base)), key=lum)
    names = ["mid", "dark", "darkest"]
    levels = {base: "base"}
    for i, c in enumerate(darker):
        levels[c] = names[min(i, len(names) - 1)]
    for c in lighter:
        levels[c] = "light"
    return levels


def make_ramp(hex_color: str | None, levels: dict) -> dict:
    if hex_color is None:  # identity ramp = the original black hoodie
        ramp = {name: c for c, name in levels.items()}
        ramp.setdefault("darkest", OUTLINE)
        for name in ("light", "mid", "dark"):
            ramp.setdefault(name, ramp["base"])
        return ramp
    t = rgb(hex_color)
    return {
        "light": mix(t, (255, 255, 255), 0.35),
        "base": t,
        "mid": mix(t, SHADOW_TINT, 0.22),
        "dark": mix(t, SHADOW_TINT, 0.45),
        "darkest": mix(t, SHADOW_TINT, 0.68),
    }


def recolor_hoodie(img: Image.Image, roles: dict, levels: dict, ramp: dict) -> Image.Image:
    out = img.copy()
    px = out.load()
    for (x, y), role in roles.items():
        if role == "shade":
            px[x, y] = ramp[levels[px[x, y][:3]]] + (255,)
        elif role == "line":
            px[x, y] = ramp["darkest"] + (255,)
    return out


# ---- pixel drawing -------------------------------------------------------
def put(px, x: int, y: int, c) -> None:
    """Set one pixel. c is None (erase), RGB, or RGBA (alpha-blended over)."""
    if not (0 <= x < FRAME and 0 <= y < FRAME):
        return
    if c is None:
        px[x, y] = (0, 0, 0, 0)
        return
    if len(c) == 3 or c[3] >= 255:
        px[x, y] = tuple(c[:3]) + (255,)
        return
    r, g, b, a = c
    dr, dg, db, da = px[x, y]
    fa, fd = a / 255, da / 255
    oa = fa + fd * (1 - fa)
    if oa <= 0:
        return

    def ch(s, d):
        return round((s * fa + d * fd * (1 - fa)) / oa)

    px[x, y] = (ch(r, dr), ch(g, dg), ch(b, db), round(oa * 255))


def stamp(img: Image.Image, x0: int, y0: int, rows: list[str], pal: dict) -> None:
    """Draw ASCII pixel art: one char per pixel, '.' = leave, '_' = erase."""
    px = img.load()
    for dy, row in enumerate(rows):
        for dx, ch in enumerate(row):
            if ch in ". ":
                continue
            put(px, x0 + dx, y0 + dy, None if ch == "_" else pal[ch])


def palette_for(ramp: dict, extra: dict | None = None) -> dict:
    """K = outline; L/B/M/D/Z = hoodie light..darkest; F k p m s x = skin;
    E J G = pants; anything in `extra` (hex string or RGBA tuple) on top."""
    p = {"K": OUTLINE, "L": ramp["light"], "B": ramp["base"], "M": ramp["mid"],
         "D": ramp["dark"], "Z": ramp["darkest"]}
    p.update({k: rgb(v) for k, v in SKIN.items()})
    p.update({k: rgb(v) for k, v in PANTS.items()})
    for k, v in (extra or {}).items():
        p[k] = rgb(v) if isinstance(v, str) else v
    return p


def copy_pixels(dst: Image.Image, src: Image.Image, pixels) -> None:
    """Paste the given (x, y) pixels of src onto dst (opaque ones only)."""
    sp, dp = src.load(), dst.load()
    for x, y in pixels:
        if sp[x, y][3] > 0:
            dp[x, y] = sp[x, y]


# ---- body regions --------------------------------------------------------
# Forward fist (the hand in front of the body), incl. its outline.
FIST = [(x, y) for y in range(40, 45) for x in range(38, 41)]


def shift_head(img: Image.Image, dy: int) -> None:
    """Move hair + face (rows 0..HEAD_BOTTOM) down by dy pixels."""
    px = img.load()
    head = {(x, y): px[x, y] for y in range(HEAD_BOTTOM + 1) for x in range(FRAME) if px[x, y][3]}
    for x, y in head:
        px[x, y] = (0, 0, 0, 0)
    for (x, y), c in head.items():
        if 0 <= y + dy < FRAME:
            px[x, y + dy] = c


# ---- props: hardware -----------------------------------------------------
def draw_goggles(img, ramp):
    p = palette_for(ramp, {"f": "#e4e7ec", "w": "#ffffff", "c": "#aee6fb", "l": "#69c3e6",
                           "t": "#a3a8b3", "u": "#6b707b"})
    stamp(img, 23, 9, ["t" * 14, "u" * 14], p)  # strap across the hair
    stamp(img, 37, 7, [
        ".KKKKKK.",
        "KfwccccK",
        "KfcccclK",
        "KflllllK",
        ".KKKKKK.",
    ], p)


def move_fist(img, ramp, dx: int, dy: int = 0) -> None:
    """Move the forward fist by (dx, dy). Reaching straight forward (dy == 0,
    dx > 0) fills the gap with a sleeve coming out from behind the body."""
    px = img.load()
    fist = {(x, y): px[x, y] for x, y in FIST if px[x, y][3]}
    erase_fist(img)
    if dy == 0 and dx > 0:
        for x in range(38, 38 + dx):
            for y, c in ((40, OUTLINE), (41, ramp["light"]), (42, ramp["base"]),
                         (43, ramp["mid"]), (44, OUTLINE)):
                put(px, x, y, c)
    for (x, y), c in fist.items():
        put(px, x + dx, y + dy, c)


def raise_fist(img, ramp, dx: int, dy: int) -> None:
    """Lift the forward fist by (dx, dy < 0) on a bent arm: the upper arm comes
    down from the shoulder to an elbow in front of the body, the forearm folds
    back up to the hand."""
    px = img.load()
    fist = {(x, y): px[x, y] for x, y in FIST if px[x, y][3]}
    erase_fist(img)
    hand = (38.5 + dx, 42.5 + dy)
    elbow = (41.5, min(40.5, hand[1] + 7))
    paint(img, m_capsule((36.5, 27.5), elbow, 2.1),            # upper arm
          {"light": ramp["base"], "base": ramp["mid"], "shade": ramp["dark"]})
    paint(img, m_capsule(elbow, hand, 2.1),                     # forearm
          {"light": ramp["light"], "base": ramp["base"], "shade": ramp["mid"]})
    for (x, y), c in fist.items():
        put(px, x + dx, y + dy, c)


def draw_soldering_iron(img, ramp, dx: int = 0, dy: int = 0):
    # dark ribbed grip, red heat ring, steel shaft, glowing tip
    p = palette_for(ramp, {"h": "#5b6474", "H": "#3a414d", "r": "#1f242c", "g": "#e0483e",
                           "i": "#d9dde3", "w": "#fdf4ff", "T": (221, 214, 254, 160),
                           "U": (221, 214, 254, 90)})
    if dy:
        raise_fist(img, ramp, dx, dy)
    elif dx:
        move_fist(img, ramp, dx)
    stamp(img, 40 + dx, 40 + dy, [
        "KKKKKK",
        "hrhrhgKKKKKKKKUU",
        "HrHrHgiiiiiiiiwwT",
        "KKKKKKKKKKKKKKUU",
    ], p)


# ---- props: robotic ------------------------------------------------------
def draw_vr_visor(img, ramp, flare: bool = False):
    p = palette_for(ramp, {"h": "#5d6375", "d": "#2b2f3a", "c": "#93c5fd", "g": "#93c5fd",
                           "G": "#dbeafe"})
    if flare:                                  # lens light spilling over the visor
        glow_rect(img, 33, 13, 42, 13, rgb("#93c5fd"), alphas=(150, 70, 30))
        p["c"] = rgb("#dbeafe")
    stamp(img, 23, 12, ["h" * 9, "d" * 9], p)  # strap
    stamp(img, 32, 11, [
        ".KKKKKKKKKKK.",
        "KhhhhhhhhhhgK",
        "KdcccccccddGK",
        "KddddddddddgK",
        ".KKKKKKKKKKK.",
    ], p)


SKIN_TONES = {"light": rgb("#e8b880"), "base": rgb("#dbad7f"), "shade": rgb("#b27c5a")}
# MIRROR LINK arm poses: (far arm, near arm) segments on exact slopes
# (level, or 2:1 rising) so the sleeves come out straight.
COMMAND_ARMS = {
    1: (((33.5, 31.5), (41.5, 31.5)), ((25.5, 29.5), (39.5, 29.5))),   # thrown forward
    2: (((33.5, 31.5), (41.5, 27.5)), ((25.5, 30.5), (39.5, 23.5))),   # raised, commanding
}


def paint_behind(img, mask: set, tones_: dict) -> None:
    """paint() but only onto empty pixels: the shape sits behind the body."""
    layer = Image.new("RGBA", img.size, (0, 0, 0, 0))
    paint(layer, mask, tones_)
    lp, px = layer.load(), img.load()
    for x, y in mask:
        if 0 <= x < FRAME and 0 <= y < FRAME and px[x, y][3] == 0:
            px[x, y] = lp[x, y]


def arm_with_hand(img, seg, sleeve: dict, behind: bool = False, r: float = 2.6) -> None:
    (ax, ay), (bx, by) = seg
    L = ((bx - ax) ** 2 + (by - ay) ** 2) ** 0.5
    hand = (bx + (bx - ax) / L * 2.6, by + (by - ay) / L * 2.6)
    draw = paint_behind if behind else paint
    draw(img, m_capsule(seg[0], seg[1], r), sleeve)
    draw(img, m_disk(*hand, 2.1), SKIN_TONES)


def draw_command_arms(img, ramp, stage: int) -> None:
    remove_near_arm(img, ramp)
    erase_fist(img)
    far, near = COMMAND_ARMS[stage]
    arm_with_hand(img, far, {"light": ramp["base"], "base": ramp["mid"], "shade": ramp["dark"]},
                  behind=True)
    arm_with_hand(img, near, {"light": ramp["light"], "base": ramp["base"], "shade": ramp["mid"]})


# ---- props: print --------------------------------------------------------
def draw_layer_blade(img, ramp, dx: int = 0, dy: int = 0):
    """Blade of stacked horizontal layers, rising forward 1 px every 2 rows."""
    base_row, top, x0 = 38 + dy, 21 + dy, 38 + dx
    if dx or dy:
        move_fist(img, ramp, dx, dy)
    px = img.load()
    hi, lo, edge = rgb("#f5f3ff"), rgb("#c4b9ff"), rgb("#7a6cf5")
    aura = (169, 155, 255, 80)
    for r in range(base_row, top - 1, -1):
        i = base_row - r
        left = x0 + i // 2
        width = min(3, r - top + 1)
        core = hi if i % 2 == 0 else lo
        put(px, left - 1, r, aura)
        put(px, left, r, edge)
        for k in range(1, width + 1):
            put(px, left + k, r, core)
        put(px, left + width + 1, r, edge)
        put(px, left + width + 2, r, aura)
    p = palette_for(ramp, {"g": "#c3c7d0", "o": "#6d5ff0"})
    stamp(img, 37 + dx, 39 + dy, ["KggoggK"], p)       # guard
    stamp(img, 37 + dx, 45 + dy, ["KggK", ".KK."], p)  # pommel under the fist


def draw_layer_blade_level(img, ramp, dx: int, length: int = 17):
    """The same blade swung level: it points straight forward from the fist,
    its layer lines now running along its length."""
    move_fist(img, ramp, dx)
    px = img.load()
    hi, lo, edge = rgb("#f5f3ff"), rgb("#c4b9ff"), rgb("#7a6cf5")
    aura = (169, 155, 255, 80)
    x0 = 41 + dx
    for i in range(length):
        x = x0 + i
        tip = i >= length - 2
        rows = [(40, aura), (41, edge), (42, hi), (43, edge), (44, aura)] if tip else \
               [(39, aura), (40, edge), (41, hi), (42, lo), (43, edge), (44, aura)]
        for y, c in rows:
            put(px, x, y, c)
    put(px, x0 + length, 42, aura)
    p = palette_for(ramp, {"g": "#c3c7d0", "o": "#6d5ff0"})
    stamp(img, 40 + dx, 38, ["K", "g", "g", "o", "g", "g", "K"], p)  # guard, upright now


# ---- props: automation ---------------------------------------------------
def draw_mug(img, ramp, dx: int = 0, dy: int = 0):
    """Mug in the forward fist; (dx, dy) lifts it (the sip). A raised fist gets
    a forearm from the elbow in front of the chest."""
    p = palette_for(ramp, {"w": "#fffaf0", "u": "#efe7d8", "v": "#c9bfa8", "c": ramp["base"]})
    if dy:
        raise_fist(img, ramp, dx, dy)
    stamp(img, 40 + dx, 38 + dy, [
        "KKKKKK",
        "KwwwwK",
        "KucuvK",
        "KucuvK",
        "KuuuvK",
        ".KKKK.",
    ], p)
    if dx or dy:
        return
    px = img.load()
    steam = [(42, 37, 170), (42, 36, 140), (43, 35, 110), (43, 34, 80), (42, 33, 50),
             (44, 37, 120), (45, 36, 90), (45, 35, 60)]
    for x, y, a in steam:
        put(px, x, y, (235, 236, 240, a))


# ---- props: sleepless ----------------------------------------------------
# Hood coverage per row: (back x, opening x). Above HOOD_BRIM_ROW the hood
# swallows all hair; below it, hair and face in front of the opening show.
HOOD_ROWS = {
    1: (28, 33), 2: (25, 36), 3: (23, 38), 4: (22, 40), 5: (21, 41), 6: (20, 41),
    7: (20, 40), 8: (19, 39), 9: (19, 38), 10: (19, 37), 11: (19, 35), 12: (19, 33),
    13: (19, 30), 14: (19, 30), 15: (19, 30), 16: (19, 30), 17: (19, 28), 18: (19, 27),
    19: (19, 27), 20: (20, 27), 21: (20, 28), 22: (21, 29), 23: (21, 30),
}
HOOD_BRIM_ROW = 6


def draw_hood(img, ramp):
    px = img.load()
    hood = {(x, y) for y, (a, b) in HOOD_ROWS.items() for x in range(a, b + 1)}
    # Hair behind the opening that the hood doesn't cover (top tufts) goes.
    for y in range(HEAD_BOTTOM + 1):
        edge = HOOD_ROWS.get(y, (0, -1))[1]
        for x in range(FRAME):
            if (x, y) not in hood and px[x, y][3] and (y < HOOD_BRIM_ROW or x <= edge):
                px[x, y] = (0, 0, 0, 0)

    def in_front(x, y):  # visible hair/face in front of the opening
        return (y in HOOD_ROWS and x > HOOD_ROWS[y][1] and (x, y) not in hood
                and 0 <= x < FRAME and px[x, y][3] > 0)

    top = {}
    for x, y in hood:
        top[x] = min(top.get(x, 99), y)
    rim = mix(ramp["light"], (255, 255, 255), 0.12)
    colors = {}
    for x, y in hood:
        n4 = list(neighbors4(x, y))
        if any(n not in hood and (not (0 <= n[0] < FRAME and 0 <= n[1] < FRAME) or px[n][3] == 0)
               for n in n4):
            colors[(x, y)] = OUTLINE
        elif any(in_front(*n) for n in n4):
            colors[(x, y)] = rim
        elif y - top[x] <= 2 and y <= 8:
            colors[(x, y)] = ramp["light"]
        elif x - HOOD_ROWS[y][0] <= 1 or y >= 21:
            colors[(x, y)] = ramp["dark"]
        elif x == HOOD_ROWS[y][1] - 3 and 8 <= y <= 21:
            colors[(x, y)] = ramp["dark"]
        else:
            colors[(x, y)] = ramp["base"]
    for (x, y), c in colors.items():
        px[x, y] = c + (255,)
    # one drawstring hanging from the opening
    for y, c in ((24, "#8f949c"), (25, "#8f949c"), (26, "#8f949c"), (27, "#e4e7ec")):
        put(px, 31, y, rgb(c))


# ---- arm poses -----------------------------------------------------------
# The base sprite's near arm hangs at the back of the body (x 21-28) with its
# hand over the hip. NO_NEAR_ARM paints what is behind it (torso, hem, pants)
# so a different forearm can be drawn on top. Upper arm (rows 24-30) stays.
NO_NEAR_ARM = [  # x0=21, y0=31
    "KDBBBBBB",
    "KDBBBBBB",
    "KDBBBBBB",
    "KDBBBBBB",
    "KDBBBBBB",
    "KDBBBBBB",
    "KDBBBBBB",
    "_KDBBBBB",
    ".KKKKKK",
    ".KDDDDD",   # hem band continues to the back
    "._KKKKK",
    ".._KEEEE",  # pants the hanging hand used to cover
    ".._KEEJJ",
    ".._KEEEE",
    "...KEJE",
]


def remove_near_arm(img, ramp):
    stamp(img, 21, 31, NO_NEAR_ARM, palette_for(ramp))


def erase_fist(img):
    px = img.load()
    for x, y in FIST:
        if (x, y) != (38, 39):
            px[x, y] = (0, 0, 0, 0)


PHONE_ARM = [  # x0=21, y0=31: elbow bent, forearm level, hand at the chest
    "KMBBBBKKKKKKKK",
    "KMBBBBBBBBBBDK",
    "KDBBBBBBBBBBDK",
    "KDBBBBBBBBBBDK",
    "KDDDDDDDDDDDDK",
    ".KKKKKKKKKKKKK",
    ".DDDDDDDDD",  # shadow under the forearm
]

def glow_rect(img, x0, y0, x1, y1, color, alphas=(110, 45)):
    """Soft rounded glow rings around a rectangle."""
    px = img.load()
    n = len(alphas)
    for y in range(y0 - n, y1 + n + 1):
        for x in range(x0 - n, x1 + n + 1):
            dx = max(x0 - x, x - x1, 0)
            dy = max(y0 - y, y - y1, 0)
            d = max(dx, dy) + (1 if dx and dy else 0)  # clip the corners
            if 1 <= d <= n:
                put(px, x, y, (*color, alphas[d - 1]))


def draw_phone_pose(img, ramp, reach: int = 0):
    """reach > 0 holds the phone further out: the forearm gets longer."""
    p = palette_for(ramp, {"S": "#9db0ff", "c": "#3b5bdb", "t": "#2a44b0"})
    remove_near_arm(img, ramp)
    erase_fist(img)
    arm = [row[:7] + row[6] * reach + row[7:] if len(row) > 7 else row for row in PHONE_ARM]
    stamp(img, 21, 31, arm, p)
    x0, y0, x1, y1 = 37 + reach, 27, 41 + reach, 33  # phone rect
    glow_rect(img, x0, y0, x1, y1, rgb("#3b5bdb"))
    stamp(img, x0, y0, [
        "KKKKK",
        "KSScK",
        "KSccK",
        "KcccK",
        "KcctK",
        "KcttK",
        "KKKKK",
    ], p)
    stamp(img, 35 + reach, 31, ["KK", "kF", "FFk", "kFK", "KK"], p)  # near hand on the phone
    stamp(img, 42 + reach, 28, ["K.", "pK", "xK", "K."], p)            # far fingers


# ---- props: shoegaze -----------------------------------------------------
# The user's own pixel guitar (12x30, neck up). It is turned GUITAR_ANGLE
# degrees clockwise with a hard-edged rotation (8x nearest upscale, nearest
# rotate, majority colour per 8x8 block: no blending, palette kept), then the
# outline is redrawn 1 px clean around the silhouette. Colors: the blue body is
# swapped for cream so it reads on the blue shoegaze hoodie, neck wood lightened.
GUITAR_ART = [
    "......KKb...",
    ".....KbbK...",
    "....KcKK....",
    ".....def....",
    "....Kcff....",
    ".....Kg.....",
    ".....ff.....",
    ".....gh.....",
    ".....ff.....",
    ".....gh.....",
    ".....ff.....",
    ".....gh.....",
    ".....ff.....",
    ".dd..gh.....",
    ".KK..ff.....",
    ".eK..gh.....",
    ".bK..ff..dd.",
    ".Kbfdhh..dd.",
    ".KbeKff.Kbd.",
    "..Keiiidebd.",
    "..KbKKKbbd..",
    "..Kbbbbbbd..",
    ".dbbKKKKbK..",
    ".KbbKKKKbcd.",
    "KbbeeeeddcK.",
    "KeeeddddebcK",
    "KeeeeeeeddcK",
    "KcbeeeeeebcK",
    ".dKbbbbbbKK.",
    "...fddddd...",
]
GUITAR_COLORS = {
    "K": "#000000", "d": "#161515",                  # outline / pickups
    "b": "#f1e3c2", "e": "#fff8e7", "c": "#cdb68a",  # body (was blue #353c8b/#6d83c2/#2e3178)
    "f": "#6b4a35", "g": "#b07a52", "h": "#d9a066",  # neck: fret lines + wood (lightened)
    "i": "#8a8f98",                                  # bridge
}
GUITAR_ANGLE = 60           # clockwise from upright -> neck ~30 degrees above level
GUITAR_AT = (16, 28)        # screen offset of the rotated grid; body centre lands on the near hand
FRET_X = 22                 # rotated-grid column where the fretting fist grips the neck
STRAP_LEN, STRAP_DX = 10, -2  # strap rises 10 px from the upper horn, drifting 2 px back
# Mike's own near hand (and sleeve cuff) from the base sprite, redrawn on top
# of the guitar so it strums over the pickups.
NEAR_HAND = ([(x, 40) for x in range(23, 28)] + [(x, y) for y in range(41, 45) for x in range(23, 29)]
             + [(x, 45) for x in range(24, 28)])


def rotate_art(art: list[str], angle: float, scale: int = 8) -> dict:
    """Hard-edged rotation of ASCII art -> {(x, y): char}; no new colours."""
    chars = sorted({c for row in art for c in row} - {"."})
    w, h = len(art[0]), len(art)
    src = Image.new("L", (w, h), 0)
    for y, row in enumerate(art):
        for x, c in enumerate(row):
            if c != ".":
                src.putpixel((x, y), chars.index(c) + 1)
    big = src.resize((w * scale, h * scale), Image.NEAREST).rotate(-angle, Image.NEAREST, expand=True)
    bp = big.load()
    out = {}
    for by in range(big.height // scale):
        for bx in range(big.width // scale):
            cnt = Counter(bp[bx * scale + i, by * scale + j] for i in range(scale) for j in range(scale))
            v, n = cnt.most_common(1)[0]
            if v == 0 and n < scale * scale * 0.6:   # mostly-covered cell: keep the paint
                v = Counter({k: c for k, c in cnt.items() if k}).most_common(1)[0][0]
            if v:
                out[(bx, by)] = chars[v - 1]
    return out


def guitar_pixels(at=GUITAR_AT) -> dict:
    """{(x, y): char} of the rotated guitar on screen, with a fresh 1 px outline."""
    rot = rotate_art(GUITAR_ART, GUITAR_ANGLE)
    dark = "Kd"
    # paint = coloured pixels + dark pixels fully enclosed by the silhouette (pickups)
    paint = {q: c for q, c in rot.items()
             if c not in dark or all(n in rot for n in neighbors4(*q))}
    ring = {n for q in paint for n in neighbors4(*q) if n not in paint}
    pix = {q: "K" for q in ring}
    pix.update(paint)
    return {(x + at[0], y + at[1]): c for (x, y), c in pix.items()}


def draw_guitar(img, ramp, strum: int = 0):
    """strum > 0 moves the strumming hand down that many px (sleeve follows)."""
    p = palette_for(ramp, GUITAR_COLORS)
    p["S"] = rgb("#151515")
    erase_fist(img)
    before = img.copy()
    px = img.load()
    g = guitar_pixels()
    # strap: from the upper horn of the body straight up to the shoulder
    horn = min((q for q, c in g.items() if c in "bce" and q[0] < GUITAR_AT[0] + 17),
               key=lambda q: q[1])
    for t in range(1, STRAP_LEN + 1):
        put(px, horn[0] + round(t * STRAP_DX / STRAP_LEN), horn[1] - t, p["S"])
    for (x, y), ch in g.items():
        put(px, x, y, p[ch])
    bp = before.load()
    for x, y in NEAR_HAND:                                       # strumming hand on the pickups
        if bp[x, y][3]:
            put(px, x, y + strum, bp[x, y])
    for k in range(strum):                                       # sleeve cuff stretches down
        for x in range(22, 29):
            if bp[x, 39][3]:
                put(px, x, 40 + k, bp[x, 39])
    fx = GUITAR_AT[0] + FRET_X
    neck = sorted(y for (x, y), c in g.items() if x == fx and c in "fgh")
    top = (neck[0] + neck[-1]) // 2 - 2
    stamp(img, fx - 1, top, [                                    # fretting fist on the neck
        ".KK.",
        "KpkK",
        "KspK",
        "KspK",
        "KxkK",
        ".KK.",
    ], p)


# ---- forms ---------------------------------------------------------------
def build_form(name: str, base: Image.Image, roles: dict, levels: dict,
               opts: dict | None = None) -> Image.Image:
    """opts pose the props for ability frames (empty = the approved still):
    jab, arms, flare, blade, mug, reach, strum."""
    o = opts or {}
    ramp = make_ramp(FORMS[name], levels)
    img = recolor_hoodie(base, roles, levels, ramp)
    if name == "hardware":
        draw_goggles(img, ramp)
        draw_soldering_iron(img, ramp, *o.get("jab", (0, 0)))
    elif name == "robotic":
        draw_vr_visor(img, ramp, o.get("flare", False))
        if o.get("arms"):
            draw_command_arms(img, ramp, o["arms"])
    elif name == "print":
        blade = o.get("blade")
        if blade and blade[0] == "level":
            draw_layer_blade_level(img, ramp, blade[1])
        elif blade:
            draw_layer_blade(img, ramp, blade[1], blade[2])
        else:
            draw_layer_blade(img, ramp)
    elif name == "automation":
        draw_mug(img, ramp, *o.get("mug", (0, 0)))
    elif name == "sleepless":
        draw_hood(img, ramp)
        draw_phone_pose(img, ramp, o.get("reach", 0))
    elif name == "shoegaze":
        shift_head(img, SHOEGAZE_HEAD_DROP)
        # fringe hangs 1 px further forward/down: the front of the head
        # (x >= 33, original rows 0-11) moves as one rigid block
        top = SHOEGAZE_HEAD_DROP
        shift_block(img, 33, top, FRAME - 1, top + 11, 1)
        draw_guitar(img, ramp, o.get("strum", 0))
    head_top, head_bottom = 0, HEAD_BOTTOM
    if name == "shoegaze":
        head_top, head_bottom = SHOEGAZE_HEAD_DROP, HEAD_BOTTOM + SHOEGAZE_HEAD_DROP
    elif name == "sleepless":
        head_bottom = max(HOOD_ROWS)
    add_back_rim(img, head_top, head_bottom)
    return img


SHOEGAZE_HEAD_DROP = 2


def shift_block(img, x0, y0, x1, y1, dy) -> None:
    """Move the rectangle [x0..x1] x [y0..y1] down by dy as one rigid piece."""
    px = img.load()
    block = {(x, y): px[x, y] for y in range(y0, y1 + 1) for x in range(x0, x1 + 1) if px[x, y][3]}
    for x, y in block:
        px[x, y] = (0, 0, 0, 0)
    for (x, y), c in block.items():
        if 0 <= y + dy < FRAME:
            px[x, y + dy] = c


RIM = rgb("#4a4560")


def add_back_rim(img, y0: int, y1: int, crown_x_max: int = 31) -> None:
    """1 px rim highlight just inside the back (and top-back) silhouette of
    the hair or hood, so it stays readable on a near-black background. The
    black outline itself is kept."""
    src = img.copy()
    sp, px = src.load(), img.load()

    def opaque(x, y):
        return 0 <= x < FRAME and 0 <= y < FRAME and sp[x, y][3] > 0

    def dark(x, y):
        return opaque(x, y) and is_dark_neutral(sp[x, y])

    for y in range(y0, y1 + 1):              # back edge, row by row
        xs = [x for x in range(FRAME) if opaque(x, y)]
        if xs and dark(xs[0] + 1, y):
            px[xs[0] + 1, y] = RIM + (255,)
    for x in range(crown_x_max + 1):         # crown, column by column
        ys = [y for y in range(y0, y1 + 1) if opaque(x, y)]
        if ys and dark(x, ys[0] + 1) and opaque(x - 1, ys[0] + 1):
            px[x, ys[0] + 1] = RIM + (255,)


# Contact sheets are checked against the game's near-black background.
SHEET_TILE_BG = rgb("#0d0b12") + (255,)
SHEET_PAGE_BG = (24, 21, 32, 255)
SHEET_TEXT = (220, 216, 232, 255)


def write_contact_sheet(forms: dict[str, Image.Image], scale: int = 8) -> None:
    cols = 3
    rows = (len(forms) + cols - 1) // cols
    cell, pad, label = FRAME * scale, 24, 36
    W = cols * cell + (cols + 1) * pad
    H = rows * (cell + label) + (rows + 1) * pad
    sheet = Image.new("RGBA", (W, H), SHEET_PAGE_BG)
    d = ImageDraw.Draw(sheet)
    try:
        font = ImageFont.load_default(size=22)
    except TypeError:
        font = ImageFont.load_default()
    for i, (name, img) in enumerate(forms.items()):
        c, r = i % cols, i // cols
        x = pad + c * (cell + pad)
        y = pad + r * (cell + label + pad)
        d.rectangle([x, y, x + cell - 1, y + cell - 1], fill=SHEET_TILE_BG)
        sheet.alpha_composite(img.resize((cell, cell), Image.NEAREST), (x, y))
        hoodie = FORMS[name] or "black (original)"
        d.text((x, y + cell + 6), f"{name}   hoodie {hoodie}", fill=SHEET_TEXT, font=font)
    sheet.save(CONTACT_SHEET)


# ---- companions ----------------------------------------------------------
# Drawn from simple shapes (boxes, disks, thick segments) with automatic
# outlines and top-lit bevel shading, so step 3 can pose them part by part.
COMPANIONS = {
    "robotic": "mirror-bot",     # small humanoid, copies Mike's animations
    "automation": "robot-arm",   # 6-axis industrial arm on a round base
}
COMPANION_SHEET = SPRITES / "companions-contact-sheet.png"


def m_box(x0, y0, x1, y1, corner=0) -> set:
    pts = {(x, y) for x in range(x0, x1 + 1) for y in range(y0, y1 + 1)}
    for i in range(corner):
        for j in range(corner - i):
            for cx, cy in ((x0 + i, y0 + j), (x1 - i, y0 + j), (x0 + i, y1 - j), (x1 - i, y1 - j)):
                pts.discard((cx, cy))
    return pts


def m_disk(cx, cy, r) -> set:
    return {(x, y) for x in range(int(cx - r) - 1, int(cx + r) + 2)
            for y in range(int(cy - r) - 1, int(cy + r) + 2)
            if (x + 0.5 - cx) ** 2 + (y + 0.5 - cy) ** 2 <= r * r}


def m_capsule(p0, p1, r) -> set:
    (ax, ay), (bx, by) = p0, p1
    dx, dy = bx - ax, by - ay
    L2 = dx * dx + dy * dy or 1
    pts = set()
    for x in range(int(min(ax, bx) - r) - 1, int(max(ax, bx) + r) + 2):
        for y in range(int(min(ay, by) - r) - 1, int(max(ay, by) + r) + 2):
            px_, py_ = x + 0.5, y + 0.5
            t = max(0.0, min(1.0, ((px_ - ax) * dx + (py_ - ay) * dy) / L2))
            if (px_ - ax - t * dx) ** 2 + (py_ - ay - t * dy) ** 2 <= r * r:
                pts.add((x, y))
    return pts


def paint(img, mask: set, tones: dict, outline: bool = True) -> None:
    """Fill a shape: black outline on its edge, bevel shading inside
    (light on top, shade on the bottom/back edge)."""
    px = img.load()
    for x, y in mask:
        if outline and any(n not in mask for n in neighbors4(x, y)):
            c = OUTLINE
        elif (x, y - 2) not in mask:
            c = tones["light"]
        elif (x, y + 2) not in mask or (x - 2, y) not in mask:
            c = tones["shade"]
        else:
            c = tones["base"]
        put(px, x, y, c)


def tones(light, base, shade) -> dict:
    return {"light": rgb(light), "base": rgb(base), "shade": rgb(shade)}


BOT_GRAY = tones("#f4f5f7", "#d6d9df", "#a7adb8")
BOT_BODY = tones("#e1e5ec", "#bfc6d1", "#929bab")
BOT_GRAY_FAR = tones("#c2c7cf", "#a7adb8", "#868d99")
BOT_VIOLET = tones("#c4b5fd", "#8b5cf6", "#5b3bb8")
BOT_VIOLET_FAR = tones("#9d83f3", "#6d48d6", "#47309a")


# MIRROR LINK for the bot: same idea as Mike's COMMAND_ARMS, scaled to its body.
BOT_COMMAND_ARMS = {
    1: (((33.5, 39.5), (40.5, 39.5)), ((29.5, 38.5), (38.5, 38.5))),
    2: (((33.5, 39.5), (41.5, 35.5)), ((29.5, 38.5), (39.5, 33.5))),
}
BOT_LAYERS = ("far_leg", "near_leg", "back", "body", "head", "arm")



def mirror_bot_layers(arms: int = 0, flare: bool = False) -> dict[str, Image.Image]:
    """The bot as separate layers (drawn in BOT_LAYERS order) so its parts can
    move like Mike's in the animations."""
    L = {k: Image.new("RGBA", (FRAME, FRAME), (0, 0, 0, 0)) for k in BOT_LAYERS}
    # far leg (behind), near leg
    paint(L["far_leg"], m_box(25, 48, 29, 55), BOT_GRAY_FAR)
    paint(L["far_leg"], m_box(25, 55, 29, 60), BOT_GRAY_FAR)
    paint(L["far_leg"], m_disk(27.5, 55.5, 2.1), BOT_VIOLET_FAR)
    paint(L["far_leg"], m_box(25, 59, 32, 62, 1), BOT_GRAY_FAR)
    paint(L["near_leg"], m_box(28, 48, 32, 55), BOT_GRAY)
    paint(L["near_leg"], m_box(28, 55, 32, 60), BOT_GRAY)
    paint(L["near_leg"], m_disk(30.5, 55.5, 2.1), BOT_VIOLET)
    paint(L["near_leg"], m_box(28, 59, 36, 62, 1), BOT_GRAY)
    # hips, torso, chest core, neck
    body = L["body"]
    paint(body, m_box(25, 45, 33, 49, 1), BOT_VIOLET)
    paint(body, m_box(23, 33, 35, 47, 2), BOT_BODY)
    stamp(body, 32, 37, ["KK", "vV", "VV", "KK"], {"K": OUTLINE, "v": rgb("#ede9fe"), "V": rgb("#a78bfa")})
    paint(body, m_box(27, 31, 31, 34), BOT_VIOLET)
    # head, ear joint, antenna, glowing visor on the front of the head
    head = L["head"]
    paint(head, m_box(22, 19, 36, 32, 3), BOT_GRAY)
    paint(head, m_disk(26.5, 26.5, 2.3), BOT_VIOLET)
    paint(head, m_box(27, 15, 28, 19), BOT_GRAY_FAR)
    paint(head, m_disk(28, 15, 1.8), BOT_VIOLET)
    glow_rect(head, 31, 24, 37, 27, rgb("#93c5fd"), alphas=(150, 70, 30) if flare else (90,))
    stamp(head, 30, 23, [
        "KKKKKKKK",
        "KGGggggK",
        "KGgggggK",
        "KgggggcK",
        "KgcccccK",
        "KKKKKKK.",
    ], {"K": OUTLINE, "G": rgb("#dbeafe"), "g": rgb("#dbeafe" if flare else "#93c5fd"),
        "c": rgb("#93c5fd" if flare else "#6b9ae6")})
    arm = L["arm"]
    if arms:
        far, near = BOT_COMMAND_ARMS[arms]
        bot_hand = {"light": BOT_GRAY["light"], "base": BOT_GRAY["base"], "shade": BOT_GRAY["shade"]}
        for img_, seg, t in ((L["back"], far, BOT_GRAY_FAR), (arm, near, BOT_GRAY)):
            (ax, ay), (bx, by) = seg
            n = ((bx - ax) ** 2 + (by - ay) ** 2) ** 0.5
            paint(img_, m_capsule(seg[0], seg[1], 2.3), t)
            paint(img_, m_disk(bx + (bx - ax) / n * 2.4, by + (by - ay) / n * 2.4, 2.4),
                  BOT_VIOLET if img_ is arm else BOT_VIOLET_FAR)
        paint(arm, m_disk(29.5, 37, 2.6), BOT_VIOLET)          # shoulder joint on top
    else:
        # near arm: shoulder, upper arm, elbow, forearm, hand
        paint(arm, m_box(27, 38, 31, 43), BOT_GRAY)
        paint(arm, m_disk(29.5, 37, 2.6), BOT_VIOLET)
        paint(arm, m_box(27, 44, 31, 48), BOT_GRAY)
        paint(arm, m_disk(29.5, 44, 2.0), BOT_VIOLET)
        paint(arm, m_box(27, 48, 32, 51, 1), BOT_GRAY_FAR)
    return L


def draw_mirror_bot(**kw) -> Image.Image:
    """Small humanoid (2/3 of Mike's height), feet on Mike's baseline."""
    img = Image.new("RGBA", (FRAME, FRAME), (0, 0, 0, 0))
    for k, layer in mirror_bot_layers(**kw).items():
        img.alpha_composite(layer)
    return img


ARM_BLUE = tones("#3b5bdb", "#1e3a8a", "#172554")
ARM_GRAY = tones("#e5e7eb", "#9aa0ab", "#6b7280")
ARM_DARK = tones("#6b7280", "#4b5563", "#374151")


ARM_J2 = (24.5, 47.5)
ARM_REST = ((7, -21), (17, 0))   # link 2 (1:3 slope) and link 3 (level) vectors


def draw_robot_arm(l2=ARM_REST[0], l3=ARM_REST[1], grip: int = 0, led: bool = False,
                   ) -> Image.Image:
    """6-axis industrial arm, facing right, on a round base. l2/l3 are the
    link vectors; poses only use exact slopes (level, 1:1, 1:2, 1:3) so the
    links come out straight. grip=1 closes the jaws by 1 px."""
    img = Image.new("RGBA", (FRAME, FRAME), (0, 0, 0, 0))
    paint(img, m_box(11, 58, 37, 62, 2), ARM_DARK)            # floor plate
    px = img.load()
    for x in range(13, 36):                                    # warning band
        put(px, x, 60, rgb("#9b93b0") if (x // 2) % 2 == 0 else rgb("#1f2937"))
    paint(img, m_box(15, 53, 33, 58, 2), ARM_GRAY)            # round base (J1)
    paint(img, m_box(18, 43, 30, 54, 2), ARM_BLUE)            # shoulder housing
    put(px, 21, 47, rgb("#93c5fd") if led else rgb("#172554"))  # status LED
    j2 = ARM_J2
    j3 = (j2[0] + l2[0], j2[1] + l2[1])
    j5 = (j3[0] + l3[0], j3[1] + l3[1])
    paint(img, m_capsule(j2, j3, 3.6), ARM_BLUE)              # upper arm (link 2)
    paint(img, m_disk(*j2, 4.2), ARM_GRAY)                    # J2
    paint(img, m_disk(*j2, 1.8), ARM_DARK)
    hx, hy = int(j3[0] - 7.5), int(j3[1] - 6.5)
    paint(img, m_box(hx, hy, hx + 6, hy + 7, 2), ARM_BLUE)    # J3 motor housing
    paint(img, m_capsule(j3, j5, 2.8), ARM_BLUE)              # forearm (link 3, J4 roll)
    paint(img, m_disk(*j3, 3.8), ARM_GRAY)                    # J3
    paint(img, m_disk(*j3, 1.6), ARM_DARK)
    paint(img, m_disk(*j5, 2.6), ARM_GRAY)                    # J5 wrist
    if tuple(l3) == ARM_REST[1]:                               # level: the approved boxes
        paint(img, m_box(51, 23, 52, 30), ARM_GRAY)           # J6 flange
        paint(img, m_box(53, 22 + grip, 57, 24 + grip), ARM_DARK)  # gripper jaws
        paint(img, m_box(53, 28 - grip, 57, 30 - grip), ARM_DARK)
    else:                                                      # same parts along the link
        n3 = (l3[0] ** 2 + l3[1] ** 2) ** 0.5
        u = (l3[0] / n3, l3[1] / n3)
        n = (-u[1], u[0])

        def at(a, b):
            return (j5[0] + u[0] * a + n[0] * b, j5[1] + u[1] * a + n[1] * b)
        paint(img, m_capsule(at(3.5, -3.5), at(3.5, 3.5), 1.1), ARM_GRAY)
        for side in (-1, 1):
            off = side * (3.0 - grip)
            paint(img, m_capsule(at(5.5, off), at(8.5, off), 1.4), ARM_DARK)
    return img


def robot_arm_tip(l2, l3, reach: float = 10.0) -> tuple[float, float]:
    j5 = (ARM_J2[0] + l2[0] + l3[0], ARM_J2[1] + l2[1] + l3[1])
    n3 = (l3[0] ** 2 + l3[1] ** 2) ** 0.5
    return j5[0] + l3[0] / n3 * reach, j5[1] + l3[1] / n3 * reach


def write_companion_sheet(forms: dict, companions: dict, scale: int = 8) -> None:
    cell, pad, label = FRAME * scale, 24, 36
    W = 2 * cell + 3 * pad
    H = len(companions) * (cell + label) + (len(companions) + 1) * pad
    sheet = Image.new("RGBA", (W, H), SHEET_PAGE_BG)
    d = ImageDraw.Draw(sheet)
    try:
        font = ImageFont.load_default(size=22)
    except TypeError:
        font = ImageFont.load_default()
    for r, (form, comp) in enumerate(companions.items()):
        y = pad + r * (cell + label + pad)
        for c, (img, text) in enumerate(((forms[form], f"{form} (Mike)"),
                                         (comp, f"{COMPANIONS[form]} companion"))):
            x = pad + c * (cell + pad)
            d.rectangle([x, y, x + cell - 1, y + cell - 1], fill=SHEET_TILE_BG)
            sheet.alpha_composite(img.resize((cell, cell), Image.NEAREST), (x, y))
            d.text((x, y + cell + 6), text, fill=SHEET_TEXT, font=font)
    sheet.save(COMPANION_SHEET)


def step2() -> dict[str, Image.Image]:
    base = load_rgba(BASE_RIGHT) if BASE_RIGHT.exists() else make_base_right()
    roles = hoodie_roles(base)
    levels = shade_levels(base, roles)
    print("hoodie shades:", ", ".join(f"{hexc(c)}={n}" for c, n in
                                       sorted(levels.items(), key=lambda kv: lum(kv[0]))),
          "| seams=darkest")
    forms = {}
    for name in FORMS:
        img = build_form(name, base, roles, levels)
        out = SPRITES / name / "base.png"
        out.parent.mkdir(parents=True, exist_ok=True)
        img.save(out)
        forms[name] = img
        print(f"wrote {out.relative_to(ROOT).as_posix()}")
    write_contact_sheet(forms)
    print(f"wrote {CONTACT_SHEET.relative_to(ROOT).as_posix()}")

    companions = {"robotic": draw_mirror_bot(), "automation": draw_robot_arm()}
    for form, img in companions.items():
        out = SPRITES / form / "companion" / "base.png"
        out.parent.mkdir(parents=True, exist_ok=True)
        img.save(out)
        print(f"wrote {out.relative_to(ROOT).as_posix()} ({COMPANIONS[form]})")
    write_companion_sheet(forms, companions)
    print(f"wrote {COMPANION_SHEET.relative_to(ROOT).as_posix()}")
    return forms


# --------------------------------------------------------------------------
# Step 3: animations
# --------------------------------------------------------------------------
# Every frame is the approved still cut into layers (legs, body, head, near
# arm) that are moved by whole pixels: shifted, row-sheared (each row slides
# a whole number of px), or squashed by deleting identical shin rows. Nothing
# is resampled, so every colour in a frame comes from the still or its props.
BASELINE = 62          # bottom row of the shoes in every frame except jumps
LEG_TOP = 42           # first pants row under the hoodie hem: legs start here
FOOT_TOP = 57          # shoes move rigidly with their foot
KNEE = 52              # rows KNEE..KNEE+3 are straight shin rows that squash/tuck delete
NEAR_LEG_MAX_X = 31    # x <= 31 is the near leg (it reaches the baseline), the rest the far leg

# Near arm of the still (hangs at the back of the body): row -> (x0, x1), outline included.
ARM_ROWS = {28: (22, 28), 29: (22, 28), 30: (22, 27), **{y: (21, 27) for y in range(31, 38)},
            38: (22, 27), 39: (22, 27), 40: (23, 27), **{y: (23, 28) for y in range(41, 45)},
            45: (24, 27)}
ARM_PIVOT, ARM_BOTTOM = 28, 45
FREE_ARM = {"hardware", "robotic", "print", "automation"}   # near hand is empty, it can swing


def rnd(v: float) -> int:
    return int(math.floor(v + 0.5))


@dataclass
class Rig:
    near_leg: dict
    far_leg: dict
    body: dict
    head: dict
    arm: dict
    back: dict = field(default_factory=dict)   # behind the body, moves with it
    leg_top: int = LEG_TOP
    foot_top: int = FOOT_TOP
    knee: int = KNEE
    arm_pivot: int = ARM_PIVOT
    arm_bottom: int = ARM_BOTTOM
    leg_fn: object = None   # (side, foot dx, lift, squash, tuck, hip dx) -> pixels; redraws legs


@dataclass
class Pose:
    body: int = 0                 # body dy (hips up to the neck, arms, props)
    head: int | None = None       # head dy; None = with the body
    near: tuple = (0, 0)          # near foot (dx, lift)
    far: tuple = (0, 0)           # far foot (dx, lift)
    squash: int = 0               # shin rows removed, feet stay down (knees bend)
    tuck: int = 0                 # shin rows removed, hips stay (feet come up)
    arm: int = 0                  # near hand dx (arm row-sheared from the shoulder)
    hips: int = 0                 # both thighs slide this far toward one hip point


def layer_of(img: Image.Image) -> dict:
    px = img.load()
    return {(x, y): px[x, y] for y in range(FRAME) for x in range(FRAME) if px[x, y][3]}


def blit(px, layer: dict, dx: int = 0, dy: int = 0) -> None:
    for (x, y), c in layer.items():
        put(px, x + dx, y + dy, c)


def leg_pixels(leg: dict, rig: Rig, dx: int, lift: int, squash: int, tuck: int, ts: int = 0) -> dict:
    """ts moves the top of the thigh, dx the foot; rows between slide by whole
    px in proportion (a row shear), the shoe moves rigidly."""
    k = squash + tuck
    top, ftop = rig.leg_top + squash, rig.foot_top - tuck
    out = {}
    for (x, y), c in leg.items():
        if rig.knee <= y < rig.knee + k:
            continue
        ny = y + squash if y < rig.knee else y - tuck
        sx = dx if ny >= ftop else rnd(ts + (dx - ts) * max(0, ny - top) / (ftop - top))
        out[(x + sx, ny - lift)] = c
    return out


def compose(rig: Rig, pose: Pose) -> Image.Image:
    img = Image.new("RGBA", (FRAME, FRAME), (0, 0, 0, 0))
    px = img.load()
    for side, leg, (dx, lift), ts in (("far", rig.far_leg, pose.far, -pose.hips),
                                      ("near", rig.near_leg, pose.near, pose.hips)):
        if rig.leg_fn and not (pose.squash or pose.tuck) and (dx, lift, ts) != (0, 0, 0):
            blit(px, rig.leg_fn(side, dx, lift, pose.squash, pose.tuck, ts))
        else:
            blit(px, leg_pixels(leg, rig, dx, lift, pose.squash, pose.tuck, ts))
    blit(px, rig.back, 0, pose.body)
    blit(px, rig.body, 0, pose.body)
    head_dy = pose.body if pose.head is None else pose.head
    blit(px, rig.head, 0, head_dy)
    if head_dy < pose.body:                     # neck stretches: no gap under a lagging head
        bottoms = {}
        for x, y in rig.head:
            bottoms[x] = max(bottoms.get(x, -1), y)
        for x, hb in bottoms.items():
            c = rig.body.get((x, hb + 1))
            if c and c[3] == 255:
                for y in range(hb + head_dy + 1, hb + pose.body + 1):
                    if px[x, y][3] == 0:
                        px[x, y] = c
    span = rig.arm_bottom - rig.arm_pivot
    arm = {(x + rnd(pose.arm * max(0, y - rig.arm_pivot) / span), y): c
           for (x, y), c in rig.arm.items()}
    blit(px, arm, 0, pose.body)
    return img


def prop_mask(name: str) -> set:
    """Prop pixels at leg height that may match the legs' colours by chance
    (the guitar's outline over the pants) and must stay with the body."""
    return set(guitar_pixels()) if name == "shoegaze" else set()


def mike_rig(name: str, base, roles, levels, opts: dict | None = None) -> Rig:
    full = build_form(name, base, roles, levels, opts)
    fp, bp = full.load(), base.load()
    props = prop_mask(name)
    # Legs = everything from the hoodie hem down (pants + shoes) except the two
    # hands, plus the pants hidden behind the near hand (from NO_NEAR_ARM), so
    # the whole leg moves and nothing of it stays behind on the body.
    hands = set(FIST) | {(x, y) for y, (x0, x1) in ARM_ROWS.items() if y >= LEG_TOP
                         for x in range(x0, x1 + 1)}
    legs = {(x, y): bp[x, y] for y in range(LEG_TOP, FRAME) for x in range(FRAME)
            if bp[x, y][3] and (x, y) not in hands}
    behind = Image.new("RGBA", (FRAME, FRAME), (0, 0, 0, 0))
    stamp(behind, 21, 31, NO_NEAR_ARM, palette_for(make_ramp(FORMS[name], levels)))
    behind = layer_of(behind)
    legs.update({q: c for q, c in behind.items() if q[1] >= LEG_TOP})
    near = {q: c for q, c in legs.items() if q[0] <= NEAR_LEG_MAX_X}
    far = {q: c for q, c in legs.items() if q[0] > NEAR_LEG_MAX_X}
    upper = {}
    for y in range(FRAME):
        for x in range(FRAME):
            c = fp[x, y]
            if c[3] and not (legs.get((x, y)) == c and (x, y) not in props):
                upper[(x, y)] = c
    arm = {}
    if name in FREE_ARM and not (opts or {}).get("arms"):
        for y, (x0, x1) in ARM_ROWS.items():
            for x in range(x0, x1 + 1):
                if (x, y) in upper:
                    arm[(x, y)] = upper.pop((x, y))
        upper.update({q: c for q, c in behind.items() if q[1] < LEG_TOP})
    # The head (hair included) stays locked to the body: nothing on it lags.
    return Rig(near, far, upper, {}, arm)


def bot_rig(**kw) -> Rig:
    L = {k: layer_of(v) for k, v in mirror_bot_layers(**kw).items()}
    return Rig(L["near_leg"], L["far_leg"], L["body"], L["head"], L["arm"], back=L["back"],
               leg_top=48, foot_top=59, knee=50, arm_pivot=37, arm_bottom=51, leg_fn=bot_leg)


BOT_LEG = {  # hip, ankle (rest), foot box offset from the ankle, tones
    "far": ((27.5, 48.5), (27.5, 58.5), BOT_GRAY_FAR, BOT_VIOLET_FAR),
    "near": ((30.5, 48.5), (30.5, 58.5), BOT_GRAY, BOT_VIOLET),
}


def bot_leg(side, dx, lift, squash, tuck, ts) -> dict:
    """A posed bot leg: thigh and shin as rigid segments, knee bending forward
    when the leg is shortened, foot flat."""
    (hx, hy), (ax, ay), gray, violet = BOT_LEG[side]
    hip = (hx + ts, hy + squash)
    ankle = (ax + dx, ay - lift - tuck)
    d = math.hypot(ankle[0] - hip[0], ankle[1] - hip[1])
    seg = (ay - hy) / 2
    mx, my = (hip[0] + ankle[0]) / 2, (hip[1] + ankle[1]) / 2
    bend = math.sqrt(max(0.0, seg * seg - (d / 2) ** 2))
    nx, ny = (ankle[1] - hip[1]) / d, -(ankle[0] - hip[0]) / d    # perpendicular, forward
    if nx < 0:
        nx, ny = -nx, -ny
    knee = (mx + nx * bend, my + ny * bend)
    img = Image.new("RGBA", (FRAME, FRAME), (0, 0, 0, 0))
    paint(img, m_capsule(hip, knee, 2.4), gray)
    paint(img, m_capsule(knee, ankle, 2.4), gray)
    paint(img, m_disk(*knee, 2.1), violet)
    fx, fy = int(ankle[0] - 2.5), int(ankle[1] + 0.5)
    paint(img, m_box(fx, fy, fx + 7 if side == "far" else fx + 8, fy + 3, 1), gray)
    return layer_of(img)


# ---- shared motion -------------------------------------------------------
# Walk: each foot slides back on the ground for 3 frames (stance), then swings
# forward lifted for 3 (A = near leg, B = far leg, half a cycle apart). Feet
# are given relative to the hips; REST_* is where each foot sits in the still.
WALK_A = [7, 2, -2, -7, -3, 3]
WALK_A_LIFT = [0, 0, 0, 0, 2, 1]
WALK_BOB = [1, 0, 0, 1, 0, 0]        # down on the contact frames, up while passing


def walk_poses(rest_near: int, rest_far: int, scale: float = 1.0, arm: float = 0.5,
               hips: int = 2) -> list[Pose]:
    poses = []
    for i in range(6):
        a, b = WALK_A[i], WALK_A[(i + 3) % 6]
        poses.append(Pose(
            body=WALK_BOB[i],
            near=(rnd(a * scale) - rest_near, WALK_A_LIFT[i]),
            far=(rnd(b * scale) - rest_far, WALK_A_LIFT[(i + 3) % 6]),
            arm=rnd(-a * arm), hips=hips))                   # arm opposite the near leg
    return poses


IDLE = [Pose(0), Pose(1), Pose(1), Pose(0)]                  # whole body bobs 1 px, head locked on
MIKE_JUMP = [
    # legs move rigidly here (foot dx == hip dx): no row shear, so no ripple
    Pose(body=2, squash=2, arm=-2),                                     # crouch
    Pose(body=0, tuck=4, arm=2),                                        # rising, legs tucked
    Pose(body=0, near=(-1, 1), far=(1, 1), hips=-1, arm=1),             # falling, legs out
    Pose(body=2, near=(-1, 0), far=(1, 0), squash=2, hips=-1, arm=-1),  # landing
]
BOT_JUMP = [  # short legs: squash/tuck delete straight thigh rows, feet barely shift
    Pose(body=2, near=(1, 0), far=(-1, 0), squash=2, arm=-1),
    Pose(body=0, near=(1, 0), far=(-1, 0), tuck=3, arm=1),
    Pose(body=0, near=(-1, 0), far=(1, 0), arm=1),
    Pose(body=2, near=(1, 0), far=(-1, 0), squash=2, arm=-1),
]
ANIM_INFO = {  # frames, fps, loop
    "idle": (4, 5, True), "walk": (6, 10, True), "jump": (4, 8, False), "ability": (6, 10, False),
}


# ---- effect pixels -------------------------------------------------------
def fx_points(img, pts, color) -> None:
    px = img.load()
    for p in pts:
        x, y = p[0], p[1]
        a = p[2] if len(p) > 2 else 255
        put(px, x, y, (*color, a))


def fx_arc(img, cx, cy, r, color, alpha=255, spread=60, min_x=None) -> None:
    """1 px arc of radius r opening to the right (sound / light waves)."""
    px = img.load()
    lim = math.radians(spread)
    for y in range(int(cy - r) - 1, int(cy + r) + 2):
        for x in range(int(cx), int(cx + r) + 2):
            d = math.hypot(x + 0.5 - cx, y + 0.5 - cy)
            if abs(d - r) <= 0.5 and abs(math.atan2(y + 0.5 - cy, x + 0.5 - cx)) <= lim:
                if (min_x is None or x >= min_x) and y <= BASELINE:
                    put(px, x, y, (*color, alpha))


def fx_sparks(img, frame: int, tip: tuple) -> None:
    tx, ty = tip
    core, spark = rgb("#ffffff"), rgb("#ddd6fe")
    # solder flash at the tip, then sparks that pop up a little and fall
    pts = {
        2: ([(1, 0), (2, -1), (2, 1), (1, -1)], [(1, 0)]),
        3: ([(1, 0), (2, -2), (3, -1), (2, 1), (3, 2), (0, 2), (4, 0), (1, -3)], [(1, 0), (2, 0)]),
        4: ([(3, -2, 220), (5, 1, 200), (2, 4, 190), (4, 5, 170), (0, 6, 150), (6, 3, 140)], [(1, 0)]),
        5: ([(4, 4, 150), (6, 7, 120), (2, 9, 110), (5, 11, 80), (1, 12, 60)], []),
    }.get(frame, ([], []))
    fx_points(img, [(tx + p[0], ty + p[1], *p[2:]) for p in pts[0]], spark)
    fx_points(img, [(tx + p[0], ty + p[1]) for p in pts[1]], core)


def fx_streaks(img, rows, x0, x1, strength: float) -> None:
    """Fading layer-line streaks where the print blade swept through."""
    px = img.load()
    for r in rows:
        a = int(210 * strength * (0.45 + 0.55 * (r - rows[0]) / max(1, rows[-1] - rows[0])))
        c = rgb("#f5f3ff") if (r // 2) % 2 == 0 else rgb("#c4b9ff")
        start = x0 + (rows[-1] - r) // 2          # the sweep fans out from the fist
        for x in range(start, x1):
            if (x + r) % 6 != 0:                    # dashed, like printed layers
                put(px, x, r, (*c, a))


def fx_notification(img, x, y, alpha) -> None:
    px = img.load()
    for dx in range(3):
        for dy in range(3):
            c = rgb("#ffffff") if (dx, dy) == (1, 1) else rgb("#3b5bdb")
            put(px, x + dx, y + dy, (*c, alpha))


FADE = [255, 200, 140, 85, 40]


# ---- abilities -----------------------------------------------------------
# MIRROR LINK (robotic): (arm stage, visor flare) per frame, shared by Mike and
# the mirror-bot so both throw their arms up in the same commanding pose.
MIRROR_LINK = [(1, False), (2, False), (2, True), (2, True), (2, True), (1, False)]

def mike_ability(name: str, rig_for) -> list[Image.Image]:
    frames = []
    if name == "hardware":                      # iron lifted to chest height, solder sparks fall
        for i, jab in enumerate([(0, 0), (0, -6), (1, -10), (1, -10), (1, -10), (0, -5)]):
            img = compose(rig_for({"jab": jab}), Pose())
            fx_sparks(img, i, (56 + jab[0], 41 + jab[1]))
            frames.append(img)
    elif name == "robotic":                     # MIRROR LINK: both arms up, visor flares
        for arms, flare in MIRROR_LINK:
            frames.append(compose(rig_for({"arms": arms, "flare": flare}), Pose()))
    elif name == "print":                       # horizontal swing, fading layer streaks
        blades = [None, ("up", -1, -2), ("level", 3), ("level", 4), ("level", 2), None]
        streak = [0, 0, 1.0, 0.6, 0.35, 0.15]
        rows = [list(range(24, 39, 2)), list(range(24, 39, 2)), list(range(30, 39, 2)),
                list(range(34, 39, 2)), [36, 38]]
        for i, blade in enumerate(blades):
            img = compose(rig_for({"blade": blade} if blade else {}), Pose())
            if streak[i]:
                fx_streaks(img, rows[i - 1] if i >= 2 else rows[0], 44, 61, streak[i])
            frames.append(img)
    elif name == "automation":                  # SET & FORGET: sip while the arm works
        for mug in [(0, 0), (0, -7), (-1, -14), (-2, -20), (-2, -20), (0, -9)]:
            frames.append(compose(rig_for({"mug": mug}), Pose()))
    elif name == "sleepless":                   # phone out, light wave + notifications
        reach = [0, 2, 4, 4, 4, 3]
        notes = [(1, 23, 5), (2, 33, 4), (3, 27, 5)]   # (born, y, px per frame)
        for i, d in enumerate(reach):
            img = compose(rig_for({"reach": d}), Pose())
            src = (42 + d, 30)
            for born in (1, 3):
                age = i - born
                if 0 <= age < 4:
                    fx_arc(img, *src, 4 + 5 * age, rgb("#3b5bdb"), FADE[age], spread=55)
                    fx_arc(img, *src, 3 + 5 * age, rgb("#9db0ff"), FADE[age] // 3, spread=55)
            for born, y, speed in notes:
                age = i - born
                if 0 <= age < 5:
                    fx_notification(img, 45 + d + speed * age, y - age, FADE[age])
            frames.append(img)
    elif name == "shoegaze":                    # strum, sound-wave arcs expanding forward
        strum = [0, 2, 1, 0, 2, 1]
        for i, s in enumerate(strum):
            img = compose(rig_for({"strum": s}), Pose())
            for born in (1, 4):
                age = i - born
                if 0 <= age < 5:
                    fx_arc(img, 30, 42, 14 + 6 * age, rgb("#60a5fa"), FADE[age], spread=40)
                    fx_arc(img, 30, 42, 11 + 6 * age, rgb("#60a5fa"), FADE[age] // 3, spread=40,
                           min_x=42)
            frames.append(img)
    return frames


ARM_ATTACK = [  # SET & FORGET, in step with Mike's 6-frame sip
    (ARM_REST[0], ARM_REST[1], 0),
    ((0, -21), (12, -12), 0),     # wind up: upper arm upright, forearm 1:1 up
    ((15, -15), (12, 12), 1),     # strike: 1:1 forward, forearm 1:1 down, jaws shut
    ((15, -15), (12, 12), 1),     # impact
    ((10, -20), (16, 8), 0),      # recover: 1:2 and 2:1
    (ARM_REST[0], ARM_REST[1], 0),
]


def robot_arm_frames() -> dict[str, list[Image.Image]]:
    idle = [draw_robot_arm(grip=g, led=led) for g, led in ((0, True), (0, False), (1, False), (1, True))]
    attack = []
    for i, (l2, l3, grip) in enumerate(ARM_ATTACK):
        img = draw_robot_arm(l2, l3, grip, led=True)
        if i in (3, 4):
            tx, ty = robot_arm_tip(l2, l3, 9)
            pts = [(1, 0), (0, 1), (-1, 0), (0, -1), (2, 2), (-2, 2), (2, -2), (-2, -2), (3, 0), (0, 3)] \
                if i == 3 else [(3, 3, 150), (-3, 3, 130), (4, -1, 110), (0, 4, 90)]
            fx_points(img, [(rnd(tx) + p[0], rnd(ty) + p[1], *p[2:]) for p in pts], rgb("#93c5fd"))
            if i == 3:
                fx_points(img, [(rnd(tx), rnd(ty))], rgb("#ffffff"))
        attack.append(img)
    return {"idle": idle, "ability": attack}


def mirror_bot_frames() -> dict[str, list[Image.Image]]:
    rig = bot_rig()
    out = {
        "idle": [compose(rig, p) for p in IDLE],
        "walk": [compose(rig, p) for p in walk_poses(rest_near=-1, rest_far=2, scale=0.6, arm=0.4, hips=0)],
        "jump": [compose(rig, p) for p in BOT_JUMP],
    }
    # MIRROR LINK: the bot strikes the same pose as Mike, frame for frame
    out["ability"] = [compose(bot_rig(arms=arms, flare=flare), Pose())
                      for arms, flare in MIRROR_LINK]
    return out


def mike_frames(name: str, base, roles, levels) -> dict[str, list[Image.Image]]:
    rig = mike_rig(name, base, roles, levels)
    arm = 0.5 if name in FREE_ARM else 0.0
    return {
        "idle": [compose(rig, p) for p in IDLE],
        "walk": [compose(rig, p) for p in walk_poses(rest_near=-3, rest_far=4, arm=arm, hips=1)],
        "jump": [compose(rig, p) for p in MIKE_JUMP],
        "ability": mike_ability(name, lambda o: mike_rig(name, base, roles, levels, o)),
    }


def check_baseline(sets: dict) -> list[str]:
    """Nothing may go below the baseline, and outside jumps a planted foot
    must be on the ground (the far shoe sits 1 px higher in the still)."""
    bad = []
    for who, anims in sets.items():
        for anim, frames in anims.items():
            for i, f in enumerate(frames):
                a = f.getchannel("A")
                low = a.crop((0, BASELINE + 1, FRAME, FRAME)).getbbox()
                on = a.crop((0, BASELINE - 1, FRAME, BASELINE + 1)).getbbox()
                if low or (anim != "jump" and not on):
                    bad.append(f"{who}/{anim}[{i}]")
    return bad


ANIM_SHEET = SPRITES / "animations-contact-sheet.png"


def write_anim_sheet(sets: dict, scale: int = 3) -> None:
    """Review sheet: one row per animation, frames left to right."""
    cell, pad, label = FRAME * scale, 10, 22
    rows = [(who, anim, frames) for who, anims in sets.items() for anim, frames in anims.items()]
    W = 6 * (cell + pad) + pad + 200
    H = len(rows) * (cell + pad) + pad
    sheet = Image.new("RGBA", (W, H), SHEET_PAGE_BG)
    d = ImageDraw.Draw(sheet)
    try:
        font = ImageFont.load_default(size=18)
    except TypeError:
        font = ImageFont.load_default()
    for r, (who, anim, frames) in enumerate(rows):
        y = pad + r * (cell + pad)
        d.text((pad, y + cell // 2 - 20), who, fill=SHEET_TEXT, font=font)
        d.text((pad, y + cell // 2 + 2), anim, fill=(160, 154, 180, 255), font=font)
        for i, f in enumerate(frames):
            x = 200 + pad + i * (cell + pad)
            d.rectangle([x, y, x + cell - 1, y + cell - 1], fill=SHEET_TILE_BG)
            sheet.alpha_composite(f.resize((cell, cell), Image.NEAREST), (x, y))
    sheet.save(ANIM_SHEET)


def build_all_frames() -> dict[str, dict[str, list[Image.Image]]]:
    base = load_rgba(BASE_RIGHT) if BASE_RIGHT.exists() else make_base_right()
    roles = hoodie_roles(base)
    levels = shade_levels(base, roles)
    sets = {name: mike_frames(name, base, roles, levels) for name in FORMS}
    sets["robotic-companion"] = mirror_bot_frames()
    sets["automation-companion"] = robot_arm_frames()
    return sets


def step3() -> dict:
    sets = build_all_frames()
    bad = check_baseline(sets)
    print("baseline check:", "ok" if not bad else "FAILED " + ", ".join(bad))
    write_anim_sheet(sets)
    print(f"wrote {ANIM_SHEET.relative_to(ROOT).as_posix()}")
    return sets


# --------------------------------------------------------------------------
# Step 4: sheets, manifest, preview page
# --------------------------------------------------------------------------
MANIFEST = SPRITES / "sprites.json"
PREVIEW = SPRITES / "preview.html"


def sheet_path(who: str, anim: str) -> Path:
    if who.endswith("-companion"):
        return SPRITES / who[: -len("-companion")] / "companion" / f"{anim}.png"
    return SPRITES / who / f"{anim}.png"


def step4(sets: dict | None = None) -> None:
    sets = sets or build_all_frames()
    manifest = {}
    for who, anims in sets.items():
        manifest[who] = {}
        for anim, frames in anims.items():
            strip = Image.new("RGBA", (FRAME * len(frames), FRAME), (0, 0, 0, 0))
            for i, f in enumerate(frames):
                strip.alpha_composite(f, (i * FRAME, 0))
            out = sheet_path(who, anim)
            out.parent.mkdir(parents=True, exist_ok=True)
            strip.save(out)
            _, fps, loop = ANIM_INFO[anim]
            manifest[who][anim] = {"file": out.relative_to(SPRITES).as_posix(), "frames": len(frames),
                                   "frameWidth": FRAME, "frameHeight": FRAME, "fps": fps, "loop": loop}
    MANIFEST.write_text(json.dumps(manifest, indent=2) + "\n", encoding="utf-8")
    print(f"wrote {sum(len(a) for a in sets.values())} sheets + {MANIFEST.relative_to(ROOT).as_posix()}")
    meta = {name: {"hoodie": FORMS[name] or "#191a19"} for name in FORMS}
    html = PREVIEW_TEMPLATE.replace("/*MANIFEST*/null", json.dumps(manifest)) \
                           .replace("/*META*/null", json.dumps(meta))
    PREVIEW.write_text(html, encoding="utf-8")
    print(f"wrote {PREVIEW.relative_to(ROOT).as_posix()}")


PREVIEW_TEMPLATE = r"""<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>Mike sprites</title>
<style>
  :root { --bg: #0d0b12; --panel: #17141f; --line: #2a2536; --text: #e6e2ef; --dim: #9a93ad; }
  * { box-sizing: border-box; }
  body { margin: 0; background: var(--bg); color: var(--text);
         font: 14px/1.4 ui-monospace, "Cascadia Mono", Consolas, monospace; }
  header { position: sticky; top: 0; z-index: 1; display: flex; flex-wrap: wrap; gap: 12px;
           align-items: center; padding: 12px 16px; background: rgba(13, 11, 18, .92);
           border-bottom: 1px solid var(--line); backdrop-filter: blur(6px); }
  h1 { font-size: 16px; margin: 0 12px 0 0; }
  button { font: inherit; color: var(--text); background: var(--panel); border: 1px solid var(--line);
           border-radius: 6px; padding: 5px 10px; cursor: pointer; }
  button[aria-pressed="true"] { border-color: #8b5cf6; color: #fff; }
  main { padding: 8px 16px 40px; }
  section { margin-top: 20px; }
  h2 { font-size: 14px; margin: 0 0 10px; display: flex; align-items: center; gap: 8px; }
  .swatch { width: 12px; height: 12px; border-radius: 3px; border: 1px solid #fff3; }
  .row { display: flex; flex-wrap: wrap; gap: 12px; }
  figure { margin: 0; background: var(--panel); border: 1px solid var(--line); border-radius: 8px;
           padding: 8px; }
  canvas { display: block; width: 256px; height: 256px; image-rendering: pixelated;
           background: var(--stage, #0d0b12); border-radius: 4px; }
  figcaption { margin-top: 6px; color: var(--dim); font-size: 12px; }
  figcaption b { color: var(--text); font-weight: 600; }
  @media (max-width: 600px) { canvas { width: 192px; height: 192px; } }
</style>
</head>
<body>
<header>
  <h1>Mike sprites</h1>
  <button id="play" aria-pressed="true">Pause</button>
  <span>speed</span>
  <button data-speed="0.25">¼×</button><button data-speed="0.5">½×</button>
  <button data-speed="1" aria-pressed="true">1×</button><button data-speed="2">2×</button>
  <span>stage</span>
  <button data-stage="#0d0b12" aria-pressed="true">dark</button>
  <button data-stage="#3a3a46">gray</button><button data-stage="#f4f1ea">light</button>
</header>
<main id="main"></main>
<script>
const MANIFEST = /*MANIFEST*/null;
const META = /*META*/null;
const SCALE = 4, HOLD = 600;          // non-looping animations rest on their last frame, then replay
let speed = 1, playing = true;
const players = [];

function player(entry, box) {
  const c = document.createElement("canvas");
  c.width = entry.frameWidth * SCALE; c.height = entry.frameHeight * SCALE;
  const ctx = c.getContext("2d"); ctx.imageSmoothingEnabled = false;
  const img = new Image(); img.src = entry.file;
  const p = { entry, ctx, img, t: 0 };
  p.draw = () => {
    const ms = 1000 / entry.fps, total = entry.frames * ms + (entry.loop ? 0 : HOLD);
    let f = Math.floor((p.t % total) / ms);
    if (f >= entry.frames) f = entry.frames - 1;
    ctx.clearRect(0, 0, c.width, c.height);
    if (img.complete && img.naturalWidth)
      ctx.drawImage(img, f * entry.frameWidth, 0, entry.frameWidth, entry.frameHeight,
                    0, 0, c.width, c.height);
  };
  box.prepend(c); players.push(p); return p;
}

const main = document.getElementById("main");
for (const [who, anims] of Object.entries(MANIFEST)) {
  const sec = document.createElement("section");
  const form = who.replace("-companion", "");
  const sw = META[form] ? `<span class="swatch" style="background:${META[form].hoodie}"></span>` : "";
  sec.innerHTML = `<h2>${sw}${who}</h2><div class="row"></div>`;
  const row = sec.querySelector(".row");
  for (const [anim, e] of Object.entries(anims)) {
    const fig = document.createElement("figure");
    fig.innerHTML = `<figcaption><b>${anim}</b> · ${e.frames}f · ${e.fps}fps · ${e.loop ? "loop" : "once"}</figcaption>`;
    row.append(fig); player(e, fig);
  }
  main.append(sec);
}

let last = performance.now();
function tick(now) {
  const dt = now - last; last = now;
  for (const p of players) { if (playing) p.t += dt * speed; p.draw(); }
  requestAnimationFrame(tick);
}
requestAnimationFrame(tick);

document.getElementById("play").onclick = (e) => {
  playing = !playing; e.target.textContent = playing ? "Pause" : "Play";
  e.target.setAttribute("aria-pressed", playing);
};
function group(attr, fn) {
  const btns = document.querySelectorAll(`[${attr}]`);
  btns.forEach(b => b.onclick = () => {
    btns.forEach(o => o.setAttribute("aria-pressed", o === b)); fn(b.getAttribute(attr));
  });
}
group("data-speed", v => speed = +v);
group("data-stage", v => document.body.style.setProperty("--stage", v));
</script>
</body>
</html>
"""


# --------------------------------------------------------------------------
def main() -> None:
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument("--step", type=int, choices=[1, 2, 3, 4], help="run only this step")
    args = ap.parse_args()
    if args.step in (None, 1):
        step1()
    if args.step in (None, 2):
        step2()
    sets = step3() if args.step in (None, 3) else None
    if args.step in (None, 4):
        step4(sets)


if __name__ == "__main__":
    main()
