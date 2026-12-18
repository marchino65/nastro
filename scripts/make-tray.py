# Genera le icone della tray (area di notifica).
# Windows/Linux: build/icon.png ridotta a 16 px (+ @2x).
# macOS: immagine "Template" (nero + trasparenza) disegnata a mano: una cassetta stilizzata.
from PIL import Image, ImageDraw

src = Image.open('build/icon.png').convert('RGBA')
S = 256
tpl = Image.new('RGBA', (S, S), (0, 0, 0, 0))
d = ImageDraw.Draw(tpl)
k = (0, 0, 0, 255)
d.rounded_rectangle((8, 40, 248, 216), radius=28, outline=k, width=20)   # corpo
for cx in (84, 172):                                                       # bobine
    d.ellipse((cx - 30, 98, cx + 30, 158), outline=k, width=18)
d.line((84, 98, 172, 98), fill=k, width=14)                               # nastro
d.polygon(((60, 216), (78, 176), (178, 176), (196, 216)), fill=k)          # base
for size, suffix in ((16, ''), (32, '@2x')):
    src.resize((size, size), Image.LANCZOS).save(f'assets/tray{suffix}.png')
    tpl.resize((size, size), Image.LANCZOS).save(f'assets/trayTemplate{suffix}.png')
