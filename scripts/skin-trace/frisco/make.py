# Makes skins/frisco/body.png and head.png (the Frisco Garter) from the owner's drawing:
#   python3 seg.py strip.png /tmp/seg.png /tmp/seg.npy && python3 make.py <repo root> /tmp/seg.npy
# (needs Pillow, numpy, scipy, opencv-python-headless). strip.png is the flat strip cut from drawing.jpg by hand.
# The red patches are traced from the strip; every scale takes the color most of it shows in the drawing. The numbers
# below are the owner's last round (v5); each can be tried another way from the environment, e.g. B=14 python3 ...
import sys, os
import numpy as np, cv2
from PIL import Image
root, seg_npy = sys.argv[1:3]
env = lambda k, d: float(os.environ.get(k, d))
W, H, S = 512, 256, 4
NC, NR = int(env('NC', 64)), int(env('NR', 39))   # scales along one repeat, and round the body
A, B = env('A', 2.5) * 256 / NR / 2, env('B', 12.5) * 256 / NR / 2               # rows from the spine: the dorsal stripe's edge, the band's far edge
BACK = 56                                          # rows from the spine where the belly region starts (BELLY_HALF)
LINE = env('LINE', 1.4)                            # scale line width, px
lab = np.load(seg_npy)
red = cv2.GaussianBlur((lab == 3).astype(np.float32), (0, 0), 3)
dark = cv2.GaussianBlur(((lab == 2) | (lab == 3)).astype(np.float32), (0, 0), 10)

def edges(y0, y1):
    xs, tops, bots = [], [], []
    for x in range(150, 1560, 10):
        ys = np.where(dark[y0:y1, x] > 0.45)[0]
        if len(ys): xs.append(x); tops.append(y0 + ys[0]); bots.append(y0 + ys[-1])
    def fit(v):
        xs_, v_ = np.array(xs), np.array(v)
        for _ in range(3):
            p = np.polyfit(xs_, v_, 1); r = np.abs(np.polyval(p, xs_) - v_); k = r < max(8, 2.5 * np.median(r)); xs_, v_ = xs_[k], v_[k]
        return p
    return fit(tops), fit(bots)
SIDES = [  # strip window (x0, P), band edges, which way the spine is
    dict(x0=125, P=1315, e=edges(60, 420), spine_up=True),
    dict(x0=160, P=1255, e=edges(760, 1224), spine_up=False),
]

# ---- the scales: flat-topped hexagons, long along the body, a little uneven; they tile
dx, dh = W / NC, H / NR
rng = np.random.default_rng(7)
jit = rng.uniform(-1, 1, (NC, NR, 2)) * [dx * 0.12, dh * env("JY", 0.06)]
cx = (np.arange(NC)[:, None] + 0.5) * dx + jit[..., 0]
cy = (np.arange(NR)[None, :] + 0.5 + 0.5 * (np.arange(NC)[:, None] % 2)) * dh + jit[..., 1]
X, Y = np.meshgrid((np.arange(W * S) + 0.5) / S, (np.arange(H * S) + 0.5) / S)
from scipy.spatial import cKDTree
KX = 0.866 * dh / dx                       # squeezed along the body, the scales are regular hexagons, flat on top
pts = np.stack([cx.reshape(-1) % W, cy.reshape(-1) % H], 1)
_, idx = cKDTree(pts * [KX, 1], boxsize=[W * KX, H]).query(np.stack([X.ravel() * KX, Y.ravel()], 1), k=2)
cell, cell2 = idx[:, 0].reshape(X.shape), idx[:, 1].reshape(X.shape)
def edge_px(P, Q, X, Y, kx, period):
    """Distance, in pixels of the picture, from (X, Y) to the edge between scales P and Q (the bisector, squeezed)."""
    d = Q - P; d -= np.round(d / period) * period          # the nearest copy of Q
    n = np.stack([d[..., 0] * kx * kx, d[..., 1]], -1)       # the edge's normal, back in the picture
    mx, my = P[..., 0] + d[..., 0] / 2, P[..., 1] + d[..., 1] / 2
    ox, oy = X - mx, Y - my; ox -= np.round(ox / period[0]) * period[0]; oy -= np.round(oy / period[1]) * period[1]
    return np.abs(ox * n[..., 0] + oy * n[..., 1]) / np.hypot(n[..., 0], n[..., 1])
