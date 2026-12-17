"""Genera le skin a tema di Nastro in examples/skins/<id>/ (skin.json + texture PNG).
Uso: python3 scripts/make-skins.py   (richiede Pillow)"""
import json, math, os, random
from PIL import Image, ImageDraw, ImageFilter, ImageFont

OUT = os.path.join(os.path.dirname(__file__), '..', 'examples', 'skins')
W, H = 440, 760          # finestra
LW, LH = 420, 100        # display LCD
GW, GH = 240, 36         # logo (mostrato a metà dimensione)

def rgb(h, a=255):
    h = h.lstrip('#'); return (int(h[0:2], 16), int(h[2:4], 16), int(h[4:6], 16), a)

def gradient(w, h, top, bottom):
    im = Image.new('RGBA', (w, h)); d = ImageDraw.Draw(im)
    t, b = rgb(top), rgb(bottom)
    for y in range(h):
        k = y / max(1, h - 1)
        d.line([(0, y), (w, y)], fill=tuple(int(t[i] + (b[i] - t[i]) * k) for i in range(3)) + (255,))
    return im

def layer(w, h): return Image.new('RGBA', (w, h), (0, 0, 0, 0))

# ------------------------------------------------------------------ motivi
def snowflake(d, x, y, r, col, width=1):
    for k in range(6):
        a = k * math.pi / 3
        x2, y2 = x + math.cos(a) * r, y + math.sin(a) * r
        d.line([(x, y), (x2, y2)], fill=col, width=width)
        for s in (0.55,):
            bx, by = x + math.cos(a) * r * s, y + math.sin(a) * r * s
            for da in (-0.6, 0.6):
                d.line([(bx, by), (bx + math.cos(a + da) * r * .35, by + math.sin(a + da) * r * .35)], fill=col, width=width)

