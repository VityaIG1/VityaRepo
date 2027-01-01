#!/usr/bin/env python3
# draws source/icon.png and the tweak's icon.png: a window inside a window, the tweak's idea in one mark
import os, shutil
from PIL import Image, ImageDraw

S = 1024
img = Image.new('RGBA', (S, S), (0, 0, 0, 0))
d = ImageDraw.Draw(img)
top, bot = (10, 132, 255), (0, 74, 173)
for y in range(S):
    t = y / (S - 1)
    d.line([(0, y), (S, y)], fill=tuple(round(top[i] + (bot[i] - top[i]) * t) for i in range(3)) + (255,))

mask = Image.new('L', (S, S), 0)
ImageDraw.Draw(mask).rounded_rectangle([0, 0, S - 1, S - 1], radius=232, fill=255)
img.putalpha(mask)
d = ImageDraw.Draw(img)

d.rounded_rectangle([150, 268, 874, 676], radius=44, outline=(255, 255, 255, 235), width=30)
d.rounded_rectangle([392, 384, 700, 692], radius=40, fill=(255, 255, 255, 255))

root = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
out = os.path.join(root, 'source', 'icon.png')
img.save(out)
shutil.copyfile(out, os.path.join(root, 'source', 'tweaks', 'AppResolution', 'icon.png'))
print('icon:', out)
