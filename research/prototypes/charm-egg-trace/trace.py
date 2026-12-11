# SPDX-FileCopyrightText: 2026 The Snakes contributors
# SPDX-License-Identifier: GPL-3.0-or-later

# Traces the kid-drawn snake egg (assets/charm-egg-drawing.jpg) into the egg's two shapes, and writes
# src/app/egg-paths.js: SHAPE, the whole egg (drawn dark), and SPOTS, the yellow patches (drawn in the egg's colour).
#   pip install potracer scipy pillow numpy
#   python3 research/prototypes/charm-egg-trace/trace.py
# The view box is 100x120, the egg centred in it. Re-run it if the drawing changes; nothing else needs to.
import numpy as np, potrace
from PIL import Image
from scipy import ndimage as nd

im = Image.open('assets/charm-egg-drawing.jpg').convert('RGB')
im = im.resize((600, round(im.size[1] * 600 / im.size[0])), Image.LANCZOS)
a = np.asarray(im).astype(int)
r, g, b = a[..., 0], a[..., 1], a[..., 2]
yellow = (r > 150) & (g > 150) & (b < 140)
dark = (r + g + b) / 3 < 110

# The egg: the ink and the yellow, holes filled, the biggest piece only.
egg = nd.binary_fill_holes(nd.binary_closing(dark | yellow, iterations=4))
lab, n = nd.label(egg)
egg = nd.binary_opening(lab == np.argmax(nd.sum(egg, lab, range(1, n + 1))) + 1, iterations=3)
# The spots: yellow inside the egg, crumbs dropped.
yellow = nd.binary_opening(yellow, iterations=2) & egg
lab, n = nd.label(yellow)
sizes = nd.sum(yellow, lab, range(1, n + 1))
yellow = np.isin(lab, [i + 1 for i, s in enumerate(sizes) if s > 150])

ys, xs = np.nonzero(egg)
x0, x1, y0, y1 = xs.min(), xs.max(), ys.min(), ys.max()
s = min(96 / (x1 - x0), 116 / (y1 - y0))
ox, oy = (100 - (x1 - x0) * s) / 2 - x0 * s, (120 - (y1 - y0) * s) / 2 - y0 * s
pt = lambda p: f'{p.x * s + ox:.1f} {p.y * s + oy:.1f}'

def path(mask, sigma):
    smooth = nd.gaussian_filter(mask.astype(float), sigma) > 0.5
    curves = potrace.Bitmap(~smooth).trace(turdsize=20, alphamax=1.0, opticurve=True, opttolerance=0.8)
    out = []
    for c in curves:
        d = 'M' + pt(c.start_point)
        for seg in c.segments:
            d += f' L{pt(seg.c)} L{pt(seg.end_point)}' if seg.is_corner else f' C{pt(seg.c1)} {pt(seg.c2)} {pt(seg.end_point)}'
        out.append(d + 'Z')
    return ''.join(out)

with open('src/app/egg-paths.js', 'w') as f:
    f.write('// SPDX-FileCopyrightText: 2026 The Snakes contributors\n// SPDX-License-Identifier: GPL-3.0-or-later\n\n')
    f.write('// Written by research/prototypes/charm-egg-trace/trace.py from assets/charm-egg-drawing.jpg. Don\'t edit by hand.\n')
    f.write('// In a 100x120 view box: SHAPE is the whole egg, SPOTS the patches that take the egg\'s colour.\n')
    f.write(f"export const SHAPE = '{path(egg, 3.0)}';\n")
    f.write(f"export const SPOTS = '{path(yellow, 3.5)}';\n")
