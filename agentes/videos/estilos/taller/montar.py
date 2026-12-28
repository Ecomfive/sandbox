"""Rotulos, subtitulos, efectos dibujados y cierre. montar.py hoja t1 t2 ... | montar.py"""
import comun, json, math, subprocess, sys
from concurrent.futures import ThreadPoolExecutor
from pathlib import Path
from PIL import Image, ImageDraw, ImageFont
from guion import *
A = Path(__file__).parent; TI = (22, 18, 26); CR = (250, 244, 228); MO = (92, 24, 190); RO = (214, 50, 34); LI = (196, 238, 38)
F = comun.fuente
ROT = [(-1, 1.85, "DENTRO DE\nTU RODILLA", TI), (4.0, 5.5, "UNA BISAGRA", TI), (8.3, 9.55, "EL CARTÍLAGO", TI), (13.45, 14.6, "COLÁGENO", MO), (14.95, 16.95, "FIBRAS TRENZADAS", TI), (17.4, 18.45, "CON LOS AÑOS", TI), (18.65, 20.42, "MENOS", RO), (22.05, 23.6, "COLÁGENO", MO), (24.05, 24.40, "1", TI), (24.40, 24.75, "2", TI), (24.75, 25.65, "3 AL DÍA", TI), (26.05, 27.9, "CON AGUA", TI), (28.15, 29.3, "NO ES MAGIA", TI), (29.42, 31.1, "CONSTANCIA", MO), (31.45, 99, "¡PÍDELO HOY!", MO)]
def pop(x): x = lim(x); return 1 + 2.7 * (x - 1) ** 3 + 1.7 * (x - 1) ** 2
SUB = []
for a, b, x in json.loads((A / "tiempos.json").read_text(encoding="utf-8")):
    if a > 31: break
    w = x.split(); L = [len(q) + 1.5 for q in w]; tot = sum(L); t = a; g = []
    for q, l in zip(w, L): g.append((q, t, t + (b - a) * l / tot)); t = g[-1][2]
    # grupos de hasta 20 letras
    G = [[]]
    for q in g:
        if G[-1] and len(" ".join(z[0] for z in G[-1])) + len(q[0]) > 19: G.append([])
        G[-1].append(q)
    if len(G) > 1 and len(G[-1]) == 1 and len(G[-1][0][0]) < 7: G[-1].insert(0, G[-2].pop())
    for k, z in enumerate(G): SUB.append((z[0][1], G[k + 1][0][1] if k + 1 < len(G) else b + .12, z))
def sub(im, d, t):
    for a, b, z in SUB:
        if a <= t < b:
            f = F("ariblk", 62); an = [d.textlength(q[0], font=f) for q in z]; x = 540 - (sum(an) + 20 * (len(z) - 1)) / 2
            for q, w in zip(z, an): d.text((x, 1430), q[0], font=f, fill=(255, 214, 40) if q[1] <= t < q[2] else (255, 255, 255), stroke_width=9, stroke_fill=TI, anchor="lm"); x += w + 20
def polvo(d, t, g, p, r0, n=8, tam=1.):
    u = (t - g) / .55
    if 0 <= u < 1:
        x0, y0, z = pro(t, p)
        for k in range(n):
            l = -1 if k % 2 else 1; j = k // 2; r = z * .11 * tam * (1 - u) ** .8 * (1 - .18 * j); x = x0 + l * z * (r0 + .10 * j + .32 * (1 - (1 - u) ** 3)); y = y0 - z * (.05 + .07 * (j % 2) + .12 * u * j / 2)
            if r > 3: d.ellipse([x - r, y - r, x + r, y + r], fill=(250, 248, 242), outline=TI, width=6)
def rayos(d, t, g, x, y, r0, col=RO, n=10, dur=.35, a0=0, arco=360):
    u = (t - g) / dur
    if 0 <= u < 1:
        for k in range(n):
            a = math.radians(a0 + arco * k / n); p = r0 * (1 + .9 * u); q = p + r0 * (.55 + .25 * (k % 2)) * (1 - u); d.line([(x + p * math.cos(a), y + p * math.sin(a)), (x + q * math.cos(a), y + q * math.sin(a))], fill=col, width=13)
def flecha(im, x, y, h, col):
    d = ImageDraw.Draw(im); w = 30; P = [(x - w, y - h), (x + w, y - h), (x + w, y - 74), (x + 74, y - 74), (x, y), (x - 74, y - 74), (x - w, y - 74)]; d.polygon(P, fill=col); d.line(P + [P[0], P[1]], fill=TI, width=8, joint="curve")
