# The comparison sheet for a round: the strip, the traced repeat, the game and the head side by side.
# python3 sheet.py <repo root> <screens dir> <out.png>, where the screens dir has playing-mtn--air-landscape.png and
# playing-mtn-eating--air-landscape.png (npm run screens).
import sys; sys.dont_write_bytecode = True
import os; here = os.path.dirname(os.path.abspath(__file__))
import numpy as np
from PIL import Image, ImageDraw, ImageFont
root, scr, out = sys.argv[1:4]
def paint(p):
    b = np.array(Image.open(p).convert('RGB')).astype(float) / 255; i = np.ones(b.shape) * [245,226,124]
    for l, c in enumerate(([74,69,66],[224,57,43],[122,50,18])): i = i * (1 - b[..., l:l+1]) + np.array(c) * b[..., l:l+1]
    return i.astype(np.uint8)
b = np.roll(paint(f'{root}/skins/mtn/body.png'), 128, 0)[45:211]  # the part the sketch covers
flat = Image.fromarray(b.transpose(1, 0, 2)).resize((560, 1000), Image.LANCZOS)
sk = Image.open(f'{here}/strip.png').convert('RGB').crop((20, 40, 1065, 1575)).resize((680, 1000), Image.LANCZOS)
a = Image.open(f'{scr}/playing-mtn--air-landscape.png').convert('RGB'); w, h = a.size
g = a.crop((int(w*.42), int(h*.09), int(w*.68), int(h*.55))).resize((820, 1008), Image.LANCZOS)
hd = a.crop((int(w*.46), int(h*.36), int(w*.58), int(h*.54))).resize((820, 854), Image.LANCZOS)
co = Image.open(f'{here}/head-drawing.jpg').convert('RGB').crop((140, 150, 1160, 640)); co = co.resize((640, 307), Image.LANCZOS)
e = Image.open(f'{scr}/playing-mtn-eating--air-landscape.png').convert('RGB').crop((int(w*.47), int(h*.27), int(w*.66), int(h*.53))); e = e.resize((600, int(600*e.height/e.width)), Image.LANCZOS)
S = Image.new('RGB', (2180, 1980), (245, 243, 238)); d = ImageDraw.Draw(S); f = ImageFont.truetype('/usr/share/fonts/truetype/dejavu/DejaVuSans.ttf', 28)
for im, x, y, t in ((sk, 20, 60, 'Your strip'), (flat, 720, 60, 'Traced for the game'), (g, 1320, 60, 'In the game, iPad Air'), (co, 20, 1120, 'Your new head'), (e, 690, 1120, 'A short Snake, with the magnet'), (hd, 1320, 1120, 'Close up')):
    S.paste(im, (x, y)); d.text((x, y - 40), t, fill=0, font=f)
S.save(out, optimize=True)
