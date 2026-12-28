"""Corto pixel art "deos": 32 s, vertical 1080x1920. Se dibuja a 216x384 y se amplia x5 sin suavizar.

  python hacer_video_deos.py                      -> deos_pixelart.mp4
  python hacer_video_deos.py stills DIR 1 5 9     -> hoja de fotogramas DIR/hoja.png
"""
import math, subprocess, sys
from functools import lru_cache
from multiprocessing import Pool
from pathlib import Path
import numpy as np
from PIL import Image, ImageDraw, ImageEnhance

AQUI = Path(__file__).parent
W, H, FPS = 216, 384, 30
CORTES = dict(metro=0.0, rew=3.2, piel=4.4, frasco=11.2, esofago=14.4, estomago=16.0,
              intestino=19.2, alivio=22.8, final=27.6, fin=32.0)
TOTAL = 32.0
NOCHE, BLANCO, AMAR = (9, 13, 24), (240, 244, 248), (246, 190, 84)
TEAL, TEAL_C, TEAL_O = (24, 188, 172), (142, 240, 222), (10, 112, 110)
VERDE, VERDE_C, VERDE_O = (134, 168, 48), (190, 214, 92), (78, 104, 34)
CONT = (38, 22, 34)

# ---------------------------------------------------------------- utilidades
def cl(x, a=0., b=1.): return max(a, min(b, x))
def ease(x): x = cl(x); return x * x * (3 - 2 * x)
def sale(x): return 1 - (1 - cl(x)) ** 3
def rebote(x):
    x = cl(x); return 1 + 2.7 * (x - 1) ** 3 + 1.7 * (x - 1) ** 2
def R(v): return int(round(v))

_F = """0 3E5149453E|1 00427F4000|2 4261514946|3 2141454B31|4 1814127F10|5 2745454539|6 3C4A494930|7 0171090503
8 3649494936|9 064949291E|A 7E1111117E|B 7F49494936|C 3E41414122|D 7F4141221C|E 7F49494941|F 7F09090901|G 3E4149497A
H 7F0808087F|I 00417F4100|J 2040413F01|K 7F08142241|L 7F40404040|M 7F020C027F|N 7F0408107F|O 3E4141413E|P 7F09090906
Q 3E4151215E|R 7F09192946|S 4649494931|T 01017F0101|U 3F4040403F|V 1F2040201F|W 3F4038403F|X 6314081463|Y 0708700807
Z 6151494543|. 0060600000|, 0050300000|: 0036360000|! 00005F0000|? 0201510906|- 0808080808|¿ 3048454020|¡ 00007D0000"""
GLIFO = {}
for par in _F.replace("\n", "|").split("|"):
    c, h = par[0], par[2:]
    GLIFO[c] = [int(h[i:i + 2], 16) for i in range(0, 10, 2)]
ACENTO = dict(zip("ÁÉÍÓÚÑ", "AEIOUN"))

def ancho(s, e=1): return (len(s) * 6 - 1) * e

def texto(im, x, y, s, col, e=1, sombra=True):
    """Fuente propia de 5x7 con acentos."""
    d = ImageDraw.Draw(im)
    pts = []
    for i, ch in enumerate(s):
        base = ACENTO.get(ch, ch)
        for cx, bits in enumerate(GLIFO.get(base, [0] * 5)):
            pts += [(i * 6 + cx, r) for r in range(7) if bits >> r & 1]
        if ch == "Ñ": pts += [(i * 6 + k, v) for k, v in ((0, -2), (1, -3), (2, -2), (3, -2), (4, -3))]
        elif ch in ACENTO: pts += [(i * 6 + 3, -3), (i * 6 + 2, -2)]
    if sombra:
        for px, py in pts:
            d.rectangle([x + px * e - 1, y + py * e - 1, x + px * e + e, y + py * e + e], fill=(8, 8, 16))
    for px, py in pts:
        d.rectangle([x + px * e, y + py * e, x + px * e + e - 1, y + py * e + e - 1], fill=col)