def tarjeta(im, x, y, w, t, g, arr, ab, ico):
    e = pop((t - g) / .25)
    if t < g: return
    m = Image.new("RGBA", (w + 20, 190), (0, 0, 0, 0)); d = ImageDraw.Draw(m); d.rounded_rectangle([10, 10, w + 8, 178], 26, fill=(255, 255, 255), outline=TI, width=8); cx, cy = 88, 94; d.ellipse([cx - 52, cy - 52, cx + 52, cy + 52], fill=MO)
    if ico: d.rectangle([cx - 34, cy - 20, cx + 8, cy + 14], fill=(255,) * 3); d.polygon([(cx + 11, cy - 8), (cx + 26, cy - 8), (cx + 36, cy + 4), (cx + 36, cy + 14), (cx + 11, cy + 14)], fill=(255,) * 3); [d.ellipse([q - 9, cy + 7, q + 9, cy + 25], fill=(255,) * 3, outline=MO, width=4) for q in (cx - 18, cx + 21)]
    else: d.rounded_rectangle([cx - 36, cy - 22, cx + 36, cy + 22], 6, fill=(255,) * 3); d.ellipse([cx - 12, cy - 12, cx + 12, cy + 12], fill=MO); [d.ellipse([q - 4, cy - 4, q + 4, cy + 4], fill=MO) for q in (cx - 25, cx + 25)]
    d.text((156, 66), arr, font=F("ariblk", 36), fill=TI, anchor="lm"); f = 56
    while d.textlength(ab, font=F("ariblk", f)) > w - 182: f -= 1
    d.text((156, 118), ab, font=F("ariblk", f), fill=MO, anchor="lm"); m = m.resize((max(1, int(m.width * e)), max(1, int(m.height * e))), Image.LANCZOS); im.paste(m, (x - m.width // 2, y - m.height // 2), m)
CUADROS = A / "fot"
def uno(i, t=None, f=None):
    t = i / FPS; im = Image.open(f or CUADROS / f"{i:04d}.jpg").convert("RGB"); im = im if im.width == 1080 else im.resize((1080, 1920), Image.LANCZOS); d = ImageDraw.Draw(im)
    if .15 < t < 1.9 and int(t * 8) % 2 == 0: x, y, z = pro(t, (-.25, 2.35, 0)); rayos(d, t, t - .08, x, y, z * .52, n=5, a0=145, arco=95)
    polvo(d, t, 2.10, (-1.30, 0, 1.4), .55); polvo(d, t, 4.0, (-1.45, 0, 1.0), .42); polvo(d, t, 17.45, (-1.62, 0, 1.2), .45); polvo(d, t, 20.95, (0, 0, .4), .5, 10, 1.1); polvo(d, t, 28.35, (-1.95, 0, 0), .8); polvo(d, t, 32.35, (-1.35, 0, .1), .35, 6)
    x, y, z = pro(t, (0, 4.62, 0)); polvo(d, t, 10.10, (0, 4.62, .3), .42)
    if 10.35 < t < 12.15:
        for l in (-1, 1):
            q = pro(t, (0, 3.35, 0)); b = 26 * abs(math.sin((t - 10.95) * math.pi / .4)) if t > 10.95 else 0; flecha(im, q[0] + l * 285 - 6, q[1] + 60 + b, 190 * pop((t - 10.35) / .2) + 80, RO)
    for g in ROTURAS: x, y, z = pro(t, (0, 2.55, 0)); rayos(d, t, g, x, y, z * .42, n=12)
    for g, p in zip(CAPS, ((1.38, .2, .5), (1.70, .2, .62), (1.60, .2, .24))): x, y, z = pro(t, p); rayos(d, t, g, x, y, z * .30, col=TI, n=8, dur=.25)
    u = (t - 26.05) / .5
    if 0 < u < 1:  # gotas
        x, y, z = pro(t, (2.28, 1.45, -.45))
        for k in range(5): a = math.radians(-150 + 30 * k); q = z * (.9 * u); X = x + q * math.cos(a) * .8; Y = y + q * math.sin(a) + z * 1.1 * u * u; r = z * .05 * (1 - u * .5); d.ellipse([X - r, Y - r * 1.25, X + r, Y + r * 1.25], fill=(132, 200, 238), outline=TI, width=6)
    # cortina verde limon entre cartilago y cuerda
    x, y, z = pro(min(t, 12.5), (-.1, 2.42, .3))
    if 12.28 <= t < CORTE1: r = 1500 * sua((t - 12.28) / .27) ** 1.0 + 20; d.ellipse([x - r, y - r, x + r, y + r], fill=LI, outline=TI, width=14)
    if CORTE1 <= t < CORTE1 + .34:
        r = 1500 * sua((t - CORTE1) / .34); m = Image.new("L", (540, 960), 255); ImageDraw.Draw(m).ellipse([270 - r / 2, 480 - r / 2, 270 + r / 2, 480 + r / 2], fill=0); im.paste(Image.new("RGB", im.size, LI), (0, 0), m.resize(im.size)); d = ImageDraw.Draw(im); r > 6 and d.ellipse([540 - r, 960 - r, 540 + r, 960 + r], outline=TI, width=14)
    for a, b, s, c in ROT:
        if a <= t < b:
            e = pop((t - a) / .22) if t < b - .12 else max(.02, (b - t) / .12); f = 112 if len(s) > 2 else 170; L = s.split("\n")
            while max(d.textlength(q, font=F("ariblk", f)) for q in L) > 940: f -= 2
            w = max(d.textlength(q, font=F("ariblk", f)) for q in L); al = int(f * 1.08); m = Image.new("RGBA", (int(w) + 60, al * len(L) + 70), (0, 0, 0, 0)); q = ImageDraw.Draw(m)
            for pa in (0, 1):
                for k, s1 in enumerate(L): q.text((m.width / 2, 35 + al * (k + .5)), s1, font=F("ariblk", f), fill=c, stroke_width=0 if pa else 14, stroke_fill=CR, anchor="mm")
            m = m.resize((max(1, int(m.width * e)), max(1, int(m.height * e))), Image.LANCZOS); im.paste(m, (540 - m.width // 2, 235 + (al * (len(L) - 1)) // 2 - m.height // 2), m)
    if t < 31.2: sub(im, d, t)
    else:
        tarjeta(im, 285, 1262, 470, t, 32.85, "Envío", "GRATIS", 1); tarjeta(im, 795, 1262, 470, t, 34.75, "Pagas al", "RECIBIR", 0)
        if t > 36.0:
            e = pop((t - 36.0) / .25) * (1 + .025 * math.sin((t - 36.2) * 9)); w, h = 330 * e, 68 * e; d.rounded_rectangle([540 - w, 1440 - h, 540 + w, 1440 + h], h, fill=(255, 210, 30), outline=TI, width=9)
            if e > .5: d.text((515, 1438), "Pídelo aquí", font=F("ariblk", int(58 * min(e, 1.05))), fill=TI, anchor="mm"); x = 540 + w - 82; d.line([(x - 22, 1440), (x + 24, 1440)], fill=TI, width=10); d.line([(x + 4, 1418), (x + 25, 1440), (x + 4, 1462)], fill=TI, width=10, joint="curve")
        d.text((540, 1555), "Suplemento alimenticio. No es un medicamento.", font=F("arialbd", 32), fill=(255,) * 3, stroke_width=4, stroke_fill=TI, anchor="mm")
    return im
def main():
    global CUADROS; CUADROS = Path(sys.argv[1])
    if sys.argv[3:4] == ["stills"]:
        ts = [float(x) for x in sys.argv[5:]]; n = 8; h = Image.new("RGB", (n * 300, -(-len(ts) // n) * 533))
        for k, t in enumerate(ts): f = CUADROS / f"{9000 + k:04d}.jpg"; h.paste(uno(round(t * FPS), f=f if f.exists() else None).resize((300, 533), Image.LANCZOS), (k % n * 300, k // n * 533))
        return h.save(sys.argv[4])
    p = subprocess.Popen([comun.ffmpeg(), "-v", "error", "-y", "-f", "rawvideo", "-pix_fmt", "rgb24", "-s", "1080x1920", "-r", "30", "-i", "-", "-i", sys.argv[2], "-c:v", "libx264", "-crf", "18", "-preset", "medium", "-pix_fmt", "yuv420p", "-c:a", "aac", "-b:a", "192k", "-af", "loudnorm=I=-14:TP=-1.5", "-ar", "48000", "-t", str(DUR), "-movflags", "+faststart", str(A / "video.mp4")], stdin=subprocess.PIPE)
    with ThreadPoolExecutor(3) as ex:
        for c in range(0, N, 30):
            for im in ex.map(uno, range(c, min(N, c + 30))): p.stdin.write(im.tobytes())
    p.stdin.close(); p.wait(); print("listo", p.returncode)
if __name__ == "__main__": main()