def p_snow(im, rnd, col, n=70, big=True):
    d = ImageDraw.Draw(im)
    for _ in range(n):
        x, y = rnd.uniform(0, im.width), rnd.uniform(0, im.height); r = rnd.uniform(1, 2.5)
        d.ellipse((x - r, y - r, x + r, y + r), fill=col)
    if big:
        for _ in range(n // 6):
            snowflake(d, rnd.uniform(0, im.width), rnd.uniform(0, im.height), rnd.uniform(6, 16), col, 2)

def p_stars(im, rnd, col, n=120):
    d = ImageDraw.Draw(im)
    for _ in range(n):
        x, y = rnd.uniform(0, im.width), rnd.uniform(0, im.height); r = rnd.choice([0.6, 0.8, 1, 1.4])
        d.ellipse((x - r, y - r, x + r, y + r), fill=col)
    for _ in range(n // 20):
        x, y, r = rnd.uniform(0, im.width), rnd.uniform(0, im.height), rnd.uniform(4, 8)
        d.line([(x - r, y), (x + r, y)], fill=col); d.line([(x, y - r), (x, y + r)], fill=col)

def star5(d, x, y, r, col):
    pts = []
    for k in range(10):
        a = -math.pi / 2 + k * math.pi / 5; rr = r if k % 2 == 0 else r * .45
        pts.append((x + math.cos(a) * rr, y + math.sin(a) * rr))
    d.polygon(pts, fill=col)

def tree(d, x, y, s, col, star=None, balls=None, rnd=None):
    for i in range(3):
        top = y - s * (1.0 - i * .28); w = s * (.35 + i * .18)
        d.polygon([(x, top), (x - w, top + s * .5), (x + w, top + s * .5)], fill=col)
    d.rectangle((x - s * .07, y + s * .5, x + s * .07, y + s * .65), fill=(90, 55, 30, col[3]))
    if star: star5(d, x, y - s, s * .14, star)
    if balls and rnd:
        for _ in range(5):
            bx = x + rnd.uniform(-s * .35, s * .35); by = y + rnd.uniform(-s * .4, s * .45)
            d.ellipse((bx - 2.5, by - 2.5, bx + 2.5, by + 2.5), fill=rnd.choice(balls))

def p_trees(im, rnd, col, star, balls):
    d = ImageDraw.Draw(im)
    for _ in range(9):
        tree(d, rnd.uniform(20, im.width - 20), rnd.uniform(60, im.height - 30), rnd.uniform(30, 60), col, star, balls, rnd)

def p_candy(im, col, step=26):
    d = ImageDraw.Draw(im)
    for x in range(-im.height, im.width, step):
        d.line([(x, im.height), (x + im.height, 0)], fill=col, width=step // 3)

def pumpkin(d, x, y, r, col, face):
    for dx in (-r * .45, r * .45, 0):
        d.ellipse((x + dx - r * .6, y - r * .8, x + dx + r * .6, y + r * .8), fill=col)
    d.rectangle((x - r * .1, y - r * 1.05, x + r * .1, y - r * .75), fill=(60, 110, 40, col[3]))
    d.polygon([(x - r * .45, y - r * .2), (x - r * .2, y - r * .45), (x - r * .1, y - r * .1)], fill=face)
    d.polygon([(x + r * .45, y - r * .2), (x + r * .2, y - r * .45), (x + r * .1, y - r * .1)], fill=face)
    d.chord((x - r * .5, y - r * .2, x + r * .5, y + r * .55), 0, 180, fill=face)

def bat(d, x, y, s, col):
    pts = [(0, 0), (.25, -.2), (.35, .05), (.55, -.05), (.75, -.3), (1, -.1), (.85, .1), (.7, .05), (.55, .2), (.5, .1),
           (.45, .2), (.3, .05), (.15, .1), (0, .1)]
    pts = pts + [(-px, py) for px, py in reversed(pts)]
    d.polygon([(x + px * s, y + py * s) for px, py in pts], fill=col)
    d.ellipse((x - s * .08, y - s * .1, x + s * .08, y + s * .12), fill=col)

def web(d, cx, cy, r, col):
    for k in range(7):
        a = math.pi / 2 * k / 6
        d.line([(cx, cy), (cx + math.cos(a) * r, cy + math.sin(a) * r)], fill=col)
    for ring in range(1, 6):
        rr = r * ring / 5
        pts = [(cx + math.cos(math.pi / 2 * k / 6) * rr, cy + math.sin(math.pi / 2 * k / 6) * rr) for k in range(7)]
        d.line(pts, fill=col)

def heart(d, x, y, s, col):
    d.ellipse((x - s, y - s * .6, x, y + s * .4), fill=col)
    d.ellipse((x, y - s * .6, x + s, y + s * .4), fill=col)
    d.polygon([(x - s * .97, y), (x + s * .97, y), (x, y + s * 1.2)], fill=col)

def p_hearts(im, rnd, cols, n=26):
    d = ImageDraw.Draw(im)
    for _ in range(n): heart(d, rnd.uniform(0, im.width), rnd.uniform(0, im.height), rnd.uniform(5, 14), rnd.choice(cols))

def p_eggs(im, rnd, cols, n=18):
    d = ImageDraw.Draw(im)
    for _ in range(n):
        x, y, s = rnd.uniform(0, im.width), rnd.uniform(0, im.height), rnd.uniform(9, 18)
        c = rnd.choice(cols); d.ellipse((x - s * .75, y - s, x + s * .75, y + s), fill=c)
        d.line([(x - s * .7, y), (x + s * .7, y)], fill=(255, 255, 255, 120), width=2)

def p_flowers(im, rnd, cols, n=22):
    d = ImageDraw.Draw(im)
    for _ in range(n):
        x, y, s = rnd.uniform(0, im.width), rnd.uniform(0, im.height), rnd.uniform(5, 10); c = rnd.choice(cols)
        for k in range(5):
            a = k * 2 * math.pi / 5
            d.ellipse((x + math.cos(a) * s - s * .6, y + math.sin(a) * s - s * .6, x + math.cos(a) * s + s * .6, y + math.sin(a) * s + s * .6), fill=c)
        d.ellipse((x - s * .4, y - s * .4, x + s * .4, y + s * .4), fill=(255, 220, 90, c[3]))

def p_waves(im, col, step=22, amp=6, width=2):
    d = ImageDraw.Draw(im)
    for y0 in range(0, im.height + step, step):
        d.line([(x, y0 + math.sin(x / 28 + y0) * amp) for x in range(0, im.width + 4, 4)], fill=col, width=width)

def p_bubbles(im, rnd, col, n=40):
    d = ImageDraw.Draw(im)
    for _ in range(n):
        x, y, r = rnd.uniform(0, im.width), rnd.uniform(0, im.height), rnd.uniform(2, 10)
        d.ellipse((x - r, y - r, x + r, y + r), outline=col, width=1)

def p_leaves(im, rnd, cols, n=30):
    for _ in range(n):
        lw, lh = int(rnd.uniform(10, 18)), int(rnd.uniform(18, 30))
        leaf = layer(lw * 2, lh * 2); d = ImageDraw.Draw(leaf); c = rnd.choice(cols)
        d.ellipse((lw * .5, lh * .5, lw * 1.5, lh * 1.5), fill=c)
        d.line([(lw, lh * .5), (lw, lh * 1.6)], fill=(70, 40, 20, c[3]), width=1)
        leaf = leaf.rotate(rnd.uniform(0, 360), expand=True)
        im.alpha_composite(leaf, (int(rnd.uniform(0, im.width - leaf.width)), int(rnd.uniform(0, im.height - leaf.height))))

def p_grid(im, col, horizon, sun=None):
    d = ImageDraw.Draw(im); w, h = im.size
    if sun:
        cx, r = w / 2, w * .28
        for i in range(int(r)):
            y = horizon - r + i * 1.0
            if (i // 6) % 3 == 2 and i > r * .45: continue
            half = math.sqrt(max(0, r * r - (y - (horizon)) ** 2))
            d.line([(cx - half, y), (cx + half, y)], fill=sun)
    for k in range(-14, 15):
        d.line([(w / 2 + k * 8, horizon), (w / 2 + k * 70, h)], fill=col, width=1)
    y, step = horizon, 4
    while y < h:
        d.line([(0, y), (w, y)], fill=col); y += step; step *= 1.22

def p_matrix(im, rnd, col, bright):
    d = ImageDraw.Draw(im); f = ImageFont.load_default()
    for x in range(4, im.width, 12):
        top = rnd.uniform(-200, im.height); length = rnd.randint(6, 30)
        for i in range(length):
            y = top + i * 12
            if 0 <= y < im.height:
                d.text((x, y), rnd.choice('01アカサタナハマヤラワ<>/*'), fill=bright if i == length - 1 else col, font=f)

def p_scanlines(im, col, step=3):
    d = ImageDraw.Draw(im)
    for y in range(0, im.height, step): d.line([(0, y), (im.width, y)], fill=col)

def p_dots(im, col, step=8, r=1.2):
    d = ImageDraw.Draw(im)
    for y in range(0, im.height, step):
        for x in range(0 if (y // step) % 2 else step // 2, im.width, step): d.ellipse((x - r, y - r, x + r, y + r), fill=col)

def p_blobs(im, rnd, cols, n=14):
    for _ in range(n):
        b = layer(*im.size); d = ImageDraw.Draw(b)
        x, y, r = rnd.uniform(0, im.width), rnd.uniform(0, im.height), rnd.uniform(20, 70)
        d.ellipse((x - r, y - r * .8, x + r, y + r * .8), fill=rnd.choice(cols))
        im.alpha_composite(b.filter(ImageFilter.GaussianBlur(14)))

def p_cracks(im, rnd, col, n=10):
    d = ImageDraw.Draw(im)
    for _ in range(n):
        x, y = rnd.uniform(0, im.width), rnd.uniform(0, im.height); a = rnd.uniform(0, 6.28)
        for _ in range(rnd.randint(8, 18)):
            a += rnd.uniform(-.7, .7); nx, ny = x + math.cos(a) * 12, y + math.sin(a) * 12
            d.line([(x, y), (nx, ny)], fill=col, width=2); x, y = nx, ny

def p_diag(im, col, step=10):
    d = ImageDraw.Draw(im)
    for x in range(-im.height, im.width, step): d.line([(x, 0), (x + im.height, im.height)], fill=col)

def p_stripes_v(im, cols):
    d = ImageDraw.Draw(im); n = len(cols); w = im.width / n
    for i, c in enumerate(cols): d.rectangle((i * w, 0, (i + 1) * w, im.height), fill=c)

def p_palms(im, rnd, col):
    d = ImageDraw.Draw(im)
    for x0 in (40, 400, 330):
        base_y = im.height; top = (x0 + rnd.uniform(-20, 20), im.height * rnd.uniform(.55, .7))
        d.line([(x0, base_y), top], fill=col, width=7)
        for k in range(7):
            a = math.pi + k * math.pi / 6
            d.line([top, (top[0] + math.cos(a) * 60, top[1] + math.sin(a) * 25 + 22)], fill=col, width=5)

def p_ghosts(im, rnd, col, n=6):
    d = ImageDraw.Draw(im)
    for _ in range(n):
        x, y, s = rnd.uniform(20, im.width - 20), rnd.uniform(20, im.height - 20), rnd.uniform(12, 22)
        d.pieslice((x - s, y - s, x + s, y + s), 180, 360, fill=col)
        d.rectangle((x - s, y, x + s, y + s), fill=col)
        for k in range(4):
            d.ellipse((x - s + k * s / 2, y + s - s / 4, x - s + (k + 1) * s / 2, y + s + s / 4), fill=col)
        d.ellipse((x - s * .45, y - s * .3, x - s * .15, y + s * .05), fill=(0, 0, 0, 200))
        d.ellipse((x + s * .15, y - s * .3, x + s * .45, y + s * .05), fill=(0, 0, 0, 200))

def p_pixels(im, rnd, cols, size=8, density=.12):
    d = ImageDraw.Draw(im)
    for y in range(0, im.height, size):
        for x in range(0, im.width, size):
            if rnd.random() < density: d.rectangle((x, y, x + size - 2, y + size - 2), fill=rnd.choice(cols))

def p_aurora(im, rnd, cols):
    for c in cols:
        b = layer(*im.size); d = ImageDraw.Draw(b); y0 = rnd.uniform(40, 220)
        pts = [(x, y0 + math.sin(x / 50 + rnd.random()) * 30) for x in range(-20, im.width + 40, 20)]
        for i in range(len(pts) - 1): d.line([pts[i], pts[i + 1]], fill=c, width=26)
        im.alpha_composite(b.filter(ImageFilter.GaussianBlur(16)))

def p_coins(im, rnd, col, n=24):
    d = ImageDraw.Draw(im)
    for _ in range(n):
        x, y, r = rnd.uniform(0, im.width), rnd.uniform(0, im.height), rnd.uniform(4, 9)
        d.ellipse((x - r, y - r, x + r, y + r), outline=col, width=2)

def p_notes(im, rnd, col, n=22):
    d = ImageDraw.Draw(im)
    for _ in range(n):
        x, y, s = rnd.uniform(0, im.width), rnd.uniform(0, im.height), rnd.uniform(5, 9)
        d.ellipse((x - s, y - s * .7, x + s, y + s * .7), fill=col)
        d.line([(x + s * .9, y), (x + s * .9, y - s * 3.5)], fill=col, width=2)
        if rnd.random() < .5: d.line([(x + s * .9, y - s * 3.5), (x + s * 2.4, y - s * 2.6)], fill=col, width=3)

# ------------------------------------------------------------------ logo
def logo(draw_fn):
    im = layer(GW, GH); draw_fn(ImageDraw.Draw(im), im); return im

# ------------------------------------------------------------------ skin
SKINS = []
def skin(id, name, font, colors, panel, lcd, logo_fn=None):
    SKINS.append((id, name, font, colors, panel, lcd, logo_fn))

def C(panel, edge, text, dim, lcdbg, lcdtext, acc, acc2, btn, btntext, plbg, pltext, plsel, bar, peak, vbg):
    return dict(panel=panel, panelEdge=edge, text=text, textDim=dim, lcdBg=lcdbg, lcdText=lcdtext, accent=acc, accent2=acc2,
                button=btn, buttonText=btntext, playlistBg=plbg, playlistText=pltext, playlistSelected=plsel, vizBar=bar, vizPeak=peak, vizBg=vbg)

def base(top, bottom, w=W, h=H): return gradient(w, h, top, bottom)

def with_pattern(top, bottom, fn, w=W, h=H, seed=1, blur=0):
    im = base(top, bottom, w, h); l = layer(w, h); fn(l, random.Random(seed))
    if blur: l = l.filter(ImageFilter.GaussianBlur(blur))
    im.alpha_composite(l); return im

# 1. Natale
skin('natale', 'Natale', 'serif',
     C('#7a1220', '#3a060d', '#fff4e6', '#e7b9a8', '#0d2a17', '#ffd86b', '#ffd86b', '#7ee08a', '#2b6b3a', '#fff4e6', '#13301c', '#fbe7c6', '#8a1a28', '#7ee08a', '#ffd86b', '#0a1f11'),
     lambda: with_pattern('#9b1b2c', '#4a0a14', lambda l, r: (p_trees(l, r, (30, 110, 55, 150), (255, 216, 107, 220), [(255, 216, 107, 230), (255, 255, 255, 220), (120, 200, 255, 220)]), p_snow(l, r, (255, 255, 255, 150), 60))),
     lambda: with_pattern('#14361f', '#0a1f11', lambda l, r: p_snow(l, r, (255, 255, 255, 70), 40), LW, LH),
     lambda d, im: ([tree(d, 14 + i * 30, 22, 16, (40, 150, 70, 255), (255, 216, 107, 255), [(255, 60, 60, 255), (255, 216, 107, 255)], random.Random(i)) for i in range(8)]))
# 2. Bastoncino di zucchero
skin('candy-cane', 'Bastoncino di Zucchero', 'sans',
     C('#f4f1ee', '#8c1c24', '#5a0f14', '#a3555a', '#3b0c10', '#ffffff', '#d7263d', '#2e8b57', '#e9e2dc', '#8c1c24', '#fff8f4', '#8c1c24', '#f6c9cd', '#d7263d', '#2e8b57', '#2a080b'),
     lambda: with_pattern('#ffffff', '#ece6e1', lambda l, r: p_candy(l, (215, 38, 61, 55))),
     lambda: with_pattern('#4a0f15', '#2a080b', lambda l, r: p_snow(l, r, (255, 255, 255, 60), 25, False), LW, LH),
     lambda d, im: [d.line([(i * 14, 36), (i * 14 + 36, 0)], fill=(215, 38, 61, 255), width=5) for i in range(-2, 18)])
# 3. Notte di neve
skin('neve', 'Notte di Neve', 'sans',
     C('#2c4a6e', '#0f1d33', '#eef6ff', '#9fb8d6', '#0b1626', '#cfe8ff', '#ffffff', '#8fd3ff', '#3c5f88', '#eef6ff', '#0d1b2e', '#d8ecff', '#35587f', '#cfe8ff', '#ffffff', '#08111e'),
     lambda: with_pattern('#3d6491', '#16273f', lambda l, r: p_snow(l, r, (255, 255, 255, 170), 110)),
     lambda: with_pattern('#10223a', '#08111e', lambda l, r: p_snow(l, r, (255, 255, 255, 60), 50), LW, LH),
     lambda d, im: [snowflake(d, 16 + i * 30, 18, 12, (230, 244, 255, 255), 2) for i in range(8)])
# 4. Ghiaccio
skin('ghiaccio', 'Ghiaccio Eterno', 'mono',
     C('#bfe3f2', '#4f8aa6', '#0e3445', '#4f7c90', '#062533', '#7ff3ff', '#0aa5d6', '#0e3445', '#a5d4e8', '#0e3445', '#e9f8ff', '#0e3445', '#9fdcf2', '#33d6ff', '#ffffff', '#041a24'),
     lambda: with_pattern('#e6f7ff', '#9fd0e6', lambda l, r: (p_cracks(l, r, (255, 255, 255, 140), 14), p_snow(l, r, (255, 255, 255, 120), 30))),
     lambda: with_pattern('#0a3346', '#041a24', lambda l, r: p_cracks(l, r, (127, 243, 255, 40), 6), LW, LH))
# 5. Halloween
skin('halloween', 'Halloween', 'serif',
     C('#1d1028', '#07030b', '#ffe8cc', '#b38bbf', '#0f0814', '#ff8c1a', '#ff7a00', '#9cff57', '#3a2250', '#ffcf99', '#120a19', '#ffb366', '#4a2a10', '#ff7a00', '#9cff57', '#0a0510'),
     lambda: with_pattern('#2d1640', '#0b0512', lambda l, r: (
         [pumpkin(ImageDraw.Draw(l), r.uniform(30, 410), r.uniform(80, 740), r.uniform(14, 24), (255, 122, 0, 120), (40, 10, 40, 160)) for _ in range(7)],
         [bat(ImageDraw.Draw(l), r.uniform(20, 420), r.uniform(20, 700), r.uniform(18, 34), (0, 0, 0, 160)) for _ in range(9)],
         web(ImageDraw.Draw(l), 0, 0, 140, (255, 255, 255, 50)))),
     lambda: with_pattern('#1a0d24', '#0a0510', lambda l, r: [bat(ImageDraw.Draw(l), r.uniform(20, 400), r.uniform(15, 85), r.uniform(10, 18), (255, 122, 0, 45)) for _ in range(6)], LW, LH),
     lambda d, im: [pumpkin(d, 16 + i * 30, 19, 10, (255, 122, 0, 255), (30, 10, 30, 255)) for i in range(8)])
# 6. Casa stregata
skin('casa-stregata', 'Casa Stregata', 'serif',
     C('#2b2f2a', '#0b0d0b', '#d6e6d0', '#7f9a7a', '#071009', '#7dff9a', '#8a5cff', '#7dff9a', '#3a4039', '#d6e6d0', '#0a110b', '#a6f5b4', '#352a52', '#7dff9a', '#8a5cff', '#050a06'),
     lambda: with_pattern('#363c35', '#0f120f', lambda l, r: (p_ghosts(l, r, (230, 255, 230, 70), 8), web(ImageDraw.Draw(l), 440, 0, 160, (255, 255, 255, 40)))) .transpose(Image.FLIP_LEFT_RIGHT),
     lambda: with_pattern('#0d1a10', '#050a06', lambda l, r: p_ghosts(l, r, (125, 255, 154, 30), 4), LW, LH))
# 7. San Valentino
skin('san-valentino', 'San Valentino', 'serif',
     C('#ffd1dc', '#b0305a', '#6b0f2e', '#b0577a', '#3d0718', '#ffc2d4', '#e0245e', '#ff7aa2', '#ffb3c6', '#6b0f2e', '#fff0f4', '#8f1640', '#ffc2d4', '#ff4d7e', '#ffd700', '#2a0410'),
     lambda: with_pattern('#ffe3ea', '#ffb3c6', lambda l, r: p_hearts(l, r, [(224, 36, 94, 70), (255, 255, 255, 120), (255, 122, 162, 90)], 34)),
     lambda: with_pattern('#4d0a1f', '#2a0410', lambda l, r: p_hearts(l, r, [(255, 122, 162, 45)], 10), LW, LH),
     lambda d, im: [heart(d, 14 + i * 30, 14, 9, (224, 36, 94, 255)) for i in range(8)])
# 8. Pasqua
skin('pasqua', 'Pasqua in Pastello', 'sans',
     C('#e8f6e0', '#7fae6a', '#3c5a2e', '#86a378', '#2e3d2a', '#fff6a8', '#f28dc2', '#8ec8ff', '#d4ecc7', '#3c5a2e', '#fbfff7', '#4c6b3c', '#f9d6ea', '#b28dff', '#f28dc2', '#25321f'),
     lambda: with_pattern('#f3fbec', '#cfe9c0', lambda l, r: p_eggs(l, r, [(242, 141, 194, 110), (142, 200, 255, 110), (255, 240, 140, 130), (178, 141, 255, 100)], 22)),
     lambda: with_pattern('#36472f', '#25321f', lambda l, r: p_flowers(l, r, [(255, 246, 168, 40)], 10), LW, LH))
# 9. Primavera
skin('primavera', 'Primavera in Fiore', 'sans',
     C('#cdeccf', '#4f8d55', '#1f4a24', '#5f8f63', '#173019', '#eaffc4', '#ff7eb6', '#ffd166', '#b4e0b8', '#1f4a24', '#f4fff4', '#2c5e31', '#ffd6e8', '#7ad36a', '#ff7eb6', '#10230f'),
     lambda: with_pattern('#e5f8e5', '#a9dcae', lambda l, r: p_flowers(l, r, [(255, 126, 182, 120), (255, 255, 255, 150), (255, 209, 102, 120), (180, 140, 255, 110)], 30)),
     lambda: with_pattern('#1d3b1f', '#10230f', lambda l, r: p_flowers(l, r, [(234, 255, 196, 35)], 8), LW, LH))
# 10. Estate al mare
skin('estate', 'Estate al Mare', 'sans',
     C('#ffd9a0', '#d0743c', '#5a2a0c', '#a86a3c', '#063a4a', '#ffe66d', '#ff6b35', '#00c2d1', '#ffc879', '#5a2a0c', '#fff6e6', '#6b3410', '#ffe0b3', '#00c2d1', '#ff6b35', '#032632'),
     lambda: (lambda im: (im.alpha_composite(with_pattern('#ffb26b', '#ff7e5f', lambda l, r: p_palms(l, r, (60, 30, 20, 140)), seed=3)), im)[1])(base('#ffd29a', '#ff9e6b')),
     lambda: with_pattern('#06506a', '#032632', lambda l, r: p_waves(l, (0, 194, 209, 50), 16, 4), LW, LH),
     lambda d, im: (d.ellipse((4, 2, 36, 34), fill=(255, 214, 80, 255)), [d.line([(44 + x, 18 + math.sin(x / 9) * 5) for x in range(0, 190, 3)], fill=(0, 194, 209, 255), width=3)]))
# 11. Autunno
skin('autunno', 'Foglie d\'Autunno', 'serif',
     C('#6b3a1e', '#2b160a', '#ffe9cf', '#d4a77c', '#1f1208', '#ffb347', '#e8590c', '#ffd43b', '#8a4d27', '#ffe9cf', '#21140a', '#f5c48a', '#7a3412', '#ffa94d', '#e8590c', '#140b05'),
     lambda: with_pattern('#8a4a24', '#3d1f0d', lambda l, r: p_leaves(l, r, [(232, 89, 12, 150), (255, 212, 59, 140), (160, 50, 20, 150), (200, 120, 30, 140)], 40)),
     lambda: with_pattern('#2a1a0c', '#140b05', lambda l, r: p_leaves(l, r, [(255, 169, 77, 35)], 8), LW, LH))
# 12. Synthwave
skin('synthwave', 'Synthwave 1986', 'mono',
     C('#24113f', '#0b0418', '#ffe1ff', '#b48fd6', '#12051f', '#ff4fd8', '#ff4fd8', '#33f0ff', '#3b1d63', '#ffe1ff', '#14062a', '#7af6ff', '#5a1a6e', '#33f0ff', '#ff4fd8', '#0b0215'),
     lambda: with_pattern('#2a0f4f', '#0b0418', lambda l, r: (p_stars(l, r, (255, 255, 255, 120), 80), p_grid(l, (255, 79, 216, 110), 330, (255, 170, 60, 90)))),
     lambda: with_pattern('#1d0833', '#0b0215', lambda l, r: p_scanlines(l, (255, 79, 216, 25)), LW, LH),
     lambda d, im: p_grid(im, (255, 79, 216, 255), 14, None))
# 13. Vaporwave
skin('vaporwave', 'Vaporwave', 'sans',
     C('#8ee3ef', '#ff71ce', '#3a1f5d', '#6b5590', '#2a1442', '#fffb96', '#ff71ce', '#01cdfe', '#b967ff', '#ffffff', '#f3e8ff', '#5b2a86', '#ffb3e6', '#01cdfe', '#ff71ce', '#1b0b2e'),
     lambda: with_pattern('#ff9ee0', '#8ee3ef', lambda l, r: (p_dots(l, (255, 255, 255, 90), 12, 1.5), p_grid(l, (185, 103, 255, 120), 420, (255, 251, 150, 120)))),
     lambda: with_pattern('#331a52', '#1b0b2e', lambda l, r: p_dots(l, (1, 205, 254, 30), 6, 1), LW, LH))
# 14. Matrix
skin('codice-verde', 'Codice Verde', 'mono',
     C('#0a140c', '#000000', '#b6ffb6', '#3f8f4a', '#000a02', '#39ff6a', '#39ff6a', '#b6ffb6', '#10261a', '#7dff9e', '#000a02', '#39ff6a', '#0f3d1c', '#39ff6a', '#d9ffd9', '#000500'),
     lambda: with_pattern('#06120a', '#000000', lambda l, r: p_matrix(l, r, (57, 255, 106, 70), (200, 255, 200, 160))),
     lambda: with_pattern('#001a06', '#000500', lambda l, r: p_scanlines(l, (57, 255, 106, 18), 2), LW, LH))
# 15. Terminale ambra
skin('terminale', 'Terminale Ambra', 'pixel',
     C('#1a1408', '#000000', '#ffcc66', '#8a6a2a', '#0d0900', '#ffb000', '#ffb000', '#ffd780', '#2a2010', '#ffb000', '#0d0900', '#ffb000', '#3d2c00', '#ffb000', '#fff0c0', '#080500'),
     lambda: with_pattern('#1f1809', '#080600', lambda l, r: p_scanlines(l, (255, 176, 0, 22), 3)),
     lambda: with_pattern('#140e00', '#080500', lambda l, r: p_scanlines(l, (255, 176, 0, 30), 2), LW, LH))
# 16. Console portatile
skin('portatile-8bit', 'Portatile 8-bit', 'pixel',
     C('#c4c9b8', '#5a5e52', '#2f3326', '#6b705f', '#8bac0f', '#0f380f', '#9a2257', '#306230', '#a8ad9c', '#2f3326', '#9bbc0f', '#0f380f', '#8bac0f', '#306230', '#0f380f', '#9bbc0f'),
     lambda: with_pattern('#d3d7c6', '#aeb3a2', lambda l, r: p_pixels(l, r, [(90, 94, 82, 40), (255, 255, 255, 50)], 6, .08)),
     lambda: with_pattern('#9bbc0f', '#8bac0f', lambda l, r: p_dots(l, (15, 56, 15, 30), 4, .8), LW, LH))
# 17. Retro beige (PC anni '90)
skin('pc-beige', 'PC Beige \'95', 'sans',
     C('#d4cfc2', '#6e6a60', '#1e1e1e', '#5c5a54', '#1c2b1c', '#9cff8a', '#000080', '#008080', '#c0bcb0', '#000000', '#ffffff', '#000000', '#000080', '#008080', '#000080', '#101810'),
     lambda: with_pattern('#e0dbce', '#c4bfb2', lambda l, r: p_diag(l, (255, 255, 255, 30), 4)),
     lambda: with_pattern('#223322', '#101810', lambda l, r: p_scanlines(l, (156, 255, 138, 15), 2), LW, LH))
# 18. Oceano profondo
skin('oceano', 'Oceano Profondo', 'sans',
     C('#0c3b5e', '#041526', '#d8f3ff', '#7fb2cc', '#021220', '#5ef2ff', '#00b4d8', '#90e0ef', '#11507c', '#d8f3ff', '#031a2c', '#90e0ef', '#0d5a80', '#00b4d8', '#caf0f8', '#010c16'),
     lambda: with_pattern('#0f4c75', '#03142a', lambda l, r: (p_waves(l, (144, 224, 239, 35), 30, 8), p_bubbles(l, r, (202, 240, 248, 90), 50))),
     lambda: with_pattern('#042337', '#010c16', lambda l, r: p_bubbles(l, r, (94, 242, 255, 40), 15), LW, LH))
# 19. Foresta
skin('foresta', 'Foresta Incantata', 'serif',
     C('#1f3b2a', '#0a140e', '#e3f5d8', '#8fb38a', '#0b1a10', '#c5f277', '#c5f277', '#ffd27a', '#2e5038', '#e3f5d8', '#0c1a12', '#b9e6a0', '#3b5f2a', '#c5f277', '#ffd27a', '#07110a'),
     lambda: with_pattern('#264a33', '#0b1810', lambda l, r: (p_trees(l, r, (12, 40, 22, 170), None, None), p_stars(l, r, (255, 240, 150, 140), 40))),
     lambda: with_pattern('#10241a', '#07110a', lambda l, r: p_stars(l, r, (255, 240, 150, 60), 25), LW, LH))
# 20. Lava
skin('lava', 'Vulcano', 'mono',
     C('#2a0d08', '#0d0302', '#ffe2c4', '#c4775a', '#120402', '#ff5a1f', '#ff3d00', '#ffc400', '#4a170d', '#ffd9b8', '#150503', '#ff9a5a', '#5c1a08', '#ff3d00', '#ffc400', '#0a0201'),
     lambda: with_pattern('#3a0f08', '#0d0302', lambda l, r: (p_blobs(l, r, [(255, 61, 0, 120), (255, 196, 0, 90)], 12), p_cracks(l, r, (255, 120, 0, 120), 10))),
     lambda: with_pattern('#1d0603', '#0a0201', lambda l, r: p_blobs(l, r, [(255, 61, 0, 60)], 4), LW, LH))
# 21. Galassia
skin('galassia', 'Galassia', 'sans',
     C('#140f2e', '#05030f', '#e9e4ff', '#8d84c2', '#07041a', '#c7b8ff', '#9d7bff', '#ff9ef5', '#251c52', '#e9e4ff', '#0a0720', '#c7b8ff', '#33246e', '#9d7bff', '#ff9ef5', '#040211'),
     lambda: with_pattern('#1b1440', '#05030f', lambda l, r: (p_blobs(l, r, [(157, 123, 255, 70), (255, 158, 245, 50), (80, 200, 255, 50)], 10), p_stars(l, r, (255, 255, 255, 200), 220))),
     lambda: with_pattern('#0c0828', '#040211', lambda l, r: p_stars(l, r, (255, 255, 255, 110), 80), LW, LH))
# 22. Aurora polare (ritocco dell'esempio originale)
skin('aurora-polare', 'Aurora Polare', 'mono',
     C('#1c2340', '#0a0e1f', '#e4e9ff', '#8792c4', '#050a18', '#7cf5c8', '#b47cff', '#7cf5c8', '#2a3360', '#e4e9ff', '#080d22', '#a9c4ff', '#3b2f6e', '#7cf5c8', '#b47cff', '#040817'),
     lambda: with_pattern('#1e2850', '#070b1a', lambda l, r: (p_aurora(l, r, [(124, 245, 200, 110), (180, 124, 255, 100), (90, 180, 255, 80)]), p_stars(l, r, (255, 255, 255, 150), 90))),
     lambda: with_pattern('#0a1430', '#040817', lambda l, r: p_aurora(l, r, [(124, 245, 200, 50)]), LW, LH))
# 23. Oro e nero
skin('oro', 'Oro e Velluto', 'serif',
     C('#1a1611', '#000000', '#f5e6c4', '#a8946a', '#0d0b07', '#e8c26b', '#d4af37', '#f5e6c4', '#2c251b', '#e8c26b', '#0f0d09', '#e8c26b', '#3d3220', '#d4af37', '#fff1c1', '#080604'),
     lambda: with_pattern('#221c14', '#050403', lambda l, r: (p_diag(l, (212, 175, 55, 25), 14), p_coins(l, r, (212, 175, 55, 60), 14))),
     lambda: with_pattern('#14110b', '#080604', lambda l, r: p_diag(l, (212, 175, 55, 20), 8), LW, LH))
# 24. Tricolore
skin('tricolore', 'Tricolore', 'sans',
     C('#f4f5f0', '#1d5c2e', '#1b1b1b', '#5b5b5b', '#0f2414', '#ffffff', '#009246', '#ce2b37', '#e5e6e0', '#1b1b1b', '#ffffff', '#1b1b1b', '#d7f0de', '#009246', '#ce2b37', '#0b1a0f'),
     lambda: (lambda im: (im.alpha_composite((lambda l: (p_stripes_v(l, [(0, 146, 70, 60), (255, 255, 255, 0), (206, 43, 55, 60)]), l)[1])(layer(W, H))), im)[1])(base('#ffffff', '#ecece6')),
     lambda: with_pattern('#173520', '#0b1a0f', lambda l, r: p_notes(l, r, (255, 255, 255, 30), 8), LW, LH),
     lambda d, im: p_stripes_v(im, [(0, 146, 70, 255), (255, 255, 255, 255), (206, 43, 55, 255)]))
# 25. Bubblegum
skin('bubblegum', 'Gomma da Masticare', 'sans',
     C('#ffb8e1', '#d6338a', '#5c0b38', '#a34a7e', '#3a0524', '#ffe6f5', '#ff3fa4', '#5ce1e6', '#ff9fd4', '#5c0b38', '#fff0f8', '#8a1556', '#ffd1ec', '#ff3fa4', '#5ce1e6', '#2a031a'),
     lambda: with_pattern('#ffd1ec', '#ff9fd4', lambda l, r: (p_bubbles(l, r, (255, 255, 255, 160), 60), p_dots(l, (255, 63, 164, 50), 16, 2))),
     lambda: with_pattern('#4a0830', '#2a031a', lambda l, r: p_bubbles(l, r, (255, 230, 245, 40), 12), LW, LH))
# 26. Jukebox
skin('jukebox', 'Jukebox Anni \'50', 'serif',
     C('#7d1d1d', '#2a0808', '#fff3d6', '#e0a890', '#1a0606', '#ffcf5c', '#ffcf5c', '#7fe0d6', '#b02a2a', '#fff3d6', '#fff8ea', '#7d1d1d', '#ffe3a8', '#ff5c5c', '#ffcf5c', '#120303'),
     lambda: with_pattern('#9a2626', '#3a0b0b', lambda l, r: (p_diag(l, (255, 207, 92, 30), 18), p_notes(l, r, (255, 243, 214, 80), 26))),
     lambda: with_pattern('#2a0a0a', '#120303', lambda l, r: p_notes(l, r, (255, 207, 92, 35), 8), LW, LH),
     lambda d, im: [d.ellipse((4 + i * 40, 2, 36 + i * 40, 34), fill=(20, 20, 20, 255), outline=(255, 207, 92, 255), width=3) for i in range(6)])

# ------------------------------------------------------------------ scrittura
def save(id, name, font, colors, panel, lcd, logo_fn):
    d = os.path.join(OUT, id); os.makedirs(d, exist_ok=True)
    images = {}
    panel().convert('RGB').save(os.path.join(d, 'panel.png'), optimize=True); images['panelTexture'] = 'panel.png'
    lcd().convert('RGB').save(os.path.join(d, 'lcd.png'), optimize=True); images['lcdTexture'] = 'lcd.png'
    if logo_fn:
        logo(logo_fn).save(os.path.join(d, 'logo.png'), optimize=True); images['logo'] = 'logo.png'
    man = {'id': id, 'name': name, 'author': 'Nastro', 'version': '1.0.0', 'font': font, 'colors': colors, 'images': images}
    with open(os.path.join(d, 'skin.json'), 'w', encoding='utf-8') as f: json.dump(man, f, ensure_ascii=False, indent=2)

for s in SKINS: save(*s)
print(f'{len(SKINS)} skin generate in {os.path.abspath(OUT)}')
