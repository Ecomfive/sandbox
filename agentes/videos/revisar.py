"""Revisa el video terminado y arma una hoja para mirarlo.  python revisar.py video.mp4 CARPETA
Falla (codigo 1) si algo no se puede entregar. Mira SIEMPRE CARPETA/hoja.jpg despues."""
import json, re, subprocess, sys
from pathlib import Path
from comun import ffmpeg
v, sal = Path(sys.argv[1]), Path(sys.argv[2]); sal.mkdir(parents=True, exist_ok=True); FF = ffmpeg(); mal = []
s = subprocess.run([FF, "-hide_banner", "-i", str(v), "-vf", "blackdetect=d=0.4:pix_th=0.06,freezedetect=n=0.0008:d=2.5", "-af", "loudnorm=I=-14:TP=-1.5:print_format=json,silencedetect=n=-45dB:d=1.5", "-f", "null", "-"], capture_output=True, text=True, encoding="utf-8", errors="replace").stderr
m = re.search(r"Duration: (\d+):(\d+):([\d.]+)", s); dur = int(m[1]) * 3600 + int(m[2]) * 60 + float(m[3]) if m else 0
r = re.search(r"Video: (\w+).*?(\d{3,4})x(\d{3,4})", s); lufs = re.search(r'"input_i" : "(-?[\d.]+|-inf)"', s); mb = v.stat().st_size / 1e6
if not r or (int(r[2]), int(r[3])) != (1080, 1920) or r[1] != "h264": mal.append(f"debe ser h264 de 1080x1920 (es {r and (r[1], r[2], r[3])})")
if not 15 <= dur <= 65: mal.append(f"dura {dur:.1f} s; debe estar entre 15 y 65")
if "Audio:" not in s: mal.append("no tiene audio")
elif not lufs or lufs[1] == "-inf" or not -18 <= float(lufs[1]) <= -11: mal.append(f"volumen {lufs and lufs[1]} LUFS; debe quedar cerca de -14")
if mb > 48: mal.append(f"pesa {mb:.0f} MB; el maximo es 48")
for a in re.findall(r"black_start:([\d.]+)", s): mal.append(f"pantalla negra en {float(a):.1f} s")
for a in re.findall(r"freeze_start: ([\d.]+)", s): mal.append(f"imagen congelada desde {float(a):.1f} s")
for a in re.findall(r"silence_start: ([\d.]+)", s):
    if float(a) < dur - 1.6: mal.append(f"silencio total en {float(a):.1f} s")
n = 24; subprocess.run([FF, "-v", "error", "-y", "-i", str(v), "-vf", f"fps={n}/{max(dur, 1):.3f},scale=270:-2,tile=8x3", "-frames:v", "1", "-q:v", "3", str(sal / "hoja.jpg")])
print(json.dumps(dict(dura=round(dur, 2), lufs=lufs and lufs[1], mb=round(mb, 1), problemas=mal), ensure_ascii=False)); sys.exit(1 if mal else 0)
