"""Build Tilcayo art from the user's photos (requires Pillow)."""
import math
from pathlib import Path
from PIL import Image, ImageChops, ImageDraw, ImageFilter
from make_icons import save, N, R

ROOT = Path(__file__).resolve().parents[1]
DIR = ROOT / 'source/tweaks/Tilcayo'
RESAMPLE = Image.Resampling.LANCZOS


def cutout(file, white=False):
    rgb = Image.open(DIR / file).convert('RGB')
    r, g, b = rgb.split()
    light = ImageChops.lighter(ImageChops.lighter(r, g), b)
    if white:
        dark = ImageChops.darker(ImageChops.darker(r, g), b)
        neutral = ImageChops.subtract(light, dark).point(lambda x: 255 if x < 32 else 0)
        exterior = ImageChops.multiply(neutral, dark.point(lambda x: 255 if x >= 217 else 0))
        soft = dark.point(lambda x: max(0, min(255, round((249-x)*255/43))))
    else:
        exterior = light.point(lambda x: 255 if x < 42 else 0)
        soft = light.point(lambda x: max(0, min(255, round((x - 8) * 255 / 31))))
    for seed in ((0, 0), (rgb.width - 1, 0), (0, rgb.height - 1), (rgb.width - 1, rgb.height - 1)):
        if exterior.getpixel(seed) == 255:
            ImageDraw.floodfill(exterior, seed, 128)
    edge = exterior.point(lambda x: 255 if x == 128 else 0)
    expanded = edge.filter(ImageFilter.MaxFilter(3))
    alpha = Image.composite(soft, Image.new('L', rgb.size, 255), expanded)
    if white:
        alpha.paste(0, mask=edge)
    rgba = rgb.convert('RGBA')
    rgba.putalpha(alpha)
    return rgba.crop(alpha.point(lambda x: 255 if x >= 96 else 0).getbbox())


def palette(img):
    return img.quantize(colors=128, method=Image.Quantize.FASTOCTREE, dither=Image.Dither.NONE)


def sprite(photo, phase):
    side, margin = 128, 4
    picture = photo.copy()
    picture.thumbnail((side - margin * 2, side - margin * 2), RESAMPLE)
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
    return palette(out)


def corners():
    side = 64
    img = Image.new('RGBA', (side, side))
    for y in range(side):
        for x in range(side):
            dx, dy = min(x, side - 1 - x), min(y, side - 1 - y)
            falloff = max(0, 1 - math.hypot(dx, dy) / 22)
            img.putpixel((x, y), (0, 0, 0, round(215 * falloff ** 1.25)))
    return img


def sleep_art():
    bed = cutout('tilcayo-sleep.jpg', white=True)
    bed.thumbnail((192, 128), RESAMPLE)
    palette(bed).save(DIR / 'sleep.png', optimize=True)
    z = Image.new('RGBA', (128, 128))
    d = ImageDraw.Draw(z)
    for cx, cy, width in ((26, 99, 21), (57, 69, 28), (96, 31, 37)):
        a = width // 2
        p = [(cx-a, cy-a), (cx+a, cy-a), (cx-a, cy+a), (cx+a, cy+a)]
        d.line(p, fill=(255, 223, 188, 225), width=round(width*.28)+4, joint='curve')
        d.line(p, fill=(111, 58, 33, 255), width=round(width*.28), joint='curve')
    z.save(DIR / 'sleep-z.png', optimize=True)


def icon(photo):
    field = Image.new('RGB', (256, 256))
    px = field.load()
    for y in range(256):
        for x in range(256):
            t = (.24*x+.76*y)/255
            px[x,y] = (round(249-63*t), round(235-81*t), round(215-92*t))
    result = field.resize((N,N), Image.Resampling.BICUBIC).convert('RGBA')
    ratio = N*1.12/photo.width
    picture = photo.resize((round(photo.width*ratio),round(photo.height*ratio)),RESAMPLE).rotate(15, Image.Resampling.BICUBIC, expand=True)
    picture = picture.crop(picture.getbbox())
    offset = (round(N*.82-picture.width), round(N*.16))
    shadow = Image.new('RGBA', (N,N)); a = Image.new('L',(N,N))
    a.paste(picture.getchannel('A'), (offset[0]+round(N*.035),offset[1]+round(N*.045)))
    shadow.putalpha(a.filter(ImageFilter.GaussianBlur(N*.021)).point(lambda v: v*73//100))
    result.alpha_composite(shadow)
    result.alpha_composite(picture, offset)
    mask = Image.new('L',(N,N)); ImageDraw.Draw(mask).rounded_rectangle((0,0,N-1,N-1),radius=R,fill=255)
    result.putalpha(mask)
    save(result, DIR / 'icon.png')


if __name__ == '__main__':
    photo = cutout('tllcayo.jpg')
    icon(photo)
    sleep_art()
    for n, phase in enumerate((0, 1, -1)):
        sprite(photo, phase).save(DIR / f'walk-{n}.png', optimize=True)
    corners().save(DIR / 'corners.png', optimize=True)
