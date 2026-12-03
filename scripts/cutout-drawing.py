# SPDX-FileCopyrightText: 2026 The Snakes contributors
# SPDX-License-Identifier: GPL-3.0-or-later

# Cuts a drawing out of a photo of it on paper, for art in assets/ (needs Python with Pillow, NumPy, SciPy):
#   python3 scripts/cutout-drawing.py <photo> <out.png> <longest side in px> [x0,y0,x1,y1 ...]
# The Power-ups: assets/power-ups/photos/super-speed.webp at 256, and super-magnet.webp at 256 with the boxes
# 1418,70,1731,410 1424,1026,1745,1360 (its silver tips).
import sys
import numpy as np
from PIL import Image, ImageFilter
from scipy import ndimage

src, out, size = sys.argv[1], sys.argv[2], int(sys.argv[3])
# Optional boxes x0,y0,x1,y1 that are always part of the drawing (pale parts too close to the paper's colour).
keep = [tuple(map(int, b.split(','))) for b in sys.argv[4:]]
im = Image.open(src).convert('RGB')
a = np.asarray(im).astype(int)
mx, mn = a.max(2), a.min(2)
paper = ((mx - mn) < 32) & (mx > 95)
paper = ndimage.binary_opening(paper, iterations=2)
# The black outline, thickened, walls off pale parts of a drawing (the magnet's silver tips) from the paper.
line = ndimage.binary_dilation(mx < 110, iterations=12)
paper &= ~line
lab, n = ndimage.label(paper)
edge = set(np.unique(np.concatenate([lab[0], lab[-1], lab[:, 0], lab[:, -1]]))) - {0}
bg = np.isin(lab, list(edge))
fg = ~bg
fg = ndimage.binary_fill_holes(ndimage.binary_opening(fg, iterations=3))
# keep the biggest piece only
lab2, n2 = ndimage.label(fg)
sizes = ndimage.sum(fg, lab2, range(1, n2 + 1))
fg = lab2 == (1 + int(np.argmax(sizes)))
# Thickening the outline kept a rim of paper outside it: give back the paper-coloured pixels near the background.
near = ndimage.binary_dilation(bg & ~line, iterations=14)
fg &= ~(near & ((mx - mn) < 32) & (mx > 95) & (mx < 215))
fg = ndimage.binary_opening(fg, iterations=2)
lab2, n2 = ndimage.label(fg)
sizes = ndimage.sum(fg, lab2, range(1, n2 + 1))
fg = ndimage.binary_fill_holes(lab2 == (1 + int(np.argmax(sizes))))
for x0, y0, x1, y1 in keep:
    fg[y0:y1, x0:x1] = True
ys, xs = np.nonzero(fg)
pad = 6
box = (max(0, xs.min() - pad), max(0, ys.min() - pad), min(im.width, xs.max() + pad + 1), min(im.height, ys.max() + pad + 1))
alpha = Image.fromarray((fg * 255).astype(np.uint8)).filter(ImageFilter.GaussianBlur(1.2))
rgba = im.copy()
rgba.putalpha(alpha)
rgba = rgba.crop(box)
rgba.thumbnail((size, size), Image.LANCZOS)
rgba.save(out, optimize=True)
print(out, rgba.size, 'from', box)