edge = edge_px(pts[cell], pts[cell2], X, Y, KX, np.array([W, H]))
n = NC * NR
ccy = cy.reshape(-1) % H
cd = np.where(ccy < H / 2, ccy, H - ccy)        # each scale's rows from the spine
side_of = (ccy >= H / 2).astype(int)

# ---- what the drawing shows under each scale
d = np.where(Y < H / 2, Y, H - Y); sd = (Y >= H / 2).astype(int)
redfrac = np.zeros(n); cnt = np.zeros(n)
for s, sp in enumerate(SIDES):
    m = (sd == s)
    xs = sp['x0'] + X[m] / W * sp['P']
    top, bot = np.polyval(sp['e'][0], xs), np.polyval(sp['e'][1], xs)
    t = (d[m] - A) / (B - A)
    ys = top + t * (bot - top) if sp['spine_up'] else bot - t * (bot - top)
    v = red[np.clip(ys.astype(int), 0, red.shape[0] - 1), np.clip(xs.astype(int), 0, red.shape[1] - 1)]
    np.add.at(redfrac, cell[m], v); np.add.at(cnt, cell[m], 1)
redfrac /= np.maximum(cnt, 1)
band = (cd > A) & (cd < B)
kind = np.where(band, np.where(redfrac > env('RED', 0.3), 2, 1), 0)  # 0 blue, 1 black, 2 red
# a red scale beside a blue one turns black, so the red patches keep clear of the blue stripes, which stay plain (spec 8.2)
pairs = np.stack([cell.ravel(), cell2.ravel()], 1)
nextblue = np.zeros(n, bool); np.logical_or.at(nextblue, pairs[:, 0], kind[pairs[:, 1]] == 0)
kind = np.where((kind == 2) & nextblue, 1, kind)
k1 = kind[cell]
# the second-nearest scale's kind, for the edges
k2 = kind[cell2]
back = d < BACK
blue_l = back & (k1 == 0)
kr = int(round(env('GAPPX', 2.2) * S))   # a black edge keeps red off the blue, so no red touches a stripe
def dilate_wrap(m, k):
    el = cv2.getStructuringElement(cv2.MORPH_ELLIPSE, (2 * k + 1,) * 2); p = 2 * k
    return cv2.dilate(np.pad(m.astype(np.uint8), p, mode='wrap'), el)[p:-p, p:-p] > 0
red_l = (k1 == 2) & ~dilate_wrap(k1 == 0, kr)
lines = np.zeros(X.shape, np.float32)
lines[(k1 == 2) & (k2 == 2) & (env("REDLINES", 1) > 0) & (edge < LINE / 2) & ~dilate_wrap(k1 == 0, kr)] = 1.0          # scale lines inside the red
FADE0, FADE1 = BACK, env('FADE1', 68)
# not on the belly's first rows: the game draws a pixel with the colors of its own region (back or belly) but smooths the
# picture across the edge, so a belly line there would show in the back's line color, a dotted red line down each side
belly_l = (~back) & (d > BACK + env('EDGEGAP', 1.5)) & (edge < LINE / 2)
fade = np.clip((d - FADE0) / (FADE1 - FADE0), 0, 1); fade = env('BFADE0', 0.65) + (1 - env('BFADE0', 0.65)) * fade
lines = np.where(belly_l, fade, lines)
# the belly's scales carry on up the blue side to the band, faint: drawn in the blue itself at part strength, so
# the black shows through a little and the stripe stays one whole stripe (spec 8.2, Pictures)
SIDE0, SIDE1 = env('SIDE0', 0.8), env('SIDE1', 0.5)   # the blue's strength on a line at the band, and at the belly
flank_line = back & (k1 == 0) & (d > B - 1) & (edge < env('SIDELW', 1.0) / 2)
side_v = SIDE0 + (SIDE1 - SIDE0) * np.clip((d - B) / (BACK - B), 0, 1)
blue_f = np.where(flank_line, side_v, blue_l.astype(np.float32))
def down(a): return np.asarray(Image.fromarray(np.uint8(np.round(np.clip(a, 0, 1) * 255))).resize((W, H), Image.BOX))
out = [down(blue_f), down(red_l.astype(np.float32)), down(lines)]
os.makedirs(f'{root}/skins/frisco', exist_ok=True)
# slid along the body so the collar's edge (column 114 of the picture, PR 327) falls in a gap between red patches on both sides
out = [np.roll(o, int(env('ROLL', 10)), axis=1) for o in out]
Image.merge('RGB', [Image.fromarray(o) for o in out]).save(f'{root}/skins/frisco/body.png', optimize=True)
bk = (np.arange(H) + 0.5); bk = np.where(bk < H / 2, bk, H - bk) < BACK
for nm, rows in (('top', bk & (np.arange(H) < H / 2)), ('bottom', bk & (np.arange(H) >= H / 2))):
    o = [x[rows] > 127 for x in out]; black = ~(o[0] | o[1]) & ~o[2]
    print(nm, f'blue {o[0].mean():.1%} red {o[1].mean():.1%} black {black.mean():.1%}')
