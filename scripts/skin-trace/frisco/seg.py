# Sorts every pixel of the strip into one color: python3 seg.py strip.png seg.png seg.npy. seg.npy is what make.py
# reads (0 paper, 1 blue, 2 black, 3 red); seg.png shows it, to check by eye. Smoothed, since colored pencil is grainy.
import sys, numpy as np, cv2
from PIL import Image
im = np.array(Image.open(sys.argv[1]).convert('RGB')).astype(np.float32)
hsv = cv2.cvtColor(im.astype(np.uint8), cv2.COLOR_RGB2HSV).astype(float)
H, S, V = hsv[...,0]*2, hsv[...,1]/255, hsv[...,2]/255
r,g,b = im[...,0],im[...,1],im[...,2]
red = (r > g + 50) & (r > b + 40)
blue = (b > r + 40) & (b > g + 5)
black = (V < 0.42) & ~red & ~blue
lab = np.zeros(im.shape[:2], np.uint8); lab[blue]=1; lab[black]=2; lab[red]=3
k = cv2.getStructuringElement(cv2.MORPH_ELLIPSE,(9,9))
out = np.zeros(im.shape, np.uint8)+235
cols = [(235,235,235),(80,160,225),(50,48,46),(225,55,45)]
# smoothed: each pixel takes the color most of its neighborhood has
oh = np.stack([cv2.GaussianBlur((lab==i).astype(np.float32),(0,0),5) for i in range(4)])
lab2 = oh.argmax(0)
for i,c in enumerate(cols): out[lab2==i]=c
Image.fromarray(out).save(sys.argv[2]); np.save(sys.argv[3], lab2.astype(np.uint8))
