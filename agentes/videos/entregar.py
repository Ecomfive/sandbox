"""Revisa y entrega.  python entregar.py PROYECTO video.mp4 tiempos.json "resumen de una linea" [CARPETA_CUADROS] [segundo_portada]
Deja en /mnt/session/outputs: video.mp4, portada.jpg, resultado.json y proyecto.tgz (para poder corregirlo despues sin repetir el dibujo)."""
import json, os, shutil, subprocess, sys, tarfile
from pathlib import Path
from comun import MOTOR, ffmpeg
P, v = Path(sys.argv[1]), Path(sys.argv[2]); tiempos = json.loads(Path(sys.argv[3]).read_text(encoding="utf-8")); resumen = sys.argv[4]; C = Path(sys.argv[5]) if len(sys.argv) > 5 and sys.argv[5] != "-" else None; seg = float(sys.argv[6]) if len(sys.argv) > 6 else .8
S = Path(os.environ.get("SALIDA_FINAL", "/mnt/session/outputs")); S.mkdir(parents=True, exist_ok=True)
r = subprocess.run([sys.executable, str(MOTOR / "revisar.py"), str(v), str(P / "revision")], capture_output=True, text=True, encoding="utf-8"); print(r.stdout, r.stderr[-800:])
if r.returncode: sys.exit("ERR: no se entrega hasta corregir los problemas de arriba.")
info = json.loads(r.stdout.strip().splitlines()[-1]); subprocess.run([ffmpeg(), "-v", "error", "-y", "-ss", f"{seg:.2f}", "-i", str(v), "-frames:v", "1", "-vf", "scale=720:-2", "-q:v", "3", str(S / "portada.jpg")], check=True)
if C and (C / "0000.jpg").exists(): subprocess.run([ffmpeg(), "-v", "error", "-y", "-framerate", "30", "-i", str(C / "%04d.jpg"), "-c:v", "libx264", "-crf", "18", "-maxrate", "7M", "-bufsize", "14M", "-preset", "fast", "-pix_fmt", "yuv420p", str(P / "base.mp4")], check=True)
FUERA = {"medida", "revision", "__pycache__", "fot", "cuadros", "video.mp4", "mezcla.wav", "atlas.png"}
def filtro(t):
    partes = set(Path(t.name).parts); return None if partes & FUERA or t.name.endswith((".pyc", ".tmp")) or not (t.isfile() or t.isdir()) else t
with tarfile.open(P.parent / "proyecto.tgz", "w:gz", compresslevel=4) as t: t.add(P, arcname="proyecto", filter=filtro)
shutil.move(str(P.parent / "proyecto.tgz"), str(S / "proyecto.tgz")); shutil.copyfile(v, S / "video.mp4.parte"); (S / "video.mp4.parte").replace(S / "video.mp4")
(S / "resultado.json").write_text(json.dumps(dict(resumen=resumen[:300], dura=info["dura"], guion=[[round(float(a), 2), round(float(b), 2), str(x)] for a, b, x in tiempos]), ensure_ascii=False), encoding="utf-8")
print("FIN entrega:", ", ".join(f"{f.name} {f.stat().st_size / 1e6:.1f} MB" for f in sorted(S.iterdir())))
