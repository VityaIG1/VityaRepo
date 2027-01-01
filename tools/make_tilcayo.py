"""Build Tilcayo art from the supplied tllcayo.jpg (requires Pillow)."""
import math
from pathlib import Path
from PIL import Image, ImageChops, ImageFilter
from make_icons import canvas, save, N

ROOT = Path(__file__).resolve().parents[1]
DIR = ROOT / 'source/tweaks/Tilcayo'

def cutout():
    rgb = Image.open(DIR / 'tllcayo.jpg').convert('RGB')
    r, g, b = rgb.split()
    light = ImageChops.lighter(ImageChops.lighter(r, g), b)
    # The photo has a near-black matte. Fill only from the connected exterior;
    # dark ears, pupils and fur inside the silhouette remain opaque.
    exterior = light.point(lambda x: 255 if x < 42 else 0)
    from PIL import ImageDraw
    for seed in ((0, 0), (rgb.width - 1, 0), (0, rgb.height - 1), (rgb.width - 1, rgb.height - 1)):
        if exterior.getpixel(seed) == 255:
            ImageDraw.floodfill(exterior, seed, 128)
    edge = exterior.point(lambda x: 255 if x == 128 else 0)
    expanded = edge.filter(ImageFilter.MaxFilter(3))
    bright = light.point(lambda x: max(0, min(255, round((x - 8) * 255 / 31))))
    alpha = Image.composite(bright, Image.new('L', rgb.size, 255), expanded)
    rgba = rgb.convert('RGBA')
    rgba.putalpha(alpha)
    area = alpha.point(lambda x: 255 if x >= 96 else 0).getbbox()
    return rgba.crop(area)

def sprite(photo, phase):
    side, margin = 128, 4
    picture = photo.copy()
    picture.thumbnail((side - margin * 2, side - margin * 2), Image.Resampling.LANCZOS)
    frame = Image.new('RGBA', (side, side))
    frame.alpha_composite(picture, ((side - picture.width) // 2, side - margin - picture.height))
    source, out = frame.load(), Image.new('RGBA', frame.size)
    dest = out.load()
    for y in range(side):
        for x in range(side):
            left = math.exp(-((x - 36) / 18) ** 2 - ((y - 108) / 14) ** 2)
            right = math.exp(-((x - 79) / 21) ** 2 - ((y - 117) / 15) ** 2)
            sx = round(x - 5 * phase * (right - left))
            sy = round(y + 3 * (max(0, phase) * right + max(0, -phase) * left))
            if 0 <= sx < side and 0 <= sy < side:
                dest[x, y] = source[sx, sy]
    return out.quantize(colors=128, method=Image.Quantize.FASTOCTREE, dither=Image.Dither.NONE)

def corners():
    side = 64
    img = Image.new('RGBA', (side, side))
    for y in range(side):
        for x in range(side):
            dx, dy = min(x, side - 1 - x), min(y, side - 1 - y)
            falloff = max(0, 1 - math.hypot(dx, dy) / 22)
            img.putpixel((x, y), (0, 0, 0, round(215 * falloff ** 1.25)))
    return img

photo = cutout()
icon = canvas()
picture = photo.copy()
picture.thumbnail((round(N * .71), round(N * .71)), Image.Resampling.LANCZOS)
# Resize from photo resolution for clean placement on the supersampled canvas.
ratio = min(N * .71 / picture.width, N * .71 / picture.height)
picture = picture.resize((round(picture.width * ratio), round(picture.height * ratio)), Image.Resampling.LANCZOS)
icon.alpha_composite(picture, ((N - picture.width) // 2, (N - picture.height) // 2))
save(icon, DIR / 'icon.png')
for n, phase in enumerate((0, 1, -1)):
    sprite(photo, phase).save(DIR / f'walk-{n}.png', optimize=True)
corners().save(DIR / 'corners.png', optimize=True)
