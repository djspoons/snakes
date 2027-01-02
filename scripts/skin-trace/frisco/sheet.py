# The comparison sheet for a round: the drawing, the strip, the traced repeat, the game and the head side by side.
# python3 sheet.py <repo root> <screens dir> <out.png>, where the screens dir has playing-frisco--air-landscape.png and
# playing-frisco-eating--air-landscape.png (npm run screens, scale 3).
import sys, numpy as np
import os; here = os.path.dirname(os.path.abspath(__file__))
from PIL import Image, ImageDraw, ImageFont
root, scr, out = sys.argv[1:4]
f = ImageFont.truetype('/usr/share/fonts/truetype/dejavu/DejaVuSans.ttf', 30)
sk = Image.open(f'{here}/drawing.jpg').convert('RGB')
s = 2.04
body = sk.crop((int(380*s), int(60*s), int(880*s), int(1120*s))); body = body.resize((int(body.width * 1000 / body.height), 1000), Image.LANCZOS)
strip = Image.open(f'{here}/strip.png').convert('RGB'); strip = strip.resize((900, int(900 * strip.height / strip.width)), Image.LANCZOS)
b = np.array(Image.open(f'{root}/skins/frisco/body.png').convert('RGB')).astype(float) / 255
H = b.shape[0]; rows = (np.arange(H) + 0.5) / H; belly = (np.abs(rows - 0.5) < 0.28)[:, None, None]
K, BL, R, LB, LR = [np.array(c, float) for c in ([74,69,66],[118,200,230],[224,57,43],[36,102,127],[196,49,42])]
img = np.where(belly, BL, K) * np.ones(b.shape)
for l, c in ((0, BL), (1, R)): img = img * (1 - b[..., l:l+1]) + c * b[..., l:l+1]
img = img * (1 - b[..., 2:3]) + np.where(belly, LB, LR) * b[..., 2:3]
img = np.concatenate([img[H // 2:], img[:H // 2]])[::-1]  # like the strip: spine at top and bottom, belly in the middle
flat = Image.fromarray(img.astype(np.uint8)).resize((900, 450), Image.LANCZOS)
a = Image.open(f'{scr}/playing-frisco--air-landscape.png').convert('RGB'); w, h = a.size
game = a.crop((int(w*.40), int(h*.12), int(w*.70), int(h*.55))); game = game.resize((int(game.width * 1000 / game.height), 1000), Image.LANCZOS)
e = Image.open(f'{scr}/playing-frisco-eating--air-landscape.png').convert('RGB')
head = e.crop((int(w*.47), int(h*.38), int(w*.57), int(h*.50))); head = head.resize((600, int(600 * head.height / head.width)), Image.LANCZOS)
sh = sk.crop((int(380*s), int(780*s), int(580*s), int(1100*s))); sh = sh.resize((int(sh.width * head.height / sh.height), head.height), Image.LANCZOS)
W = 40 + body.width + 40 + game.width + 40 + 900 + 40
S = Image.new('RGB', (W, 2240), (245, 243, 238)); d = ImageDraw.Draw(S)
x2 = 40 + body.width + 40; x3 = x2 + game.width + 40
for im, x, y, t in ((body, 40, 70, 'Your drawing'), (game, x2, 70, 'In the game, iPad Air'), (strip, x3, 70, 'Your strip'),
                    (flat, x3, 160 + strip.height, 'Traced for the game, one repeat'), (sh, 40, 1180, 'Your head'), (head, 80 + sh.width, 1180, 'The head in the game')):
    S.paste(im, (x, y)); d.text((x, y - 44), t, fill=0, font=f)
S = S.crop((0, 0, W, 1180 + head.height + 30))
S.save(out, optimize=True)
