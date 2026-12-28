"""Renderiza las escenas 3D de «Misma edad, distinta rodilla» con la GPU (Chrome sin ventana + WebGL2) y guarda fotogramas.
   render.py stills DIR t1 t2 ...   |   render.py todo DIR   (se puede reanudar: salta lo ya hecho)"""
import comun, json, os, subprocess, sys, tempfile, threading, time
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path
from PIL import Image, ImageDraw, ImageFont
AQUI = Path(__file__).parent; FPS = 30; ESCENA = "escena.glsl"
#        inicio, escena, modo, desenfoque
ESC = [(0.0, 5, 6, 0), (3.0, 0, 1, .007), (5.5, 0, 2, .007), (9.0, 1, 0, .006), (12.0, 1, 1, .006), (15.5, 5, 4, 0), (19.0, 5, 5, 0), (21.5, 2, 0, .012), (25.0, 2, 1, .014), (28.5, 3, 0, .010), (31.5, 0, 3, .004), (35.0, 2, 2, .012)]
GAN = dict(B=(0.0, 0, 7, .005), X=(0.0, 0, 6, .004)); ESC[0] = GAN.get(os.environ.get('GANCHO', 'B'), ESC[0])  # otros primeros 3 segundos
def frame(i, t):
    a, s, m, d = [e for e in ESC if e[0] <= t + 1e-6][-1]; return [i, s, m, round(t - a, 4), .5 / FPS, d, 0]
