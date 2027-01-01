"""Draw the VityaRepo icon and provide its shared gradient canvas."""
import os
from PIL import Image, ImageChops, ImageDraw

S = 4                     # supersampling
N = 1024 * S
R = 230 * S               # corner radius of the icon
HERE = os.path.dirname(os.path.abspath(__file__))
ROOT = os.path.dirname(HERE)

TOP, BOTTOM = (255, 234, 210), (255, 174, 100)  # pale peach to soft apricot
AMBER, CREAM, TERRACOTTA = (224, 124, 54), (255, 248, 236), (176, 72, 27)
CARD = [236, 236, 788, 788]                # the repository card silhouette
RADIUS, STROKE = 140, 34


def canvas():
    """A rounded square with a vertical gradient."""
    img = Image.new("RGBA", (N, N))
    d = ImageDraw.Draw(img)
    for y in range(N):
        t = y / (N - 1)
        d.line([(0, y), (N, y)], fill=tuple(round(TOP[i] + (BOTTOM[i] - TOP[i]) * t) for i in range(3)) + (255,))
    mask = Image.new("L", (N, N), 0)
    ImageDraw.Draw(mask).rounded_rectangle([0, 0, N - 1, N - 1], radius=R, fill=255)
    img.putalpha(mask)
    return img


def px(v):
    return int(round(v * S))


def centred(draw):
    """Draws the emblem on its own layer and returns it in the middle of the canvas."""
    layer = Image.new("RGBA", (N, N), (0, 0, 0, 0))
    draw(ImageDraw.Draw(layer))
    box = layer.getbbox()
    if box:
        layer = ImageChops.offset(layer, N // 2 - (box[0] + box[2]) // 2, N // 2 - (box[1] + box[3]) // 2)
    return layer


def vitya_repo():
    def draw(d):
        for offset, alpha in ((70, 120), (35, 190)):                    # the two cards behind, down and to the right
            d.rounded_rectangle([px(CARD[0] + offset), px(CARD[1] + offset), px(CARD[2] + offset), px(CARD[3] + offset)],
                                radius=px(RADIUS), fill=AMBER + (alpha,))
        d.rounded_rectangle([px(CARD[0]), px(CARD[1]), px(CARD[2]), px(CARD[3])], radius=px(RADIUS), fill=CREAM + (255,))
        d.line([(px(390), px(430)), (px(512), px(650)), (px(634), px(430))], fill=TERRACOTTA + (255,),
               width=px(58), joint="curve")
    img = canvas()
    emblem = centred(draw)
    emblem = emblem.crop(emblem.getbbox())
    emblem = emblem.resize(tuple(round(d * 1.08) for d in emblem.size), Image.Resampling.LANCZOS)
    img.alpha_composite(emblem, ((N - emblem.width) // 2, (N - emblem.height) // 2))
    return img


def save(img, path):
    out = img.resize((1024, 1024), Image.LANCZOS)
    os.makedirs(os.path.dirname(path), exist_ok=True)
    out.save(path, optimize=True)
    print("icon:", os.path.relpath(path, ROOT))


if __name__ == "__main__":
    save(vitya_repo(), os.path.join(ROOT, "source/icon.png"))
