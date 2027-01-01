"""Draw the Backdrop icon: a tilted nine-sided Material cookie with an arrow, bottom-left, like Tilcayo."""
import math
from pathlib import Path
from PIL import Image, ImageDraw, ImageFilter
from make_icons import save, N, R

ROOT = Path(__file__).resolve().parents[1]
DIR = ROOT / 'source/tweaks/Backdrop'
TOP, BOTTOM = (237, 227, 255), (122, 74, 216)  # lilac to deep violet
DROP, GLASS, ARROW = (255, 255, 255), (226, 214, 255), (82, 44, 164)


def field():
    small = Image.new('RGB', (256, 256))
    px = small.load()
    for y in range(256):
        t = y / 255
        c = tuple(round(TOP[i] + (BOTTOM[i] - TOP[i]) * t) for i in range(3))
        for x in range(256):
            px[x, y] = c
    return small.resize((N, N), Image.Resampling.BICUBIC).convert('RGBA')


def cookie(sides=9, inner=0.80):
    """Material 3 Expressive cookie: a rounded star with the given number of sides."""
    pts = []
    for i in range(sides * 2):
        ang = -math.pi / 2 + i * math.pi / sides
        rad = 1.0 if i % 2 == 0 else inner
        pts.append((rad * math.cos(ang), rad * math.sin(ang)))
    for _ in range(3):  # Chaikin cuts the corners into soft Material curves
        nxt = []
        for i in range(len(pts)):
            p, q = pts[i], pts[(i + 1) % len(pts)]
            nxt.append((0.75 * p[0] + 0.25 * q[0], 0.75 * p[1] + 0.25 * q[1]))
            nxt.append((0.25 * p[0] + 0.75 * q[0], 0.25 * p[1] + 0.75 * q[1]))
        pts = nxt
    return pts


def emblem(unit):
    """The cookie with a back arrow inside, drawn on its own transparent layer."""
    shape = cookie()
    arrow = [[(-0.44, 0.0), (0.30, 0.0)], [(-0.02, -0.38), (0.30, 0.0), (-0.02, 0.38)]]
    pts = shape + [p for line in arrow for p in line]
    left = min(p[0] for p in pts) * unit
    top = min(p[1] for p in pts) * unit
    pad = round(unit * 0.30)
    w = round(max(p[0] for p in pts) * unit - left) + pad * 2
    h = round(max(p[1] for p in pts) * unit - top) + pad * 2
    layer = Image.new('RGBA', (w, h), (0, 0, 0, 0))
    put = lambda p: (p[0] * unit - left + pad, p[1] * unit - top + pad)
    mask = Image.new('L', (w, h), 0)
    ImageDraw.Draw(mask).polygon([put(p) for p in shape], fill=255)
    grad = Image.new('RGB', (w, h))
    gp = grad.load()
    for y in range(h):
        t = y / max(1, h - 1)
        c = tuple(round(DROP[i] + (GLASS[i] - DROP[i]) * t) for i in range(3))
        for x in range(w):
            gp[x, y] = c
    layer.paste(grad, (0, 0), mask)
    dr = ImageDraw.Draw(layer)
    stroke = round(unit * 0.18)
    for path in arrow:
        line = [put(p) for p in path]
        dr.line(line, fill=ARROW + (255,), width=stroke, joint='curve')
        for x, y in (line[0], line[-1]):
            dr.ellipse((x - stroke / 2, y - stroke / 2, x + stroke / 2, y + stroke / 2), fill=ARROW + (255,))
    return layer


def icon():
    result = field()
    layer = emblem(N * 0.58)
    layer = layer.rotate(15, Image.Resampling.BICUBIC, expand=True)
    layer = layer.crop(layer.getbbox())
    ratio = N * 0.86 / layer.height
    picture = layer.resize((round(layer.width * ratio), round(layer.height * ratio)), Image.Resampling.LANCZOS)
    offset = (round(-N * 0.09), round(N * 1.11 - picture.height))
    shadow = Image.new('RGBA', (N, N))
    alpha = Image.new('L', (N, N))
    alpha.paste(picture.getchannel('A'), (offset[0] + round(N * 0.035), offset[1] + round(N * 0.045)))
    shadow.putalpha(alpha.filter(ImageFilter.GaussianBlur(N * 0.021)).point(lambda v: v * 58 // 100))
    result.alpha_composite(shadow)
    result.alpha_composite(picture, offset)
    mask = Image.new('L', (N, N))
    ImageDraw.Draw(mask).rounded_rectangle((0, 0, N - 1, N - 1), radius=R, fill=255)
    result.putalpha(mask)
    save(result, DIR / 'icon.png')


if __name__ == '__main__':
    icon()