def centrado(im, y, s, col, e=1): texto(im, (W - ancho(s, e)) // 2, y, s, col, e)

def hud(im, simbolo, s=""):
    d = ImageDraw.Draw(im); x, y = 12, 30
    d.rectangle([x - 4, y - 4, x + 18 + (ancho(s) if s else 0), y + 10], fill=(8, 8, 16))
    for k in range(2 if len(simbolo) == 2 else 1):
        a = x + k * 6
        t = [(a, y), (a + 5, y + 3), (a, y + 6)] if simbolo[0] == ">" else [(a + 5, y), (a, y + 3), (a + 5, y + 6)]
        d.polygon(t, fill=BLANCO)
    if s: texto(im, x + 15, y, s, BLANCO, sombra=False)

def rotulo(im, x, y, l1, l2, pt, p, caja=False):
    """Rotulo que se escribe solo, con linea hacia el punto."""
    if p <= 0: return
    n = R(cl(p * 1.6) * (len(l1) + len(l2)))
    if pt:
        q = sale(p * 2)
        x0 = x + min(ancho(l1), ancho(l2) if l2 else 999) // 2; y0 = y + (24 if l2 else 12)
        x1, y1 = x0 + (pt[0] - x0) * q, y0 + (pt[1] - y0) * q
        d = ImageDraw.Draw(im)
        d.line([x0 + 1, y0, x1 + 1, y1], fill=(8, 8, 16)); d.line([x0, y0, x1, y1], fill=BLANCO)
        if q > .95: d.rectangle([x1 - 1, y1 - 1, x1 + 1, y1 + 1], fill=BLANCO)
    if caja: ImageDraw.Draw(im).rectangle([x - 5, y - 7, x + R(max(ancho(l1), ancho(l2)) * cl(p * 3)) + 4, y + 23], fill=(8, 8, 16))
    texto(im, x, y, l1[:n], BLANCO)
    if l2: texto(im, x, y + 13, l2[:max(0, n - len(l1))], AMAR)

def lay(w=W, h=H): return Image.new("RGBA", (w, h), (0, 0, 0, 0))

def contorno(l, col=CONT):
    a = np.array(l); m = a[..., 3] > 0; b = m.copy()
    b[1:] |= m[:-1]; b[:-1] |= m[1:]; b[:, 1:] |= m[:, :-1]; b[:, :-1] |= m[:, 1:]
    a[b & ~m] = (*col, 255)
    return Image.fromarray(a)

def pega(im, l, x=0, y=0): im.paste(l, (R(x), R(y)), l)

def nube(d, x, y, r, col=VERDE, c=VERDE_C, o=VERDE_O):
    x, y, r = R(x), R(y), max(1, R(r))
    d.ellipse([x - r - 1, y - r - 1, x + r + 1, y + r + 1], fill=o)
    d.ellipse([x - r, y - r, x + r, y + r], fill=col)
    if r > 2: d.ellipse([x - r + 1, y - r + 1, x, y - 1], fill=c)

def chispa(d, x, y, f, col=TEAL_C):
    x, y = R(x), R(y); r = (0, 1, 2, 3, 2, 1)[int(f * 6) % 6]
    d.line([x - r, y, x + r, y], fill=col); d.line([x, y - r, x, y + r], fill=col); d.point((x, y), fill=BLANCO)

def activo(d, x, y, r=2):
    x, y = R(x), R(y)
    d.ellipse([x - r - 1, y - r - 1, x + r + 1, y + r + 1], fill=TEAL_O)
    d.ellipse([x - r, y - r, x + r, y + r], fill=TEAL); d.point((x - 1, y - 1), fill=BLANCO)

def camara(im, cx, cy, z):
    """Acercamiento z alrededor de (cx, cy); devuelve imagen y funcion mundo->pantalla."""
    w, h = W / z, H / z
    x0 = cl(cx - w / 2, 0, im.width - w); y0 = cl(cy - h / 2, 0, im.height - h)
    return (im.resize((W, H), Image.NEAREST, box=(x0, y0, x0 + w, y0 + h)),
            lambda x, y: ((x - x0) * z, (y - y0) * z))

def voronoi(w, h, n, sem, est=1.0):
    r = np.random.default_rng(sem); g = max(3, int(math.sqrt(w * h / n)))
    p = np.array([(x + r.uniform(.1, .9) * g, y + r.uniform(.1, .9) * g)
                  for y in range(-g, h + g, g) for x in range(-g, w + g, g)])
    yy, xx = np.mgrid[0:h, 0:w]
    dist = np.sqrt((xx[..., None] - p[:, 0]) ** 2 + ((yy[..., None] - p[:, 1]) * est) ** 2)
    i = np.argpartition(dist, 1, axis=2)[..., :2]; dd = np.take_along_axis(dist, i, 2)
    o = np.argsort(dd, axis=2); i = np.take_along_axis(i, o, 2); dd = np.take_along_axis(dd, o, 2)
    c = p[i[..., 0]]
    return i[..., 0], dd[..., 1] - dd[..., 0], dd[..., 0], (xx - c[..., 0]) + (yy - c[..., 1])


# ---------------------------------------------------------------- producto
@lru_cache(None)
def frasco(w):
    im = Image.open(AQUI / "deos.png").convert("RGB"); k = im.width / 402; S = 4
    m = Image.new("L", (im.width * S, im.height * S), 0); d = ImageDraw.Draw(m)
    q = lambda *a: [v * k * S for v in a]
    d.rounded_rectangle(q(107, 35, 297, 123), radius=12 * k * S, fill=255)
    d.rectangle(q(127, 115, 281, 150), fill=255)
    d.rounded_rectangle(q(89, 143, 319, 528), radius=42 * k * S, fill=255)
    r = im.convert("RGBA"); r.putalpha(m.resize(im.size)); r = r.crop([int(v * k) for v in (87, 34, 321, 530)])
    r = r.resize((w, round(r.height * w / r.width)), Image.LANCZOS)
    a = r.getchannel("A").point(lambda v: 255 if v > 127 else 0)
    c = ImageEnhance.Contrast(r.convert("RGB")).enhance(1.15).quantize(28, dither=0).convert("RGBA")
    c.putalpha(a)
    l = lay(w + 2, r.height + 2); l.paste(c, (1, 1), c)
    return contorno(l, (18, 40, 50))

@lru_cache(None)
def capsula(L=34, g=13, ang=0, abre=0):
    s = L + 30 + abre * 2; l = lay(s, s); d = ImageDraw.Draw(l); x0 = (s - L) // 2; y0 = (s - g) // 2; m = s // 2
    a, b, c = (52, 84, 80), (112, 150, 142), (30, 52, 54)
    for lado in (-1, 1):
        o = lado * abre
        if lado < 0: caja = [x0 + o, y0, m + o + 4, y0 + g]; corte = [m + o, y0, m + o + 6, y0 + g]
        else: caja = [m + o - 4, y0, x0 + L + o, y0 + g]; corte = [m + o - 6, y0, m + o - 1, y0 + g]
        t = lay(s, s); e = ImageDraw.Draw(t)
        e.rounded_rectangle(caja, radius=g // 2, fill=a if lado < 0 else (70, 108, 100))
        e.line([caja[0] + 4, y0 + g - 2, caja[2] - 4, y0 + g - 2], fill=c)
        e.line([caja[0] + 5, y0 + 3, caja[2] - 5, y0 + 3], fill=b); e.point((caja[0] + 6, y0 + 4), fill=BLANCO)
        e.rectangle(corte, fill=(0, 0, 0, 0)); l.alpha_composite(t)
    return contorno(l.rotate(ang, Image.NEAREST), (14, 26, 30))

# ---------------------------------------------------------------- escena metro
@lru_cache(None)
def ciudad():
    r = np.random.default_rng(4); w = 480; im = Image.new("RGB", (w, 130)); d = ImageDraw.Draw(im)
    for y in range(130):
        k = y // 13 / 10; d.line([0, y, w, y], fill=(R(96 + 140 * k), R(176 + 40 * k), R(222 - 20 * k)))
    for x, y in ((40, 22), (170, 34), (300, 18), (420, 38)):
        for a, b, c in ((0, 0, 9), (10, -4, 11), (22, 0, 8)): d.ellipse([x + a - c, y + b - c // 2, x + a + c, y + b + c // 2], fill=(246, 246, 240))
    for col, ymin, ymax, paso in (((120, 158, 184), 48, 72, 22), ((74, 104, 140), 66, 98, 30)):
        x = 0
        while x < w:
            a = int(r.integers(paso - 8, paso)); y = int(r.integers(ymin, ymax)); d.rectangle([x, y, x + a, 130], fill=col)
            for yy in range(y + 5, 128, 7):
                for xx in range(x + 3, x + a - 3, 5):
                    if r.random() < .55: d.rectangle([xx, yy, xx + 1, yy + 2], fill=(248, 220, 140) if r.random() < .4 else tuple(v + 24 for v in col))
            x += a + 1
    return np.array(im)

def cara(d, x, y, humor, t, piel, som):
    parp = (t % 2.3) < .1
    for ox in (-8, 7):
        if humor == "asco" or parp or humor == "feliz":
            if humor == "feliz": d.line([x + ox - 3, y, x + ox, y - 2, x + ox + 3, y], fill=CONT)
            elif humor == "asco": d.line([x + ox - 3, y - 2, x + ox + 2, y, x + ox - 3, y + 2] if ox < 0 else [x + ox + 3, y - 2, x + ox - 2, y, x + ox + 3, y + 2], fill=CONT)
            else: d.line([x + ox - 3, y, x + ox + 3, y], fill=CONT)
        else:
            d.rectangle([x + ox - 3, y - 3, x + ox + 3, y + 3], fill=BLANCO)
            d.rectangle([x + ox, y - 1, x + ox + 2, y + 2], fill=(44, 30, 40))
    b = 2 if humor == "pena" else 0
    d.line([x - 12, y - 7 + b, x - 5, y - 8 - b // 2], fill=(60, 34, 34), width=2)
    d.line([x + 4, y - 8 - b // 2, x + 11, y - 7 + b], fill=(60, 34, 34), width=2)
    d.line([x, y + 3, x + 2, y + 7, x - 1, y + 7], fill=som)
    if humor == "feliz":
        d.chord([x - 7, y + 7, x + 7, y + 17], 0, 180, fill=(120, 34, 48)); d.line([x - 5, y + 13, x + 5, y + 13], fill=BLANCO)
        for ox in (-13, 11): d.rectangle([x + ox, y + 6, x + ox + 3, y + 8], fill=(240, 138, 120))
    elif humor == "pena": d.line([x - 6, y + 14, x - 3, y + 12, x, y + 14, x + 3, y + 12, x + 6, y + 14], fill=(120, 34, 48), width=1)
    else: d.line([x - 4, y + 14, x + 4, y + 12], fill=(120, 34, 48))

AXILA = (143, 288)

def metro(t, mal=True):
    im = Image.new("RGB", (W, H), (196, 208, 212)); d = ImageDraw.Draw(im)
    tr = R(math.sin(t * 9) * .8)
    d.rectangle([0, 0, W, 104], fill=(24, 34, 58)); d.rectangle([0, 98, W, 104], fill=(44, 60, 92))
    d.rectangle([18, 12, 198, 17], fill=(230, 240, 236)); d.rectangle([18, 18, 198, 19], fill=(92, 118, 146))
    # ventanas
    c = np.roll(ciudad(), -int(t * 90) % 480, axis=1)
    for x0, x1 in ((-30, 94), (106, 240)):
        d.rounded_rectangle([x0 - 5, 128, x1 + 5, 262], 9, fill=(120, 138, 150)); d.rounded_rectangle([x0 - 2, 131, x1 + 2, 259], 7, fill=(40, 52, 72))
        a, b = max(0, x0), min(W, x1); im.paste(Image.fromarray(c[4:128, a:b]), (a, 133))
        for k in (18, 24, 64): d.line([x0 + k + 40, 133, x0 + k, 256], fill=(206, 232, 240))
    d.rectangle([0, 270, W, 273], fill=(150, 166, 176)); d.rectangle([0, 274, W, H], fill=(166, 182, 190))
    for x in range(-4, W, 56):
        d.rounded_rectangle([x, 300, x + 50, 400], 7, fill=(28, 116, 128)); d.rounded_rectangle([x + 3, 303, x + 47, 400], 6, fill=(44, 150, 156))
        for y in range(312, 384, 12): d.line([x + 9, y, x + 41, y], fill=(32, 126, 134))
    # tubo y agarraderas
    d.rectangle([0, 112, W, 117], fill=(96, 110, 124)); d.rectangle([0, 112, W, 114], fill=(226, 234, 238))
    for x in (30, 88, 198):
        s = R(math.sin(t * 3 + x) * 3)
        d.line([x, 118, x + s, 138], fill=(60, 66, 80), width=3); d.ellipse([x + s - 7, 137, x + s + 7, 151], outline=(236, 190, 70), width=3)
    # vecina
    l = lay(); e = ImageDraw.Draw(l); vx, vy = 190 + (4 if mal else 0), 262 + tr
    e.rounded_rectangle([vx - 24, vy - 28, vx + 24, vy + 60], 20, fill=(74, 40, 50)); e.rounded_rectangle([vx - 22, vy - 26, vx - 4, vy + 40], 12, fill=(104, 58, 62))
    e.polygon([(vx - 34, 384), (vx - 26, vy + 42), (vx - 8, vy + 30), (vx + 12, vy + 30), (vx + 30, vy + 44), (vx + 34, 384)], fill=(116, 92, 178))
    e.polygon([(vx - 30, 384), (vx - 24, vy + 44), (vx - 12, vy + 36), (vx - 16, 384)], fill=(146, 122, 206))
    p, s = ((206, 190, 118), (164, 148, 84)) if mal else ((222, 164, 124), (182, 118, 90))
    e.rectangle([vx - 6, vy + 18, vx + 7, vy + 36], fill=s); e.rounded_rectangle([vx - 17, vy - 20, vx + 17, vy + 24], 13, fill=p)
    e.chord([vx - 19, vy - 28, vx + 19, vy + 4], 180, 360, fill=(92, 50, 58))
    cara(e, vx, vy, "asco" if mal else "feliz", t + .8, p, s)
    if mal:
        e.polygon([(vx - 28, 340), (vx - 16, vy + 48), (vx - 2, vy + 14), (vx + 6, vy + 16), (vx - 4, vy + 54), (vx - 12, 350)], fill=(146, 122, 206))
        e.rounded_rectangle([vx - 7, vy + 2, vx + 7, vy + 15], 4, fill=p); e.line([vx, vy + 4, vx, vy + 10], fill=s)
    pega(im, contorno(l))
    # protagonista
    l = lay(); e = ImageDraw.Draw(l); x, y = 84, 222 + tr
    P, PS, PL = (232, 172, 128), (190, 122, 92), (250, 204, 162); C, CS, CL = (236, 98, 82), (186, 62, 66), (252, 142, 112)
    e.polygon([(x - 40, 290), (x - 56, 318), (x - 60, 384), (x - 36, 384), (x - 26, 300)], fill=CS)
    e.polygon([(x - 42, 384), (x - 40, 292), (x - 24, 276), (x + 26, 274), (x + 52, 286), (x + 48, 384)], fill=C)
    e.polygon([(x - 38, 384), (x - 37, 294), (x - 24, 281), (x - 20, 281), (x - 28, 384)], fill=CL)
    e.polygon([(x + 34, 384), (x + 40, 306), (x + 52, 290), (x + 48, 384)], fill=CS)
    hx = 146
    e.polygon([(hx - 9, 262), (hx + 11, 264), (hx + 17, 206), (hx + 10, 136), (hx - 4, 136), (hx, 206)], fill=P)
    e.polygon([(hx - 9, 262), (hx - 4, 262), (hx + 3, 206), (hx - 1, 138), (hx - 4, 138), (hx, 206)], fill=PL)
    e.polygon([(hx + 6, 262), (hx + 11, 264), (hx + 17, 206), (hx + 12, 160), (hx + 12, 206)], fill=PS)
    e.polygon([(x + 22, 275), (hx - 16, 244), (hx + 15, 248), (hx + 8, 286), (x + 52, 306)], fill=C)
    e.polygon([(hx - 16, 244), (hx - 10, 244), (x + 32, 276), (x + 24, 276)], fill=CL); e.polygon([(hx + 15, 248), (hx + 8, 286), (hx - 2, 292), (hx + 6, 250)], fill=CS)
    if mal: e.ellipse([hx - 18, 276, hx + 3, 304], fill=(150, 44, 56)); e.ellipse([hx - 14, 281, hx - 2, 297], fill=(126, 34, 50))
    e.ellipse([hx - 5, 120, hx + 13, 138], outline=(236, 190, 70), width=3); e.rounded_rectangle([hx - 7, 126, hx + 13, 143], 5, fill=P)
    for k in range(3): e.line([hx - 6, 130 + k * 4, hx + 4, 130 + k * 4], fill=PS)
    e.rectangle([x - 9, y + 28, x + 11, 280], fill=PS); e.chord([x - 14, 266, x + 16, 288], 0, 180, fill=PS)
    e.rounded_rectangle([x - 25, y - 26, x + 25, y + 34], 17, fill=P); e.rounded_rectangle([x - 23, y - 16, x - 15, y + 18], 5, fill=PL)
    e.ellipse([x - 30, y - 3, x - 22, y + 9], fill=PS); e.ellipse([x + 21, y - 3, x + 30, y + 9], fill=PS)
    e.chord([x - 28, y - 42, x + 28, y + 6], 176, 364, fill=(54, 34, 46)); e.polygon([(x - 27, y - 20), (x - 27, y - 4), (x - 22, y - 16)], fill=(54, 34, 46))
    for k in range(5): e.ellipse([x - 26 + k * 10, y - 45 + abs(k - 2) * 2, x - 12 + k * 10, y - 30], fill=(54, 34, 46))
    e.line([x - 14, y - 38, x + 4, y - 41], fill=(104, 70, 84), width=2)
    cara(e, x, y, "pena" if mal else "feliz", t, P, PS)
    if mal:
        g = (t * 1.2) % 1; e.ellipse([x + 17, y - 12 + g * 20, x + 21, y - 6 + g * 20], fill=(150, 214, 240))
    pega(im, contorno(l))
    d = ImageDraw.Draw(im); ax, ay = AXILA
    if mal:
        for i in range(11):
            a = (t * .55 + i / 11) % 1
            nube(d, ax + 4 + a * 50 + math.sin(a * 9 + i) * 7, ay - a * 105 + math.cos(i * 2.1) * 6, (2 + a * 8) * cl((1 - a) * 4))
        for k in range(3):
            pts = [(ax - 4 + k * 11 + 3 * math.sin(q * .45 + t * 7 + k), ay - 14 - q) for q in range(0, 30, 2)]
            d.line(pts, fill=VERDE_C, width=2)
        for k in range(2):
            fx, fy = ax + 18 + 22 * math.cos(t * 5 + k * 3), ay - 44 + 14 * math.sin(t * 7 + k * 2)
            d.rectangle([fx, fy, fx + 2, fy + 1], fill=(20, 20, 26)); d.point((fx + (int(t * 20) % 2) * 2, fy - 1), fill=BLANCO)
    else:
        for i in range(9):
            a = (t * .4 + i / 9) % 1; chispa(d, ax - 6 + 46 * math.sin(i * 2.4), ay + 6 - a * 90, a * 2 + i * .2, TEAL_C if i % 2 else BLANCO)
    return im

# ---------------------------------------------------------------- corte de piel
MW, MH, SUP = 300, 430, 150
def ola(x): return 5 * np.sin(x * .05) + 3 * np.sin(x * .021 + 1)
def ducto(y): return 150 + 5 * math.sin(y / 7)
COIL = (150, 288)

@lru_cache(None)
def piel_base():
    r = np.random.default_rng(7); a = np.zeros((MH, MW, 3), np.uint8); a[:] = NOCHE
    yy, xx = np.mgrid[0:MH, 0:MW]; pap = 206 + 5 * np.sin(xx * .16) + 3 * np.sin(xx * .07)
    # epidermis
    i, b, dc, luz = voronoi(MW, 80, 175, 3, 1.25); pal = np.array([(222, 92, 120), (206, 72, 106), (236, 118, 138), (190, 60, 98)])
    zona = pal[i % 4].astype(int); zona[luz < -5] += 20; zona[dc < 2.3] = (120, 26, 66); zona[b < 1.5] = (252, 206, 186)
    a[SUP:SUP + 80] = np.clip(zona, 0, 255)
    # dermis
    m = yy > pap; base = np.array((214, 112, 122)); a[m] = base
    f = np.sin(xx * .06 + 3 * np.sin(yy * .05) + yy * .11) + .5 * np.sin(xx * .13 - yy * .07)
    a[m & (f > 1.05)] = (228, 138, 142); a[m & (f < -1.1)] = (190, 86, 104)
    a[(yy > pap - 2) & (yy <= pap + 1)] = (250, 232, 206); a[(yy > pap - 9) & (yy <= pap - 2) & (xx % 6 != 0)] = (170, 40, 84)
    # grasa
    i, b, dc, luz = voronoi(MW, 90, 75, 11); z = np.array([(240, 190, 92), (228, 172, 76), (246, 204, 116)])[i % 3].astype(int)
    z[luz < -7] = (253, 226, 152); z[luz > 8] = (200, 138, 56); z[b < 3] = (196, 92, 104)
    lim = 354 + 4 * np.sin(xx * .04); g = yy >= lim; zz = np.zeros_like(a); zz[MH - 90:] = np.clip(z, 0, 255); a[g] = zz[g]
    # capa cornea
    k = (yy >= SUP) & (yy < SUP + 9); a[k] = (238, 190, 134); a[(yy >= SUP) & (yy < SUP + 2)] = (255, 226, 176); a[(yy == SUP + 5) & (xx % 13 < 9)] = (206, 150, 100); a[yy == SUP + 9] = (150, 70, 76)
    im = Image.fromarray(a); d = ImageDraw.Draw(im)
    # vasos
    for y, c, c2, o in ((322, (206, 34, 54), (240, 84, 90), (112, 12, 38)), (342, (42, 110, 134), (84, 158, 172), (18, 54, 80))):
        for x in range(MW):
            q = y + 3 * math.sin(x * .045); h = 8 if y == 322 else 5
            d.line([x, q - h, x, q + h], fill=o); d.line([x, q - h + 2, x, q + h - 2], fill=c); d.line([x, q - h + 2, x, q - h + 3], fill=c2)
    # vello con foliculo
    for x0, inc in ((52, -.22), (236, .2), (96, -.1)):
        pts = [(x0 + (270 - y) * inc * .5 + (0 if y > SUP else (SUP - y) * inc * 1.4), y) for y in range(118, 272, 3)]
        d.line([p for p in pts if p[1] >= SUP], fill=(150, 48, 76), width=9); d.line([p for p in pts if p[1] >= SUP], fill=(240, 164, 158), width=6)
        d.ellipse([x0 - 8, 262, x0 + 8, 280], fill=(150, 48, 76)); d.ellipse([x0 - 6, 264, x0 + 6, 278], fill=(240, 164, 158)); d.ellipse([x0 - 4, 268, x0 + 4, 277], fill=(84, 44, 46))
        d.line(pts, fill=(48, 26, 32), width=4); d.line([(p[0] - 1, p[1]) for p in pts], fill=(112, 66, 58), width=1)
    # glandula sudoripara
    pts = [(ducto(y), y) for y in range(SUP, 268, 2)]
    cx, cy = COIL
    ov = [(cx + (23 - abs(q - 7.8) * .8) * math.sin(q), 266 + q * 2.75) for q in np.linspace(0, 5 * math.pi, 120)]
    d.line(pts, fill=(70, 40, 96), width=11, joint="curve"); d.line(pts, fill=(150, 126, 206), width=8, joint="curve")
    d.line([(p[0] - 1, p[1] - 1) for p in pts], fill=(196, 180, 240), width=3)
    for (x, y) in ov: d.ellipse([x - 6, y - 5, x + 6, y + 5], fill=(70, 40, 96))
    for k, (x, y) in enumerate(ov):
        d.arc([x - 5, y - 4, x + 5, y + 5], 20, 160, fill=(96, 66, 140)); d.ellipse([x - 4, y - 4, x + 4, y + 2], fill=(150, 126, 206)); d.line([x - 2, y - 3, x + 1, y - 3], fill=(206, 192, 246))
    return im

@lru_cache(None)
def bicho(k, triste=False):
    l = lay(22, 18); d = ImageDraw.Draw(l); c, h = (((160, 74, 190), (208, 130, 226)), ((92, 146, 60), (150, 196, 92)), ((206, 96, 60), (246, 154, 96)))[k]
    d.rounded_rectangle([3, 4, 18, 14], 5, fill=c); d.line([6, 5, 14, 5], fill=h)
    for x in (4, 9, 14): d.line([x, 15, x, 16], fill=c)
    for x in (7, 13):
        if triste: d.line([x, 9, x + 2, 9], fill=CONT)
        else: d.rectangle([x, 7, x + 2, 9], fill=BLANCO); d.point((x + 1, 8), fill=(0, 0, 0))
    d.line([9, 12, 12, 12], fill=CONT)
    if not triste: d.line([6, 6, 8, 6], fill=CONT); d.line([13, 6, 15, 6], fill=CONT)
    return contorno(l)

def deforma(im, t, amp=2.0):
    a = np.array(im); h, w = a.shape[:2]; x = np.arange(w)
    o = np.round(ola(x) + amp * np.sin(x * .03 + t * 2)).astype(int)
    f = np.clip(np.arange(h)[:, None] - o[None], 0, h - 1)
    return Image.fromarray(a[f, x[None]]), lambda px, py: (px, py + ola(px) + amp * math.sin(px * .03 + t * 2))

def sangre(d, t):
    for i in range(22):
        x = (i * 14.3 + t * 46) % (MW + 20) - 10; y = 322 + 3 * math.sin(x * .045) + (i % 3 - 1) * 3
        d.ellipse([x - 3, y - 2, x + 3, y + 2], fill=(146, 14, 40)); d.line([x - 1, y, x + 1, y], fill=(232, 90, 96))

def piel(t, alivio=False):
    im = piel_base().copy(); d = ImageDraw.Draw(im); sangre(d, t)
    # sudor que sube
    for i in range(9):
        a = (t * .42 + i / 9) % 1; y = 282 - a * 134; x = ducto(y)
        if not alivio and t < a * 1.4: continue
        d.ellipse([x - 3, y - 3, x + 2, y + 3], fill=(58, 146, 206)); d.ellipse([x - 2, y - 2, x + 1, y + 2], fill=(140, 218, 246)); d.point((x - 1, y - 1), fill=BLANCO)
    g = cl(t / 1.8) if not alivio else 1
    d.chord([150 - 13 * g, SUP - 7 * g, 150 + 13 * g, SUP + 7 * g], 180, 360, fill=(58, 146, 206)); d.chord([150 - 11 * g, SUP - 5 * g, 150 + 11 * g, SUP + 5 * g], 180, 360, fill=(140, 218, 246))
    # bacterias
    lleg = 1 if alivio else sale((t - 1.8) / 1.3)
    for i, (x, k) in enumerate(((104, 0), (126, 1), (172, 2), (194, 0), (216, 1), (82, 2))):
        if lleg <= 0: break
        lado = -1 if x < 150 else 1; px = x + lado * (1 - lleg) * 120; calma = alivio and t > 2.4
        pega(im, bicho(k, calma), px - 11, SUP - 15 - (0 if calma else abs(math.sin(t * 6 + i)) * 4))
    # olor
    fuerza = sale((t - 4.15) / .9) if not alivio else 1 - ease((t - 2.2) / 1.7)
    for i in range(22):
        a = (t * .32 + i * .618) % 1; x = 70 + (i * 53) % 165 + math.sin(a * 8 + i) * 7; y = SUP - 16 - a * 50; r = (2 + a * 6) * cl((1 - a) * 4)
        if fuerza > .02 and i / 22 < fuerza: nube(d, x, y, r * (.5 + fuerza / 2))
        elif alivio and t > 2.3: chispa(d, x, y, a * 2 + i * .17, TEAL_C if i % 3 else BLANCO)
    # activos que llegan por la sangre
    if alivio:
        for i in range(26):
            s = t * 95 - i * 13
            if s < 0: continue
            if s < 150: x, y = s, 322 + 3 * math.sin(s * .045)
            elif s < 184: x, y = 150 + 9 * math.sin(s * .2 + i), 322 - (s - 150)
            elif s < 322: y = 288 - (s - 184); x = ducto(y)
            else: x = 150 + (s - 322) * .9 * math.cos(i * 2.4); y = SUP - 6 - (s - 322) * (.55 + .3 * (i % 3)); 
            if y > 62 and s < 440: activo(d, x, y)
    im, w = deforma(im, t)
    if not alivio:
        z = 1 + .5 * ease((t - 1.9) / .8) - .38 * ease((t - 4.1) / .8); cy = 206 - 20 * ease((t - 1.9) / .8)
    else: z = 1 + .15 * ease((t - 1.7) / .9); cy = 192 - 25 * ease((t - 1.7) / .9)
    v, p = camara(im, 150, cy, z); pt = lambda x, y: p(*w(x, y))
    if not alivio:
        if 0 < t < .9: hud(v, ">", "LENTO")
        if .3 < t < 2.0: rotulo(v, 16, 56, "SUDOR", "CASI NO HUELE", pt(150, SUP - 6), (t - .3) / .7)
        if 2.4 < t < 4.2: rotulo(v, 92, 56, "BACTERIAS", "LO TRANSFORMAN", pt(172, SUP - 15), (t - 2.4) / .7)
        if t > 4.6: rotulo(v, 16, 52, "MAL OLOR", "EMPIEZA AQUÍ", None, (t - 4.6) / .6)
    else:
        if t < 1.6: hud(v, ">>", "CADA DÍA")
        if .3 < t < 2.2: rotulo(v, 16, 56, "DEOS ACTÚA", "DESDE ADENTRO", pt(ducto(230), 230), (t - .3) / .7)
        if t > 2.5: rotulo(v, 16, 52, "AYUDA A", "NEUTRALIZAR EL OLOR", None, (t - 2.5) / .7)
    return v

# ---------------------------------------------------------------- frasco
def esc_frasco(t):
    im = Image.new("RGB", (W, H), (12, 62, 72)); d = ImageDraw.Draw(im); cx, cy = 108, 214
    for k in range(16):
        a = k * math.pi / 8 + t * .35
        d.polygon([(cx, cy), (cx + 420 * math.cos(a), cy + 420 * math.sin(a)), (cx + 420 * math.cos(a + .2), cy + 420 * math.sin(a + .2))], fill=(16, 82, 90))
    for r, c in ((104, (20, 104, 108)), (86, (30, 134, 132))):
        rr = r + 3 * math.sin(t * 4); d.ellipse([cx - rr, cy - rr, cx + rr, cy + rr], fill=c)
    for i in range(16):
        a = (t * .3 + i * .618) % 1; chispa(d, 14 + (i * 47) % 190, 340 - a * 270, a * 3 + i * .2, TEAL_C)
    f = frasco(100); e = rebote(t / .55); y = 112 + (1 - e) * 300 + 2 * math.sin(t * 4)
    x = 58 - 22 * ease((t - 1.0) / .4)
    pega(im, f, x, y)
    if t > 1.15:
        q = cl((t - 1.15) / .5); px = 86 + 82 * sale(q) ; py = 112 - 34 * math.sin(q * math.pi) + 96 * q
        ang = R(t * 200) // 15 * 15 % 360 if q < 1 else R((25 + 8 * math.sin(t * 4)) / 5) * 5
        c = capsula(38, 15, ang); fin = 0
        if t > 2.75: py -= (t - 2.75) * 30; 
        pega(im, c, px - c.width / 2 + 6, py - c.height / 2)
        if t > 1.7: chispa(d, 188, 192, t * 1.5, BLANCO)
    centrado(im, 48, "DEOS", TEAL_C, 3)
    if t > .5: centrado(im, 80, "DESODORANTE INTERNO", BLANCO)
    if t > 1.7: texto(im, 146, 236, "1 CÁPSULA"[:R((t - 1.7) * 25)], BLANCO); texto(im, 152, 249, "AL DÍA"[:max(0, R((t - 2.0) * 25))], AMAR)
    return im

# ---------------------------------------------------------------- recorrido interno
def esofago(t):
    yy, xx = np.mgrid[0:H, 0:W]; s = t * 330; Y = yy + s
    c = 108 + 9 * np.sin(Y * .012); capy = 176 + 20 * math.sin(t * 3)
    onda = 8 * np.exp(-((yy - capy) / 26.) ** 2) - 9 * np.exp(-((yy - capy + 58) / 24.) ** 2); r = 32 + 3 * np.sin(Y * .16) + onda; q = np.abs(xx - c)
    a = np.zeros((H, W, 3), np.uint8); a[:] = (74, 18, 40)
    f = np.sin(Y * .22 + np.sin(xx * .1) * 1.5); a[f > .5] = (98, 26, 50); a[f < -.8] = (56, 12, 34)
    a[q < r + 26] = (164, 50, 74); a[(q < r + 26) & (np.sin(Y * .3) > .3)] = (190, 68, 88); a[q < r + 13] = (232, 122, 130); a[(q < r + 13) & (np.sin(Y * .16) > .55)] = (250, 164, 160)
    a[q < r + 2] = (120, 30, 58); a[q < r] = (58, 14, 38); a[(q < r) & (np.sin(Y * .16) > .7)] = (82, 22, 48)
    im = Image.fromarray(a); d = ImageDraw.Draw(im)
    for k in range(7):
        y = (k * 67 - s * .6) % (H + 40) - 20; x = 108 + 20 * math.sin(k * 2.2); d.line([x, y, x, y + 18], fill=(136, 48, 74))
    k = capsula(38, 16, R((90 + 14 * math.sin(t * 8)) / 5) * 5); pega(im, k, 108 + 9 * math.sin((capy + s) * .012) - k.width / 2, capy - k.height / 2)
    hud(im, ">>"); rotulo(im, 16, 56, "RECORRIDO", "POR EL CUERPO", None, t / .5, True)
    return im

@lru_cache(None)
def est_base():
    yy, xx = np.mgrid[0:H, 0:W]; a = np.zeros((H, W, 3), np.uint8); a[:] = (74, 18, 40)
    a[np.sin(yy * .2 + 2 * np.sin(xx * .05)) > .5] = (96, 26, 50)
    an = np.arctan2(yy - 235, xx - 108); q = np.hypot((xx - 108) / 92., (yy - 235) / 118.) + .035 * np.sin(an * 14)
    tubo = np.abs(xx - 108 - 3 * np.sin(yy * .1)); m = lambda e, w: (q < e) | ((tubo < w) & (yy < 180))
    a[m(1.12, 40)] = (150, 42, 68); a[m(1.06, 34)] = (226, 112, 122); a[m(1.06, 34) & (np.sin(an * 14 + q * 20) > .5)] = (248, 156, 152); a[m(.96, 24)] = (120, 30, 58); a[m(.93, 21)] = (66, 16, 42)
    f = np.sin(xx * .16 + 2 * np.sin(yy * .05)) ; a[(q < .93) & (f > .75)] = (92, 26, 54)
    return a, q < .93

def estomago(t):
    a, den = est_base(); a = a.copy(); yy, xx = np.mgrid[0:H, 0:W]
    niv = 252 + 3 * np.sin(xx * .09 + t * 5) + 2 * np.sin(xx * .05 - t * 4) - 9 * math.exp(-max(0, t - .55) * 5) * (t > .55) * np.cos((xx - 108) * .12)
    liq = den & (yy > niv); a[liq] = (206, 176, 58); a[liq & (yy < niv + 3)] = (250, 234, 140); a[liq & (np.sin(xx * .11 + yy * .23 + t * 3) > .86)] = (228, 200, 84); a[liq & (yy > 312)] = (170, 136, 42)
    mez = cl((t - 1.4) / 1.6); a[liq & (np.sin(xx * .21 + 2 * np.sin(yy * .08 + t * 2)) > 1.9 - 1.9 * mez)] = (74, 182, 142)
    im = Image.fromarray(a); d = ImageDraw.Draw(im)
    for i in range(12):
        b = (t * .7 + i * .37) % 1; x = 46 + (i * 41) % 126; y = 318 - b * 62; r = 1 + i % 3; d.ellipse([x - r, y - r, x + r, y + r], outline=(252, 238, 160))
    caida = cl(t / .55); y = 60 + 200 * caida ** 2 if t < .55 else 264 + 5 * math.sin(t * 3); ab = R(cl((t - 1.2) / .9) * 13)
    if .55 < t < 1.0:
        q = (t - .55) / .45
        for i in range(9): x = 108 + (i - 4) * 13 * q; yy2 = 250 - 46 * math.sin(q * math.pi) * (1 - abs(i - 4) / 6); d.ellipse([x - 2, yy2 - 2, x + 2, yy2 + 2], fill=(250, 234, 140))
    if t > 1.25:
        for i in range(30):
            q = t - 1.25 - i * .035
            if q > 0: ds = 62 * sale(q / 1.4); activo(d, 108 + ds * math.cos(i * 2.4) + 3 * math.sin(t * 4 + i), 270 + ds * .62 * math.sin(i * 2.4) + 3 * math.cos(t * 3 + i))
    if t < 2.6:
        c = capsula(46, 19, R(((70 if t < .55 else 15) + 8 * math.sin(t * 4)) / 5) * 5, ab); pega(im, c, 108 - c.width / 2, y - c.height / 2)
    if .9 < t: rotulo(im, 16, 56, "ESTÓMAGO", "LA CÁPSULA SE ABRE", (104, 250) if t < 2.4 else None, (t - .9) / .7, True)
    return im

def intestino(t):
    yy, xx = np.mgrid[0:H, 0:W]; a = np.zeros((H, W, 3), np.uint8); a[:] = (54, 14, 40)
    a[np.sin(yy * .1 + 2 * np.sin(xx * .04 + t)) > .8] = (70, 20, 48); im = Image.fromarray(a); d = ImageDraw.Draw(im)
    def vello(x0, alto, cs, vaso):
        top = 326 - alto
        def cx(y): return x0 + 6 * math.sin(t * 2 + x0 * .05) * (max(0, 326 - y) / alto) ** 1.4
        for rr, c in ((17, cs[0]), (15, cs[1])):
            for y in range(top, 340):
                h = rr if y > top + 16 else math.sqrt(max(0, 1 - ((top + 16 - y) / 17.) ** 2)) * rr
                d.line([cx(y) - h, y, cx(y) + h, y], fill=c)
        for y in range(top + 8, 334): d.line([cx(y) - 13, y, cx(y) - 10, y], fill=cs[2])
        for y in range(top + 12, 334, 9):
            for s in (-1, 1): d.rectangle([cx(y) + s * 11 - 1, y, cx(y) + s * 11 + 1, y + 2], fill=cs[3])
        if vaso:
            for s, c in ((-1, (206, 34, 54)), (1, (52, 116, 150))): d.line([(cx(y) + s * 4, y) for y in range(top + 14, 340, 3)], fill=c, width=3)
            d.arc([cx(top + 14) - 5, top + 9, cx(top + 14) + 5, top + 20], 180, 360, fill=(206, 34, 54), width=3)
        return cx, top
    for i in range(7): vello(i * 38 - 4, 112, ((60, 14, 42), (124, 44, 72), (142, 56, 84), (92, 26, 58)), False)
    V = [vello(20 + i * 44, 128 + (i * 17) % 26, ((92, 22, 54), (236, 124, 130), (252, 172, 164), (168, 52, 88)), True) for i in range(5)]
    d.rectangle([0, 326, W, H], fill=(196, 74, 100)); d.rectangle([0, 326, W, 328], fill=(250, 196, 176))
    d.rectangle([0, 340, W, 366], fill=(112, 12, 38)); d.rectangle([0, 342, W, 364], fill=(206, 34, 54)); d.rectangle([0, 342, W, 344], fill=(240, 84, 90))
    for i in range(18):
        x = (i * 13 + t * 60) % 236 - 10; y = 353 + (i % 3 - 1) * 6; d.ellipse([x - 4, y - 3, x + 4, y + 3], fill=(146, 14, 40)); d.line([x - 1, y, x + 1, y], fill=(232, 90, 96))
    for i in range(44):
        q = t * 1.0 + .5 - i * .075
        if q < 0: continue
        cx, top = V[i % 5]; xe = 20 + (i % 5) * 44
        if q < 1.1: k = ease(q / 1.1); x = xe + (math.sin(i * 1.7) * 60) * (1 - k) + 4 * math.sin(t * 4 + i); y = 118 + (top + 16 - 118) * k
        elif q < 1.9: y = top + 16 + (352 - top - 16) * (q - 1.1) / .8; x = cx(min(y, 326)) - 4
        else: x = xe + (q - 1.9) * 80; y = 353 + 5 * math.sin(i)
        if x < W + 4: activo(d, x, y)
    rotulo(im, 16, 56, "INTESTINO", "ABSORBE Y REPARTE", V[1][0](200) and (V[1][0](190), V[1][1] + 6), (t - .3) / .7)
    return im

# ---------------------------------------------------------------- final y rebobinado
def glitch(im, t, k):
    a = np.array(im); r = np.random.default_rng(int(t * 30))
    for _ in range(int(9 * k)):
        y = int(r.integers(0, H - 20)); h = int(r.integers(3, 22)); a[y:y + h] = np.roll(a[y:y + h], int(r.integers(-40, 40) * k), axis=1)
    y = int(H * (1 - (t * 2.2) % 1)); f = a[max(0, y - 14):y]; f[:] = np.where(r.random(f.shape[:2])[..., None] < .5, 230, f)
    a[::3] = (a[::3] * .72).astype(np.uint8); return Image.fromarray(a)

def rebobina(t):
    u = t / 1.2
    if u < .62:
        k = ease(u / .62); v, _ = camara(metro(3.2 - t * 3.2), 108 + (AXILA[0] - 108) * k, 192 + (AXILA[1] + 4 - 192) * k, 1 + 7 * k * k)
    else: v = piel(0.0)
    v = glitch(v, t, 1 - .6 * u); hud(v, "<<", "REW"); return v

def final(t):
    if t > 4.0: v = glitch(metro(0.0), t, 1); hud(v, "<<", "REW"); return v
    im = metro(t + 20, False)
    if t > 1.5:
        e = rebote((t - 1.5) / .5); f = frasco(82); fx = 67; y = 384 - 206 * e
        d = ImageDraw.Draw(im)
        for r, c in ((74, TEAL_O), (68, TEAL), (60, (92, 220, 204))):
            q = r * cl(e); d.ellipse([108 - q, 265 - q, 108 + q, 265 + q], fill=c)
        pega(im, f, fx, y)
        for i in range(8): chispa(d, 108 + 66 * math.cos(i * .785 + t), 265 + 66 * math.sin(i * .785 + t), t * 2 + i * .3, BLANCO)
    centrado(im, 44, "FRESCURA"[:R(t * 20)], BLANCO, 2); centrado(im, 68, "DESDE ADENTRO"[:max(0, R((t - .4) * 24))], TEAL_C, 2)
    if t > 2.0:
        d = ImageDraw.Draw(im); d.rounded_rectangle([44, 356, 172, 370], 4, fill=NOCHE); centrado(im, 360, "SUPLEMENTO DIETARIO", BLANCO)
    return im

def esc_metro(t):
    im = metro(t)
    centrado(im, 44, "¿POR QUÉ HUELE"[:R(3 + t * 26)], BLANCO, 2); centrado(im, 68, "EL SUDOR?"[:max(0, R((t - .45) * 24))], VERDE_C, 2)
    return im

ESC = [("metro", esc_metro), ("rew", rebobina), ("piel", piel), ("frasco", esc_frasco), ("esofago", esofago), ("estomago", estomago),
       ("intestino", intestino), ("alivio", lambda t: piel(t, True)), ("final", final)]

def cuadro(t):
    n, f = [e for e in ESC if CORTES[e[0]] <= t + 1e-6][-1]; tl = t - CORTES[n]; im = f(max(0, tl))
    if n in ("frasco", "esofago", "estomago", "intestino", "alivio", "final") and tl < .1: im = Image.blend(im, Image.new("RGB", (W, H), BLANCO), .75 * (1 - tl / .1))
    return im

def bruto(i): return cuadro(i / FPS).tobytes()

if __name__ == "__main__":
    if sys.argv[1:2] == ["stills"]:
        ts = [float(x) for x in sys.argv[3:]]; col = 5; hoja = Image.new("RGB", (col * (W * 2 + 6), -(-len(ts) // col) * (H * 2 + 6)))
        with Pool(4) as p: ims = p.map(cuadro, ts)
        for i, m in enumerate(ims): hoja.paste(m.resize((W * 2, H * 2), 0), (i % col * (W * 2 + 6), i // col * (H * 2 + 6)))
        Path(sys.argv[2]).mkdir(parents=True, exist_ok=True); hoja.save(Path(sys.argv[2]) / "hoja.png"); sys.exit()
    import comun
    wav = AQUI / "mezcla.wav"; sal = AQUI / "video.mp4"
    c = [comun.ffmpeg(), "-y", "-loglevel", "error", "-f", "rawvideo", "-pix_fmt", "rgb24", "-s", f"{W}x{H}", "-r", str(FPS), "-i", "-",
         "-i", str(wav), "-vf", "scale=1080:1920:flags=neighbor", "-c:v", "libx264", "-preset", "fast", "-crf", "16", "-pix_fmt", "yuv420p",
         "-c:a", "aac", "-b:a", "192k", "-t", str(TOTAL), "-movflags", "+faststart", str(sal)]
    p = subprocess.Popen(c, stdin=subprocess.PIPE)
    with Pool(4) as pool:
        for b in pool.imap(bruto, range(int(TOTAL * FPS)), chunksize=16): p.stdin.write(b)
    p.stdin.close(); p.wait(); print("listo", sal.name, "rc", p.returncode)
