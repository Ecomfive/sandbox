"""Para corregir un video: saca los cuadros sin textos que se guardaron la vez pasada.  python recuperar.py PROYECTO CARPETA_CUADROS
Borra despues solo los cuadros de la escena que cambies y lanza dibujar.py: repite esos y nada mas."""
import json, subprocess, sys
from pathlib import Path
from comun import ffmpeg
P, C = Path(sys.argv[1]), Path(sys.argv[2]); C.mkdir(parents=True, exist_ok=True)
if not (P / "base.mp4").exists(): sys.exit("Este proyecto no guardo cuadros (los de pixel se dibujan solos en segundos).")
subprocess.run([ffmpeg(), "-v", "error", "-y", "-i", str(P / "base.mp4"), "-start_number", "0", "-q:v", "2", str(C / "%04d.jpg")], check=True)
from PIL import Image
h = Image.open(C / "0000.jpg").height; (C / "calidad.json").write_text(json.dumps([h, 2 if h < 1920 else 1, 1])); print(len(list(C.glob("*.jpg"))), "cuadros listos")