print('red scales a side', [int(((kind == 2) & (side_of == s)).sum()) for s in (0, 1)])

# ---- the head: u forward and v to its right, in head radii (PATTERN_U, PATTERN_V). Seen from the side in the drawing:
# red over the top from the back of the head to the snout, blue down low along the lips. At the back rim the neck's
# colors go on: the blue dorsal stripe, black, and blue low on the sides (rule 10); the red starts ahead of the rim,
# on whole head scales.
N = 256
U, V = np.meshgrid(-1.3 + 2.8 * (np.arange(N * S) + 0.5) / (N * S), -1.1 + 2.2 * (np.arange(N * S) + 0.5) / (N * S))
RIM = -0.6                                   # the head's back rim reaches to here (seam list, headBackRimTo)
DORSAL, FLANK = env('HDORSAL', 0.16), env('HFLANK', 0.58)
LIP0, LIP1 = env('LIP0', 0.58), env('LIP1', 0.95)   # where the blue lip starts, at the back and at the snout
# head scales, head radii: as wide round the head as the body's are round the body (2π r / NR, the head radius being
# 1.15 × 1.3 r), and as long as the body's at body radius 12 (PERIOD / NC units), so they look the same size
hv = env('HV', 2 * np.pi / NR / (1.15 * 1.3)); hu = env('HU', 136 / NC / (12 * 1.15 * 1.3))
HK = 0.866 * hv / hu                         # squeezed along the head like the body's, so they are flat-topped hexagons too
hcx = np.arange(-1.3, 1.6, hu); hcells = []
for i, u0 in enumerate(hcx):
    for v0 in np.arange(-1.2 + (hv / 2) * (i % 2), 1.25, hv): hcells.append((u0, v0))
hcells = np.array(hcells) + rng.uniform(-1, 1, (len(hcells), 2)) * [hu * 0.1, hv * 0.1]
hd, hi = cKDTree(hcells * [HK, 1]).query(np.stack([U.ravel() * HK, V.ravel()], 1), k=2)
hcell, hcell2 = hi[:, 0].reshape(U.shape), hi[:, 1].reshape(U.shape)
hedge = ((hd[:, 1] - hd[:, 0]) / 2).reshape(U.shape) * N / 2.2   # px to the edge, about
lip = lambda u: LIP0 + (LIP1 - LIP0) * np.clip((u - RIM) / (1.3 - RIM), 0, 1)
umin = np.full(len(hcells), np.inf); np.minimum.at(umin, hcell.ravel(), U.ravel())
hred = (umin > RIM) & (np.abs(hcells[:, 1]) < lip(hcells[:, 0]))
r1 = hred[hcell]
h_red = r1 & ~(~hred[hcell2] & (np.abs(V) < lip(U)) & (U > RIM) & (hedge < 0) )
# ahead of the rim, what isn't red is blue (the lips); behind it, the neck's stripes
h_blue = (~r1) & np.where(umin[hcell] > RIM, True, (np.abs(V) < DORSAL) | (np.abs(V) > FLANK))
h_lines = (r1 & hred[hcell2] & (hedge < env('HLW', 1.8) / 2)) * np.clip((np.abs(V) - 0.1) / 0.4, env('HLINE0', 0.45), 1.0)  # fainter on top of the head
hout = [np.asarray(Image.fromarray(np.uint8(np.round(np.asarray(m, float) * 255))).resize((N, N), Image.BOX)) for m in (h_blue, h_red, h_lines)]
Image.merge('RGB', [Image.fromarray(o) for o in hout]).save(f'{root}/skins/frisco/head.png', optimize=True)
