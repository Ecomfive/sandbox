"""Une fotogramas 3D + textos + voz + musica cinematografica original.   montar.py FOTOGRAMAS VOZ.wav [stills DIR t...]"""
import os, subprocess, sys, wave
from functools import lru_cache
from pathlib import Path
import comun, numpy as np
from PIL import Image, ImageDraw, ImageFilter, ImageFont
AQUI = Path(__file__).parent; W, H, FPS, T, SR = 1080, 1920, 30, 41.0, 44100
CORTES = [3.0, 5.5, 9.0, 12.0, 15.5, 19.0, 21.5, 25.0, 28.5, 31.5, 35.0]
F = lambda t, n="seguisb": comun.fuente(n, t)
BL, TL, AC = (255, 255, 255), (150, 232, 255), (92, 36, 214)
TIT = [(7.6, 8.8, "El cojín", 190), (10.4, 11.8, "Colágeno", 190), (13.4, 15.3, "Cada año, menos", 190), (25.2, 28.3, "3 cápsulas al día", 190), (29.95, 31.35, "Constancia", 190)]  # palabra clave arriba
import json
GAN = os.environ.get("GANCHO", "C")
def trozos():
    """Subtitulos por grupos cortos, con el momento de cada palabra (reparto por letras y pausas)."""
    sal = []
    for a, b, t in json.loads((AQUI / os.environ.get("TIEMPOS", "tiempos.json")).read_text(encoding="utf-8")):
        if a > 34.99: continue
        ps = t.split(); pe = [len(p) + 1.5 + (4 if p[-1] in ".,:" and k < len(ps) - 1 else 0) for k, p in enumerate(ps)]; u = a; w = []
        for p, q in zip(ps, pe): d = (b - a) * q / sum(pe); w.append((u, u + d, p.replace("...", "…"))); u += d
        cl, g = [], []
        for x in w:
            g.append(x)
            if x[2][-1] in ",…:.?" : cl.append(g); g = []
        if g: cl.append(g)
        for g in cl:  # reparte cada frase en grupos parejos
            lar = lambda q: sum(len(y[2]) + 1 for y in q) - 1
            def parte(q, n): return [[q]] if n == 1 else [[q[:i]] + r for i in range(1, len(q) - n + 2) for r in parte(q[i:], n - 1)]
            n = next(n for n in range(1, len(g) + 1) if min(max(lar(q) for q in r) for r in parte(g, n)) <= 19 or n == len(g)); sal += min(parte(g, n), key=lambda r: max(lar(q) for q in r) + .1 * sum(q[-1][2] in ("un", "el", "la", "me", "de", "y") for q in r) * 30)
    return [(g[0][0], min(g[-1][1] + .45, sal[k + 1][0][0] if k + 1 < len(sal) else 99), tuple(g)) for k, g in enumerate(sal)]
@lru_cache(None)
def subt(g, act):
    f = F(88, "segoeuib"); l = Image.new("RGBA", (W, 180), (0, 0, 0, 0)); d = ImageDraw.Draw(l); es = 26; x = (W - sum(d.textlength(p, font=f) for *_, p in g) - es * (len(g) - 1)) / 2
    for k, (_, _, p) in enumerate(g):
        w = d.textlength(p, font=f)
        if k == act: d.rounded_rectangle([x - 14, 34, x + w + 14, 146], 20, fill=AC)
        d.text((x, 90), p, font=f, fill=BL, anchor="lm", stroke_width=0 if k == act else 5, stroke_fill=(10, 14, 34)); x += w + es
    return sombra(l, 10, .5)
