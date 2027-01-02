# Makes skins/mtn/body.png and head.png (the Mountain Kingsnake) from the owner's sketches, traced:
# python3 scripts/skin-trace/mtn/make.py <repo root> (needs Pillow, numpy, scipy, opencv-python-headless). trace.py has the edges as read off the drawings; the only edits are:
#   1. the strip, which leans in the photo, is straightened between its two drawn sides;
#   2. it covers COVER of the way round, so all of it shows from above, and under the belly, where the sides meet, each
#      edge's two ends are eased to the same height;
#   3. the yellow at the strip's end and the one at its start become one ring, as thick as the others;
#   4. the yellow and red are drawn GROW px fatter, so black stays under half of the back (rule 13);
#   5. on the head, the red starts a little further back than drawn, to go all round the eyes, which are bigger and
#      further back on the model.
# The ground is yellow, so the plain collar is yellow with no change to the model. Both pictures: red layer = black,
# green layer = red, blue layer = scale lines. Back and belly alike.
import sys, os
sys.dont_write_bytecode = True
here = os.path.dirname(os.path.abspath(__file__)); sys.path.insert(0, here)
import numpy as np, cv2
from PIL import Image
from scipy.interpolate import PchipInterpolator
from trace import *
root = sys.argv[1]
env = lambda k, dflt: float(os.environ.get(k, dflt))
W, H, N, S = 512, 256, 256, 4
Y0, P = 72.0, 1465.0      # where the repeat starts in the strip, and how much of it is one repeat (edit 3)
GROW, COVER = env('GROW', 2.4), env('COVER', 0.62)
START = 31.2              # units: the first black after the collar begins here, past the biggest Snake's collar (30.5), so none is hidden
LINE, LINE_PX = 16, env('LINE_PX', 1.3)  # the scale lines: px apart and wide
RED_AHEAD, YELLOW_AHEAD = env('RED', -0.13), env('YEL', 0.0)  # edit 5
GAP = 4                   # px, see `lines`
w, h = W * S, H * S
v = (np.arange(h) + 0.5) / h       # round the body: 0.5 the spine, 0 and 1 the middle of the belly
s = (0.5 + (v - 0.5) / COVER).clip(0, 1)  # across the strip
smooth = lambda t: np.clip(t, 0, 1) ** 2 * (3 - 2 * np.clip(t, 0, 1))
spline = lambda a, b: PchipInterpolator(a, b, extrapolate=True)

# ---- the body's shapes
side = lambda pts: spline([p[1] for p in pts], [p[0] for p in pts])
L, R = side(EDGE_L), side(EDGE_R)
s_of = lambda x, y: (x - L(y)) / (R(y) - L(y))
curve = lambda pts: spline([s_of(x, y) for x, y in pts], [y for _, y in pts])
ease = smooth((np.abs(v - 0.5) - COVER / 2 + 0.03) / (0.53 - COVER / 2))
def across(l, r=None):  # what eases an edge's two ends together (edit 2)
    a, b = float(l(0.0)), float((r or l)(1.0))
    return ease * np.where(s < 0.5, (b - a) / 2, (a - b) / 2)
def shape(top, bot):
    m = np.zeros((h, w), bool)
    for i in range(h):
        if bot[i] > top[i]:
            a, b = [(y - Y0) / P * w for y in (top[i], bot[i])]
            m[i, np.arange(int(round(a)), int(round(b))) % w] = True
    return m
def wrapped(m, f, k): return f(np.pad(m, k, mode='wrap'))[k:-k, k:-k]
def grown(m, px):
    k = int(round(abs(px) * S)); el = cv2.getStructuringElement(cv2.MORPH_ELLIPSE, (2 * k + 1,) * 2)
    return wrapped(m.astype(np.uint8), lambda q: (cv2.dilate if px > 0 else cv2.erode)(q, el), 2 * k + 8) > 0
rounded = lambda m: wrapped(m.astype(np.float32), lambda q: cv2.GaussianBlur(q, (0, 0), 1.2 * S), 40) > 0.5

bands, red = [], np.zeros((h, w), bool)
for b in BANDS:
    t, u = curve(b['top']), curve(b['bot'])
    bands.append(rounded(grown(shape(t(s) + across(t), u(s) + across(u)), -GROW)))
    if 'joined' in b:
        t, u = map(curve, b['joined'])
        red |= shape(t(s) + across(t), u(s) + across(u))
    else:
        (lt, lb), (rt, rb) = [tuple(map(curve, b[k])) for k in ('left', 'right')]
        inside = (s < s_of(*b['left'][0][-1])) | (s > s_of(*b['right'][0][0]))
        top = np.where(s < 0.5, lt(s), rt(s)) + across(lt, rt); bot = np.where(s < 0.5, lb(s), rb(s)) + across(lb, rb)
        red |= shape(np.where(inside, top, 1.0), np.where(inside, bot, 0.0))
red = rounded(grown(red, GROW))
FIRST = 2  # the joined red's band leads: its front is the straightest, so the yellow ends soonest after the collar
move = int(round(START / 136 * w)) - int(np.argmax(bands[FIRST].any(axis=0)))
bands = [np.roll(b, move, axis=1) for b in bands]; red = np.roll(red, move, axis=1)
dark = np.any(bands, axis=0)       # the four black shapes, the red inside them included
red &= dark; black = dark & ~red; yellow = ~dark

