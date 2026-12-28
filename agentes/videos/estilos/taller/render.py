"""Fotogramas del anuncio. render.py stills CARPETA t1 t2 ... | render.py todo CARPETA   (deja CARPETA/0000.jpg...)"""
import comun, json, math, subprocess, sys, tempfile, threading, time
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path
from PIL import Image
AQUI = Path(__file__).parent; OUT = Path(sys.argv[2]) if len(sys.argv) > 2 else AQUI / "fot"
from PIL import ImageDraw, ImageFont
from guion import FPS, N, frame
def atlas():
    F = comun.fuente; im = Image.new("RGB", (4096, 2950)); im.paste(Image.open(AQUI / "frasco.png").convert("RGB"), (0, 0)); d = ImageDraw.Draw(im)
    d.text((600, 1850), "TU", font=F("ariblk", 300), fill=(255,) * 3, anchor="mm"); d.text((600, 2130), "PESO", font=F("ariblk", 330), fill=(255,) * 3, anchor="mm")
    x, y = 1400, 1700; d.rectangle([x, y, x + 1200, y + 1200], fill=(252, 249, 240)); d.rectangle([x, y, x + 1200, y + 240], fill=(110, 30, 200)); d.text((x + 600, y + 135), "MI RUTINA", font=F("ariblk", 128), fill=(255,) * 3, anchor="mm")
    for k in range(30):
        cx, cy = x + 48 + 184 * (k % 6), y + 282 + 176.4 * (k // 6); d.rectangle([cx, cy, cx + 184, cy + 176], outline=(60, 54, 74), width=5); d.text((cx + 14, cy + 6), str(k + 1), font=F("ariblk", 40), fill=(120, 112, 136))
    im.save(AQUI / "atlas.png", compress_level=1)
def main():
    OUT.mkdir(parents=True, exist_ok=True); (AQUI / 'atlas.png').exists() or atlas(); st = sys.argv[1] == "stills"
    fr = [frame(9000 + k, float(x)) for k, x in enumerate(sys.argv[3:])] if st else [frame(i, i / FPS) for i in comun.cuadros(N, OUT)]
    if st: [f.unlink() for f in OUT.glob("9*.jpg")]
    J = json.dumps(dict(res=[540, 960] if st else comun.calidad(1.5)[0], ss=1.5 if st else comun.calidad(1.5)[1], frames=fr)).encode(); fin = threading.Event(); t0 = time.time()
    class S(BaseHTTPRequestHandler):
        def log_message(self, *a): pass
        def r(self, b, t="text/plain"): self.send_response(200); self.send_header("Content-Type", t); self.send_header("Content-Length", str(len(b))); self.end_headers(); self.wfile.write(b)
        def do_GET(self):
            p = self.path.strip("/") or "index.html"
            if p == "trabajo": return self.r(J, "application/json")
            if p in ("index.html", "escena.glsl", "linea.glsl", "atlas.png"): return self.r((AQUI / p).read_bytes(), "text/html" if p[-1] == "l" and p[0] == "i" else "text/plain" if p[-1] == "l" else "image/png")
            self.send_error(404)
        def do_POST(self):
            b = self.rfile.read(int(self.headers["Content-Length"]))
            if self.path.startswith("/f/"): f = OUT / f"{int(self.path[3:]):04d}.tmp"; f.write_bytes(b); f.replace(f.with_suffix(".jpg"))
            else:
                s = b.decode(); print(f"{time.time() - t0:6.1f}s", s[:1500], flush=True)
                if s == "FIN" or s.startswith("ERR"): fin.set()
            self.r(b"ok")
    srv = ThreadingHTTPServer(("127.0.0.1", 0), S); threading.Thread(target=srv.serve_forever, daemon=True).start()
    c = comun.navegador(f"http://127.0.0.1:{srv.server_port}/")
    try: fin.wait(comun.espera(st))
    finally:
        comun.cerrar(c)
    if st:
        ims = [Image.open(f) for f in sorted(OUT.glob("9*.jpg"))]; q = -(-len(ims) // 6); h = Image.new("RGB", (6 * 400, q * 711)); [h.paste(m.resize((400, 711), Image.LANCZOS), (k % 6 * 400, k // 6 * 711)) for k, m in enumerate(ims)]; ims and h.save(OUT / "hoja.png")
if __name__ == "__main__": main()