@lru_cache(None)
def gancho():
    l = Image.new("RGBA", (W, 320), (0, 0, 0, 0)); d = ImageDraw.Draw(l)
    for k, t in enumerate(dict(A=("POR DENTRO DE UNA", "RODILLA QUE CRUJE"), B=("TODO TU PESO", "CAE SOBRE ESTO"), C=("NO COMPRES COLÁGENO", "SIN VER ESTO")).get(GAN, ("MISMA EDAD.", "DISTINTA RODILLA"))):
        f = F(74 if len(t) > 18 else 84 if len(t) > 15 else 92, "segoeuib"); w = d.textlength(t, font=f) / 2 + 34; d.rounded_rectangle([W / 2 - w, 40 + k * 116, W / 2 + w, 150 + k * 116], 18, fill=((255, 255, 255), (206, 34, 20))[k]); d.text((W / 2, 93 + k * 116), t, font=f, fill=((20, 24, 60), BL)[k], anchor="mm")
    return sombra(l, 12, .5)
def sombra(l, r=14, k=.75):
    a = l.getchannel("A").filter(ImageFilter.GaussianBlur(r)).point(lambda v: int(min(255, v * 1.6) * k)); s = Image.new("RGBA", l.size, (8, 8, 30, 0)); s.putalpha(a); s.alpha_composite(l); return s
@lru_cache(None)
def titulo(t):
    l = Image.new("RGBA", (W, 260), (0, 0, 0, 0)); d = ImageDraw.Draw(l); f = F(124 if len(t) < 12 else 112, "segoeuib"); d.text((W / 2, 130), t, font=f, fill=BL, anchor="mm"); w = d.textlength(t, font=f) / 2; d.rounded_rectangle([W / 2 - w * .34, 212, W / 2 + w * .34, 222], 5, fill=TL); return sombra(l)
def gr(w, h): return Image.new("RGBA", (w * 2, h * 2), (0, 0, 0, 0))
FU, NG = (92, 36, 214), (28, 18, 60)
@lru_cache(None)
def sello(q):
    l = gr(480, 250); d = ImageDraw.Draw(l); d.rounded_rectangle([20, 20, 940, 480], 70, fill=(255, 255, 255, 250)); d.ellipse([56, 130, 296, 370], fill=FU); b = (255, 255, 255)
    if q == 0:
        d.rounded_rectangle([92, 200, 196, 286], 8, fill=b); d.polygon([(204, 222), (236, 222), (262, 252), (262, 286), (204, 286)], fill=b); d.polygon([(214, 231), (232, 231), (248, 251), (214, 251)], fill=FU)
        for x in (130, 228): d.ellipse([x - 20, 268, x + 20, 308], fill=b, outline=FU, width=7)
    else:
        d.rounded_rectangle([94, 192, 258, 284], 12, fill=b); d.ellipse([152, 214, 200, 262], fill=FU); d.ellipse([108, 230, 124, 246], fill=FU); d.ellipse([228, 230, 244, 246], fill=FU); d.line([(120, 306), (232, 306)], fill=b, width=12)
    d.text((326, 190), ("Envío", "Pagas al")[q], font=F(96), fill=NG, anchor="lm"); d.text((324, 310), ("GRATIS", "RECIBIR")[q], font=F(136, "segoeuib"), fill=FU, anchor="lm"); return sombra(l.resize((480, 250), Image.LANCZOS), 12, .5)
@lru_cache(None)
def boton():
    l = gr(700, 200); d = ImageDraw.Draw(l); d.rounded_rectangle([50, 40, 1350, 350], 155, fill=(255, 214, 20)); d.text((640, 192), "Pídelo aquí", font=F(140, "segoeuib"), fill=(30, 14, 30), anchor="mm")
    d.line([(1120, 195), (1212, 195)], fill=(30, 14, 30), width=20); d.line([(1174, 152), (1216, 195), (1174, 238)], fill=(30, 14, 30), width=20, joint="curve"); return sombra(l.resize((700, 200), Image.LANCZOS), 14, .55)
@lru_cache(None)
def grande(t):
    l = Image.new("RGBA", (W, 260), (0, 0, 0, 0)); d = ImageDraw.Draw(l); d.text((W / 2, 130), t, font=F(150, "segoeuib"), fill=BL, anchor="mm"); return sombra(l)
