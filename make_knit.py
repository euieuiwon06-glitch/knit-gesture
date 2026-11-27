"""Convert an image into a knitted (stockinette V-stitch) SVG."""
import sys
import numpy as np
from PIL import Image, ImageFilter, ImageEnhance
from sklearn.cluster import KMeans

src, out = sys.argv[1], sys.argv[2]
COLS = int(sys.argv[3]) if len(sys.argv) > 3 else 150
K = int(sys.argv[4]) if len(sys.argv) > 4 else 9
SW, SH = 12, 10          # stitch cell size (knit stitches are wider than tall)

img = Image.open(src).convert("RGB")
MODE = int(sys.argv[5]) if len(sys.argv) > 5 else 0
# optional 6th arg "w:h" -> centre-crop the source to that aspect first (e.g. 4:5)
if len(sys.argv) > 6:
    aw, ah = (float(v) for v in sys.argv[6].split(":"))
    iw, ih = img.size
    if iw / ih > aw / ah:
        nw = round(ih * aw / ah); img = img.crop(((iw - nw) // 2, 0, (iw - nw) // 2 + nw, ih))
    else:
        nh = round(iw * ah / aw); img = img.crop((0, (ih - nh) // 2, iw, (ih - nh) // 2 + nh))
img = ImageEnhance.Color(img).enhance(1.0)
img = ImageEnhance.Contrast(img).enhance(1.1)
img = ImageEnhance.Brightness(img).enhance(1.0)
W, H = img.size
ROWS = round(H / W * COLS * SW / SH)
small = img.resize((COLS, ROWS), Image.LANCZOS)

def to_lab(rgb):
    c = rgb / 255.0
    c = np.where(c > 0.04045, ((c + 0.055) / 1.055) ** 2.4, c / 12.92)
    M = np.array([[0.4124, 0.3576, 0.1805], [0.2126, 0.7152, 0.0722], [0.0193, 0.1192, 0.9505]])
    xyz = c @ M.T / np.array([0.9505, 1.0, 1.089])
    f = np.where(xyz > 0.008856, np.cbrt(xyz), 7.787 * xyz + 16 / 116)
    return np.stack([116 * f[..., 1] - 16, 500 * (f[..., 0] - f[..., 1]), 200 * (f[..., 1] - f[..., 2])], -1)

import colorsys
px = np.asarray(small, dtype=np.float32).reshape(-1, 3)
# adaptive yarn palette taken from the image itself (clustered in Lab)
km = KMeans(n_clusters=K, n_init=6, random_state=3).fit(to_lab(px))
labels = km.labels_
cent = np.array([px[labels == i].mean(0) for i in range(K)])

def vivid(c, sat=1.04, val=1.13):
    h, s, v = colorsys.rgb_to_hsv(*(c / 255.0))
    if s > 0.12:                       # keep whites / greys neutral
        s = min(1.0, s * sat)
    v = min(1.0, v * val)
    return tuple(int(round(x * 255)) for x in colorsys.hsv_to_rgb(h, s, v))

pal = [vivid(c) for c in cent]
lab = labels.reshape(ROWS, COLS)
if MODE:
    lab = np.asarray(Image.fromarray(lab.astype(np.uint8)).filter(ImageFilter.ModeFilter(3)))
order = np.argsort([sum(c) for c in pal])          # darkest first
dark = pal[order[0]]

def hexc(c):
    return "#%02x%02x%02x" % c

def shade(c, f):
    return tuple(int(max(0, min(255, v * f))) for v in c)

def tint(c, f):
    return tuple(int(v + (255 - v) * f) for v in c)

# one stitch = two slanted loops forming a V
# left loop (in a 12x10 cell, drawn slightly overlapping the row below)
L = "M6,11.5 C3.2,10.6 0.6,7.2 0.5,2.6 C0.5,0.6 2.2,-0.2 3.6,0.9 C5.4,2.4 6.2,6.4 6,11.5Z"
R = "M6,11.5 C8.8,10.6 11.4,7.2 11.5,2.6 C11.5,0.6 9.8,-0.2 8.4,0.9 C6.6,2.4 5.8,6.4 6,11.5Z"
HL_L = "M2.0,3.0 C2.4,5.6 3.6,7.6 4.8,8.8"
HL_R = "M10.0,3.0 C9.6,5.6 8.4,7.6 7.2,8.8"

SHARED = (
    # across each loop: dark outer edge -> light ridge -> shaded inner edge (round yarn)
    '<linearGradient id="gL" x1="0" y1="0.62" x2="1" y2="0.38">'
    '<stop offset="0" stop-color="#000" stop-opacity="0.28"/>'
    '<stop offset="0.5" stop-color="#fff" stop-opacity="0.30"/>'
    '<stop offset="0.68" stop-color="#fff" stop-opacity="0.08"/>'
    '<stop offset="1" stop-color="#000" stop-opacity="0.18"/></linearGradient>'
    '<linearGradient id="gR" x1="1" y1="0.62" x2="0" y2="0.38">'
    '<stop offset="0" stop-color="#000" stop-opacity="0.28"/>'
    '<stop offset="0.5" stop-color="#fff" stop-opacity="0.30"/>'
    '<stop offset="0.68" stop-color="#fff" stop-opacity="0.08"/>'
    '<stop offset="1" stop-color="#000" stop-opacity="0.18"/></linearGradient>'
    # along the loop: lit top, bottom tip tucks under the row below
    '<linearGradient id="gV" x1="0" y1="0" x2="0" y2="1">'
    '<stop offset="0" stop-color="#fff" stop-opacity="0.18"/>'
    '<stop offset="0.55" stop-color="#fff" stop-opacity="0"/>'
    '<stop offset="1" stop-color="#000" stop-opacity="0.24"/></linearGradient>'
)
defs = [SHARED]
for i, c in enumerate(pal):
    base, edge, hi = hexc(c), hexc(shade(c, 0.72)), hexc(tint(c, 0.4))
    defs.append(
        f'<symbol id="s{i}" overflow="visible">'
        f'<rect x="-0.3" y="0" width="12.6" height="10" fill="{hexc(shade(c, 0.74))}"/>'
        f'<path d="{L} {R}" transform="translate(0.45 0.9)" fill="#000" opacity="0.22"/>'
        f'<path d="{L}" fill="{base}" stroke="{edge}" stroke-width="0.5"/>'
        f'<path d="{R}" fill="{base}" stroke="{edge}" stroke-width="0.5"/>'
        f'<path d="{L}" fill="url(#gL)"/>'
        f'<path d="{R}" fill="url(#gR)"/>'
        f'<path d="{L} {R}" fill="url(#gV)"/>'
        f'<path d="{HL_L} {HL_R}" fill="none" stroke="{hi}" stroke-width="0.7" '
        f'stroke-linecap="round" stroke-dasharray="1.2 1.1" opacity="0.7"/>'
        f'</symbol>')

PW, PH = COLS * SW, ROWS * SH
parts = [f'<svg xmlns="http://www.w3.org/2000/svg" xmlns:xlink="http://www.w3.org/1999/xlink" '
         f'viewBox="0 0 {PW} {PH + 2}" width="{PW}" height="{PH + 2}">',
         '<defs>', *defs,
         '<clipPath id="clip"><rect width="%d" height="%d" rx="0"/></clipPath>' % (PW, PH + 2),
         '</defs>',
         f'<rect width="{PW}" height="{PH + 2}" fill="{hexc(shade(dark, 0.7))}"/>',
         '<g clip-path="url(#clip)">']
# draw bottom row first so upper rows' loop tips overlap downward naturally
for r in range(ROWS - 1, -1, -1):
    for c in range(COLS):
        parts.append(f'<use href="#s{lab[r, c]}" x="{c * SW}" y="{r * SH}"/>')
parts.append('</g></svg>')

with open(out, "w", encoding="utf-8") as f:
    f.write("\n".join(parts))
print(COLS, "x", ROWS, "stitches,", K, "colours ->", out)
