"""Draws the two icons of the source: VityaRepo (the source) and AppResolution (the tweak).

Both are 1024 square, drawn at 4x and scaled down, so the corners and the thin strokes stay clean at 32 pt in jinsb.
"""
import os
from PIL import Image, ImageDraw

S = 4                     # supersampling
N = 1024 * S
R = 230 * S               # corner radius of the icon
HERE = os.path.dirname(os.path.abspath(__file__))
ROOT = os.path.dirname(HERE)

DEEP, MID = (11, 16, 27), (26, 37, 56)     # the family's background
BLUE, PALE, INK = (61, 148, 255), (240, 245, 253), (10, 15, 25)


def canvas(top=DEEP, bottom=MID):
    """A rounded square with a vertical gradient."""
    img = Image.new("RGBA", (N, N))
    d = ImageDraw.Draw(img)
    for y in range(N):
        t = y / (N - 1)
        d.line([(0, y), (N, y)], fill=tuple(round(top[i] + (bottom[i] - top[i]) * t) for i in range(3)) + (255,))
    mask = Image.new("L", (N, N), 0)
    ImageDraw.Draw(mask).rounded_rectangle([0, 0, N - 1, N - 1], radius=R, fill=255)
    img.putalpha(mask)
    return img


def px(v):
    return int(round(v * S))


def head(d, tip, frm, width, fill):
    """A triangular head at tip, pointing away from frm."""
    dx, dy = tip[0] - frm[0], tip[1] - frm[1]
    length = (dx * dx + dy * dy) ** 0.5
    ux, uy = dx / length, dy / length
    base = (tip[0] - ux * width * 2.2, tip[1] - uy * width * 2.2)
    half = width * 1.2
    left = (base[0] - uy * half, base[1] + ux * half)
    right = (base[0] + uy * half, base[1] - ux * half)
    d.polygon([(px(p[0]), px(p[1])) for p in (tip, left, right)], fill=fill)


def double_arrow(d, a, b, width, fill):
    """A line between two points with a head at each end."""
    d.line([(px(a[0]), px(a[1])), (px(b[0]), px(b[1]))], fill=fill, width=px(width))
    head(d, a, b, width, fill)
    head(d, b, a, width, fill)


def brackets(d, inset, arm, width, fill):
    """Four corner marks of a viewfinder."""
    lo, hi = inset, 1024 - inset
    for x, y, sx, sy in ((lo, lo, 1, 1), (hi, lo, -1, 1), (lo, hi, 1, -1), (hi, hi, -1, -1)):
        d.line([(px(x), px(y)), (px(x + sx * arm), px(y))], fill=fill, width=px(width))
        d.line([(px(x), px(y)), (px(x), px(y + sy * arm))], fill=fill, width=px(width))


def app_resolution():
    img = canvas((12, 26, 48), (26, 66, 120))          # its own blue-leaning background
    d = ImageDraw.Draw(img)
    d.rounded_rectangle([px(200), px(200), px(824), px(824)], radius=px(150),
                        outline=PALE + (235,), width=px(34))
    d.rounded_rectangle([px(372), px(372), px(652), px(652)], radius=px(84), fill=BLUE + (255,))
    double_arrow(d, (200, 136), (824, 136), 38, PALE + (225,))       # its width
    double_arrow(d, (136, 200), (136, 824), 38, PALE + (225,))       # its height
    return img


def vitya_repo():
    img = canvas((9, 13, 24), (30, 43, 66))
    d = ImageDraw.Draw(img)
    for offset, alpha in ((86, 120), (43, 190)):                     # the two cards behind
        d.rounded_rectangle([px(236 + offset), px(300 - offset), px(788 + offset), px(852 - offset)],
                            radius=px(140), fill=BLUE + (alpha,))
    d.rounded_rectangle([px(236), px(300), px(788), px(852)], radius=px(140), fill=PALE + (255,))
    d.line([(px(368), px(468)), (px(512), px(700)), (px(656), px(468))], fill=(21, 104, 227, 255),
           width=px(58), joint="curve")
    return img


def save(img, path):
    out = img.resize((1024, 1024), Image.LANCZOS)
    os.makedirs(os.path.dirname(path), exist_ok=True)
    out.save(path, optimize=True)
    print("icon:", os.path.relpath(path, ROOT))


if __name__ == "__main__":
    import sys
    which = sys.argv[1:] or ["app", "repo"]
    if "app" in which:
        save(app_resolution(), os.path.join(ROOT, "source/tweaks/AppResolution/icon.png"))
    if "repo" in which:
        save(vitya_repo(), os.path.join(ROOT, "source/icon.png"))