@lru_cache(None)
def nota(t):
    l = Image.new("RGBA", (W, 90), (0, 0, 0, 0)); d = ImageDraw.Draw(l); d.text((W / 2, 45), t, font=F(36), fill=(238, 234, 255), anchor="mm"); return sombra(l, 8, .6)
@lru_cache(None)
def avisito(t):
    l = Image.new("RGBA", (W, 90), (0, 0, 0, 0)); d = ImageDraw.Draw(l); w = d.textlength(t, font=F(34)) / 2 + 26; d.rounded_rectangle([W / 2 - w, 16, W / 2 + w, 74], 29, fill=(10, 12, 34, 150)); d.text((W / 2, 44), t, font=F(34), fill=(236, 242, 255), anchor="mm"); return l
def salta(im, l, x, y, u):
    """Aparece con rebote alrededor de su centro."""
    if u <= 0: return
    z = 1 - np.exp(-u * 9) * np.cos(u * 15) if u < 1.2 else 1.; z = max(.05, z); op = min(1, u / .12); m = l if abs(z - 1) < .002 else l.resize((max(2, round(l.width * z)), max(2, round(l.height * z))), Image.LANCZOS)
    if op < 1: m = m.copy(); m.putalpha(m.getchannel("A").point(lambda v: int(v * op)))
    im.paste(m, (round(x - m.width / 2), round(y - m.height / 2)), m)
@lru_cache(None)
def velo():
    g = Image.fromarray((np.clip(1 - np.arange(H) / 720, 0, 1) ** 1.2 * 145).astype("uint8")[:, None].repeat(W, 1)); v = Image.new("RGBA", (W, H), (20, 8, 60, 0)); v.putalpha(g); return v
def ease(x): x = min(1, max(0, x)); return 1 - (1 - x) ** 3
def pega(im, l, y, op):
    if op <= .01: return
    if op < .99: l = l.copy(); l.putalpha(l.getchannel("A").point(lambda v: int(v * op)))
    im.paste(l, (0, round(y)), l)