# ---- the scale lines: two crossing sets, gently bent and a little uneven, as in v5. They tile.
tau = 2 * np.pi
def grid(w0, h0, every, px):
    X, Y = np.meshgrid((np.arange(w0 * S) + 0.5) / S, (np.arange(h0 * S) + 0.5) / S)
    b1 = 2.2 * np.sin(tau * X / (w0 / 4)) + 1.4 * np.sin(tau * Y / (h0 / 2) + 1.0) + 0.9 * np.sin(tau * (X / (w0 / 8) + Y / (h0 / 4)) + 2.3)
    b2 = 2.0 * np.sin(tau * X / (w0 / 4) + 2.0) - 1.6 * np.sin(tau * Y / (h0 / 2) + 0.4) + 0.8 * np.sin(tau * (X / (w0 / 8) - Y / (h0 / 2)) + 4.1)
    on = lambda a, b: ((((a + b) / every + 0.18 * np.sin(tau * a / (8 * every))) % 1) * every) < px
    return on(X + Y, b1) | on(X - Y, b2)
FADE0, FADE1 = env('FADE0', 0.03), env('FADE1', 0.19)
fade = smooth((np.abs(v - 0.5) - FADE0) / (FADE1 - FADE0))[:, None]  # clear on the spine, full down the sides and under the belly
# They run right to the edges of the yellow and the red. But the lines join what they touch into one piece (rule 15, since retired),
# so on one side of the last black in the repeat, and of the yellow before it, they stop GAP px short: otherwise the
# whole body would be one piece.
short = np.zeros_like(dark)
for k in range(1, GAP * S + 1): short |= np.roll(bands[FIRST], -k, axis=1) | np.roll(bands[FIRST - 2], k, axis=1)
lines = grid(W, H, LINE, LINE_PX) & ~black & ~(short & yellow)

# ---- the head: u forward and v to its right, in head radii. The drawing is from the side, so an edge's top is on the
# middle of the head (v 0) and its chin end under it; the upper head's own side (v 1) is halfway down.
def head():
    U, V = np.meshgrid(-1.3 + 2.8 * (np.arange(N * S) + 0.5) / (N * S), -1.1 + 2.2 * (np.arange(N * S) + 0.5) / (N * S))
    (x0, u0), (x1, u1) = SIDE_BACK, SIDE_TIP
    def u(edge, ahead=0.0):
        top, chin = [u0 + (x - x0) * (u1 - u0) / (x1 - x0) for x in edge]
        return top + ahead + (chin - top) / 2 * np.abs(V) ** 1.5
    on_red = (U > u(SIDE_RED, RED_AHEAD)) & (U < u(SIDE_SNOUT))
    on_dark = U > u(SIDE_YELLOW, YELLOW_AHEAD)  # black, the red over it
    strong = smooth((np.abs(V) - 0.15) / 0.75) * (U > -0.5)  # none on the back rim: the collar is plain
    return on_dark, on_red, (grid(N, N, 16, LINE_PX * 1.3) & (on_red | ~on_dark)) * strong

def whole(layers):
    """Drops the loose bits of line between the collar and the first black, which it could cut (rule 15, since retired)."""
    out = [np.asarray(Image.fromarray(np.uint8(np.round(l * 255.0))).resize((W, H), Image.BOX)).copy() for l in layers]
    out[2][out[2] < 6] = 0
    on = np.any([o > 0 for o in out], axis=0)
    y = np.arange(H); belly = np.abs((y + 0.5) / H - 0.5) < 0.28
    upto = int(START / 136 * W) - 1
    for rows in (np.where(belly)[0], np.roll(np.where(~belly)[0], np.sum(y[~belly] >= H / 2))):  # the back's rows, joined over the spine
        m = np.hstack([on[rows]] * 2).astype(np.uint8)
        n, lab, st, _ = cv2.connectedComponentsWithStats(m, connectivity=4)
        dark_in = np.unique(lab[np.hstack([(out[0] > 0)[rows]] * 2)])
        for x in range(upto):
            for i, r in enumerate(rows):
                if m[i, x + W] and lab[i, x + W] not in dark_in: out[2][r, x] = 0
    return out

def save(layers, size, path):
    os.makedirs(os.path.dirname(path), exist_ok=True)
    made = whole(layers) if size == (W, H) else [Image.fromarray(np.uint8(np.round(l * 255.0))).resize(size, Image.BOX) for l in layers]
    Image.merge('RGB', [Image.fromarray(np.asarray(m)) for m in made]).save(path, optimize=True)
if __name__ == '__main__':
    for nme, r in (('left', (v > .22) & (v < .5)), ('right', (v > .5) & (v < .78))):
        print(nme, f'black {black[r].mean():.1%} red {red[r].mean():.1%}')
    print('sides', [f'{1 - black[r * S + 2].mean():.1%}' for r in (64, 192)], 'first black at', round(np.argmax(dark.any(axis=0) & (np.arange(w) > START / 136 * w - 9)) / w * 136, 1))
    save([np.roll(m, -h // 2, axis=0) for m in (dark, red, lines * fade)], (W, H), f'{root}/skins/mtn/body.png')  # the spine on the first and last rows
    save(head(), (N, N), f'{root}/skins/mtn/head.png')
