"""Build the WelcomeLabel icon and default badge with Pillow."""
from pathlib import Path
from PIL import Image, ImageDraw, ImageFilter
from make_tilcayo import cutout, palette

ROOT = Path(__file__).resolve().parents[1]
OUT = ROOT / 'source/tweaks/WelcomeLabel'

def badge():
    img = cutout('tllcayo.jpg')
    img.thumbnail((136,136), Image.Resampling.LANCZOS)
    return palette(img)

def icon():
    n = 2048
    source = Image.new('RGB',(2,256))
    top,bottom = (97,178,160),(13,64,73)
    for y in range(256):
        t=y/255
        color=tuple(round(a+(b-a)*t) for a,b in zip(top,bottom))
        source.putpixel((0,y),color)
        source.putpixel((1,y),color)
    base=source.resize((n,n),Image.Resampling.BICUBIC).convert('RGBA')
    # A large speech bubble, rotated and cropped at the left like the Tilcayo icon.
    motif=Image.new('RGBA',(2300,1560))
    d=ImageDraw.Draw(motif)
    d.polygon([(480,1080),(960,1180),(396,1520)],fill=(245,255,240,255))
    d.rounded_rectangle((10,26,2220,1250),radius=325,fill=(245,255,240,255))
    d.rounded_rectangle((900,365,1885,515),radius=75,fill=(23,99,98,255))
    d.rounded_rectangle((900,639,1665,779),radius=70,fill=(86,154,138,255))
    d.ellipse((467,373,745,651),fill=(211,151,91,255))
    d.ellipse((522,428,690,596),fill=(247,198,130,255))
    motif=motif.rotate(15,Image.Resampling.BICUBIC,expand=True)
    motif=motif.crop(motif.getbbox())
    x,y=round(n*.91-motif.width),round(n*.085)
    shadow=Image.new('L',(n,n))
    shadow.paste(motif.getchannel('A'),(x+32,y+53))
    shade=Image.new('RGBA',(n,n),(8,39,48,0))
    shade.putalpha(shadow.filter(ImageFilter.GaussianBlur(34)).point(lambda v:v//3))
    base.alpha_composite(shade)
    base.alpha_composite(motif,(x,y))
    mask=Image.new('L',(n,n))
    ImageDraw.Draw(mask).rounded_rectangle((0,0,n-1,n-1),radius=460,fill=255)
    base.putalpha(mask)
    return base.resize((1024,1024),Image.Resampling.LANCZOS)

if __name__=='__main__':
    badge().save(OUT/'badge.png',optimize=True)
    icon().save(OUT/'icon.png',optimize=True)