SUB = None
def cuadro(fd, i):
    global SUB
    if SUB is None: SUB = trozos()
    t = i / FPS
    def ab(k):
        m = Image.open(fd / f"{k:04d}.jpg").convert("RGB"); return m if m.width == W else m.resize((W, H), Image.LANCZOS)
    im = ab(i)
    for c in CORTES:
        k = i - round(c * FPS)
        if 0 <= k < 5: im = Image.blend(ab(round(c * FPS) - 1), im, (k + 1) / 6)
    if t < 2.95: pega(im, gancho(), 190, min(1, (2.95 - t) / .15))
    for a, b, x, y0 in TIT:
        if a <= t < b: im.paste(velo(), (0, 0), velo()); salta(im, titulo(x), W / 2, y0 + 130, t - a) if t < b - .12 else pega(im, titulo(x), y0, (b - t) / .12)
    for a, b, g in SUB:
        if a - .04 <= t < b: act = max([k for k, w in enumerate(g) if w[0] <= t + .04] or [0]); z = subt(g, act); q = min(1, (t - a + .04) / .1); z = z if q >= 1 else z.resize((round(W * (.86 + .14 * q)), round(180 * (.86 + .14 * q))), Image.LANCZOS); im.paste(z, ((W - z.width) // 2, 1510 - z.height // 2), z); break
    if t < 21.5 or 31.5 <= t < 35: pega(im, avisito("Representación ilustrativa"), 1690, .9)
    if t >= 35.0:
        im.paste(velo(), (0, 0), velo()); pega(im, grande("Pídelo hoy"), 128, ease((t - 35.15) / .4) if t > 35.15 else 0); pega(im, nota("Suplemento alimenticio. No es un medicamento."), 1712, ease((t - 35.6) / .5) if t > 35.6 else 0)
        salta(im, sello(0), 292, 1265, t - 36.45); salta(im, sello(1), 788, 1265, t - 38.0)
        b = boton(); u = t - 38.9
        if u > 0: q = 1 + .035 * max(0, np.sin((u - .6) * 5.2)) * (u > .6); b = b.resize((round(b.width * q), round(b.height * q)), Image.LANCZOS); salta(im, b, W / 2, 1545, u)
    return im
def leewav(p):
    with wave.open(str(p)) as w: return np.frombuffer(w.readframes(w.getnframes()), "<i2").astype(float) / 32768
rms = lambda x: 20 * np.log10(np.sqrt(np.mean(x ** 2)) + 1e-9)
def media(x, n): c = np.cumsum(np.pad(x, (n // 2 + 1, n - n // 2 - 1))); c = np.pad(c, (0, 1), mode='edge'); return (c[n:n + len(x)] - c[:len(x)]) / n
def audio(voz, sal):
    v = leewav(voz)[:int(SR * T)]; v = np.pad(v, (0, int(SR * T) - len(v))); m = musica(); m *= .15 / np.sqrt(np.mean(m ** 2)); m = np.tanh(m * 1.2)
    q = int(.12 * SR); act = media((np.abs(v) > .02).astype(float), q) > 1e-6; g = media(act.astype(float), q * 2)
    fon = m * (.95 - .62 * g); x = fon + v * .95; x *= .87 / max(.87, np.abs(x).max()); x[:, -int(.25 * SR):] *= np.linspace(1, 0, int(.25 * SR))
    print(f"voz {rms(v[act]):.1f} dB, musica debajo {rms(fon[:, act]):.1f} dB, musica sola {rms(fon[:, ~act]):.1f} dB, pico {np.abs(x).max():.2f}")
    with wave.open(str(sal), "wb") as w: w.setnchannels(2); w.setsampwidth(2); w.setframerate(SR); w.writeframes((x.T * 32767).astype("<i2").tobytes())
def main():
    fd = Path(sys.argv[1])
    if sys.argv[3:4] == ["stills"]:
        ts = [float(x) for x in sys.argv[5:]]; h = Image.new("RGB", (5 * 380, -(-len(ts) // 5) * 676))
        for i, t in enumerate(ts): h.paste(cuadro(fd, round(t * FPS)).resize((380, 676), Image.LANCZOS), (i % 5 * 380, i // 5 * 676))
        h.save(sys.argv[4]); return
    wav = Path(sys.argv[2])
    if sys.argv[3:4] == ["audio"]: return
    from concurrent.futures import ThreadPoolExecutor
    c = [comun.ffmpeg(), "-y", "-loglevel", "error", "-f", "rawvideo", "-pix_fmt", "rgb24", "-s", f"{W}x{H}", "-r", str(FPS), "-i", "-", "-i", str(wav), "-vf", "scale=in_range=full:out_range=tv:out_color_matrix=bt709,format=yuv420p", "-color_range", "tv", "-colorspace", "bt709", "-color_primaries", "bt709", "-color_trc", "bt709", "-c:v", "libx264", "-preset", "fast", "-crf", "18", "-maxrate", "4.2M", "-bufsize", "8.4M",
         "-c:a", "aac", "-b:a", "192k", "-t", str(T), "-movflags", "+faststart", str(AQUI / os.environ.get("SALIDA", "video.mp4"))]
    p = subprocess.Popen(c, stdin=subprocess.PIPE)
    with ThreadPoolExecutor(4) as ex:
        for k in range(0, 1230, 15):
            for b in ex.map(lambda i: cuadro(fd, i).tobytes(), range(k, k + 15)): p.stdin.write(b)
    p.stdin.close(); p.wait(); print("listo rc", p.returncode)
if __name__ == "__main__": main()