def frasco():
    """Etiqueta recreada del envase real (4096 px = vuelta completa, 1490 de alto) y, debajo, los numeros del calendario."""
    W, H = 4096, 1490; im = Image.new("RGB", (W, H + 200), (246, 246, 249)); d = ImageDraw.Draw(im); c = W // 2; F = comun.fuente
    def ancho(t, f, w, y, col, alto=1.):
        """Texto estirado a un ancho exacto."""
        q = F(f, 300); b = q.getbbox(t); m = Image.new("L", (b[2] - b[0] + 8, b[3] - b[1] + 8), 0); ImageDraw.Draw(m).text((4 - b[0], 4 - b[1]), t, font=q, fill=255); m = m.resize((w, int(alto)), Image.LANCZOS); im.paste(Image.new("RGB", m.size, col), (c - w // 2, y), m)
    # escudo morado a celeste
    g = Image.new("RGB", (1, 980)); P = [(0, (58, 6, 150)), (.22, (52, 10, 140)), (.45, (22, 104, 150)), (.68, (54, 176, 220)), (1, (84, 206, 244))]
    for y in range(980):
        u = y / 979; k = max(i for i in range(4) if P[i][0] <= u); v = (u - P[k][0]) / (P[k + 1][0] - P[k][0]); g.putpixel((0, y), tuple(int(a + (b - a) * v) for a, b in zip(P[k][1], P[k + 1][1])))
    def escudo(ex): m = Image.new("L", (W, H), 0); q = ImageDraw.Draw(m); q.rectangle([0, 0, W, 150 + ex], fill=255); q.rounded_rectangle([c - 890 - ex, 0, c + 890 + ex, 960 + ex], 330, fill=255); q.polygon([(c - 1250, 150), (c - 885 - ex, 420), (c + 885 + ex, 420), (c + 1250, 150)], fill=255); return m
    im.paste(Image.new("RGB", (W, H), (44, 70, 190)), (0, 0), escudo(16)); im.paste(g.resize((W, 980)).crop((0, 0, W, 980)), (0, 0), escudo(0).crop((0, 0, W, 980)))
    d.rounded_rectangle([c - 470, -40, c + 470, 138], 34, fill=(14, 12, 18)); d.text((c, 48), "T O P L U X", font=F("ARIALNB", 78), fill=(255, 255, 255), anchor="mm"); d.text((c, 108), "N U T R I T I O N", font=F("ARIALNB", 40), fill=(255, 255, 255), anchor="mm")
    ancho("COLLAGEN", "ARIALN", 1560, 236, (255, 255, 255), 225); ancho("PEPTIDES", "bahnschrift", 1480, 520, (255, 255, 255), 125); d.text((c, 760), "Type I, II, III, V, X", font=F("ARIALN", 118), fill=(255, 255, 255), anchor="mm")
    for k, t in enumerate(("5 TYPES OF COLLAGEN", "SUPPORTS JOINTS & BONES*", "SUPPORTS SKIN, HAIR & NAILS*", "SUPPORTS RECOVERY & PERFORMANCE*")):
        y = 1070 + 62 * k; d.rectangle([c - 760, y - 17, c - 728, y + 17], outline=(40, 40, 60), width=4); d.line([(c - 754, y), (c - 744, y + 12), (c - 720, y - 20)], fill=(40, 40, 60), width=6); d.text((c - 700, y), t, font=F("ARIALNB", 54), fill=(28, 28, 40), anchor="lm")
    x, y, r = c + 470, 985, 160
    for k in range(r, 0, -1): u = k / r; d.ellipse([x - k, y - k, x + k, y + k], fill=(int(214 - 40 * abs(u - .5)), int(170 - 50 * abs(u - .55)), int(82 - 30 * u)))
    d.ellipse([x - 108, y - 108, x + 108, y + 108], outline=(120, 84, 24), width=5); d.text((x, y - 26), "1800", font=F("ARIALNB", 92), fill=(40, 26, 12), anchor="mm"); d.text((x, y + 48), "MG", font=F("ARIALNB", 60), fill=(40, 26, 12), anchor="mm")
    d.rounded_rectangle([c - 800, 1354, c + 800, 1446], 40, fill=(14, 12, 18)); d.text((c, 1400), "DIETARY SUPPLEMENT  |  90 CAPSULES", font=F("ARIALNB", 62), fill=(255, 255, 255), anchor="mm")
    for k in range(1, 40): d.line([(0, 0), (0, 0)])
    d.rectangle([0, H, W, H + 200], fill=(255, 255, 255))
    for k, t in enumerate([str(k + 1) for k in range(30)] + list("LMMJVSD")): d.text((k * 110 + 55, H + 98), t, font=F("segoeuib", 84), fill=(24, 28, 44), anchor="mm")
    im.convert("RGBA").save(AQUI / "frasco.png")
def main():
    modo, out = sys.argv[1], Path(sys.argv[2]); out.mkdir(parents=True, exist_ok=True); frasco()
    if modo == "stills": fr = [frame(i, float(t)) for i, t in enumerate(sys.argv[3:])]; res, aa = [540, 960], 2
    if modo == "nitido": modo = "stills"; fr = [frame(i, float(x)) for i, x in enumerate(sys.argv[3:])]; res, aa = [1080, 1920], 3
    elif modo == "todo": fr = [frame(i, i / FPS) for i in comun.cuadros(1230, out)]; res, aa = comun.calidad(3); aa = int(aa)
    J = json.dumps(dict(res=res, aa=aa, tiles=8 if modo == "stills" else 12, frames=fr, verb=modo == "stills")); fin = threading.Event(); t0 = time.time()
    class S(BaseHTTPRequestHandler):
        def log_message(self, *a): pass
        def r(self, b, t="text/plain"): self.send_response(200); self.send_header("Content-Type", t); self.send_header("Content-Length", str(len(b))); self.end_headers(); self.wfile.write(b)
        def do_GET(self):
            p = self.path.strip("/") or "index.html"
            if p == "trabajo": return self.r(J.encode(), "application/json")
            f = AQUI / (ESCENA if p == "escena.glsl" else p)
            if p in ("index.html", "escena.glsl", "post.glsl", "frasco.png"): return self.r(f.read_bytes(), {"l": "text/html", "g": "image/png"}.get(p[-1] if p != "x" else "", "text/plain") if not p.endswith("glsl") else "text/plain")
            self.send_error(404)
        def do_POST(self):
            b = self.rfile.read(int(self.headers["Content-Length"]))
            if self.path.startswith("/f/"): i = int(self.path[3:]); f = out / f"{i:04d}.tmp"; f.write_bytes(b); f.replace(out / f"{i:04d}.jpg")
            else:
                s = b.decode(); print(f"{time.time() - t0:6.1f}s", s[:1500], flush=True)
                if s == "FIN" or s.startswith(("ERR", "SHADER", "LINK", "sin")): fin.set()
            self.r(b"ok")
    srv = ThreadingHTTPServer(("127.0.0.1", 0), S); threading.Thread(target=srv.serve_forever, daemon=True).start()
    if True:
        c = comun.navegador(f"http://127.0.0.1:{srv.server_port}/", os.environ.get("PERFIL"))
        try: ok = fin.wait(comun.espera(modo != "todo"))
        finally:
            comun.cerrar(c)
    if modo == "stills":
        ims = [Image.open(out / f"{i:04d}.jpg") for i in range(len(fr)) if (out / f"{i:04d}.jpg").exists()]
        if ims:
            n = 5; h = Image.new("RGB", (n * 400, -(-len(ims) // n) * 711))
            for i, m in enumerate(ims): h.paste(m.resize((400, 711), Image.LANCZOS), (i % n * 400, i // n * 711))
            h.save(out / "hoja.png")
if __name__ == "__main__": main()
