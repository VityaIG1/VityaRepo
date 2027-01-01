"""Draws the two icons of the source: VityaRepo (the source) and AppResolution (the tweak).

Both are 1024 square, drawn at 4x and scaled down, so corners and thin strokes stay clean at 32 pt in jinsb.
The pair is drawn from one background and one silhouette: a rounded card with the same radius and stroke weight.
The emblem of each icon is drawn on its own layer, measured, and moved so that it sits exactly in the middle of the
canvas — a stack or an arrow to one side no longer drags the drawing off centre.
"""
import os
from PIL import Image, ImageChops, ImageDraw

S = 4                     # supersampling
N = 1024 * S
R = 230 * S               # corner radius of the icon
HERE = os.path.dirname(os.path.abspath(__file__))
ROOT = os.path.dirname(HERE)

DEEP, MID = (11, 16, 27), (26, 37, 56)     # one background for the whole family
BLUE, PALE = (61, 148, 255), (240, 245, 253)
CARD = [236, 236, 788, 788]                # the silhouette both icons share
RADIUS, STROKE = 140, 34


def canvas():
    """A rounded square with a vertical gradient."""
    img = Image.new("RGBA", (N, N))
    d = ImageDraw.Draw(img)
    for y in range(N):
        t = y / (N - 1)
        d.line([(0, y), (N, y)], fill=tuple(round(DEEP[i] + (MID[i] - DEEP[i]) * t) for i in range(3)) + (255,))
    mask = Image.new("L", (N, N), 0)
    ImageDraw.Draw(mask).rounded_rectangle([0, 0, N - 1, N - 1], radius=R, fill=255)
    img.putalpha(mask)
    return img


def px(v):
    return int(round(v * S))


def arrow(d, a, b, width, length, half, fill):
    """A line from a to b with one crisp triangle at each end."""
    d.line([(px(a[0]), px(a[1])), (px(b[0]), px(b[1]))], fill=fill, width=px(width))
    for tip, frm in ((a, b), (b, a)):
        dx, dy = tip[0] - frm[0], tip[1] - frm[1]
        norm = (dx * dx + dy * dy) ** 0.5
        ux, uy = dx / norm, dy / norm
        base = (tip[0] - ux * length, tip[1] - uy * length)
        d.polygon([(px(tip[0]), px(tip[1])),
                   (px(base[0] - uy * half), px(base[1] + ux * half)),
                   (px(base[0] + uy * half), px(base[1] - ux * half))], fill=fill)


def centred(draw, background=None):
    """Draws the emblem on its own layer and returns it in the middle of the canvas."""
    layer = Image.new("RGBA", (N, N), (0, 0, 0, 0))
    draw(ImageDraw.Draw(layer))
    box = layer.getbbox()
    if box:
        layer = ImageChops.offset(layer, N // 2 - (box[0] + box[2]) // 2, N // 2 - (box[1] + box[3]) // 2)
    return layer


def app_resolution():
    def draw(d):
        d.rounded_rectangle([px(CARD[0]), px(CARD[1]), px(CARD[2]), px(CARD[3])], radius=px(RADIUS),
                            outline=PALE + (235,), width=px(STROKE))
        d.rounded_rectangle([px(368), px(368), px(656), px(656)], radius=px(84), fill=BLUE + (255,))
        arrow(d, (404, 612), (612, 404), 46, 78, 58, PALE + (255,))    # the size, inside the app's own square
    img = canvas()
    img.alpha_composite(centred(draw, img))
    return img


def vitya_repo():
    def draw(d):
        for offset, alpha in ((70, 120), (35, 190)):                    # the two cards behind, down and to the right
            d.rounded_rectangle([px(CARD[0] + offset), px(CARD[1] + offset), px(CARD[2] + offset), px(CARD[3] + offset)],
                                radius=px(RADIUS), fill=BLUE + (alpha,))
        d.rounded_rectangle([px(CARD[0]), px(CARD[1]), px(CARD[2]), px(CARD[3])], radius=px(RADIUS), fill=PALE + (255,))
        d.line([(px(390), px(430)), (px(512), px(650)), (px(634), px(430))], fill=(21, 104, 227, 255),
               width=px(58), joint="curve")
    img = canvas()
    img.alpha_composite(centred(draw, img))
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
