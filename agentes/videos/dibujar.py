"""Dibuja TODOS los cuadros con la mejor calidad que quepa en el tiempo. Lanzalo en segundo plano y usa esperar.py.
  python dibujar.py PROYECTO CARPETA_CUADROS TOTAL [MINUTOS] [3d|dibujo]
PROYECTO tiene render.py (acepta: render.py todo CARPETA). Mide la maquina con pocos cuadros y elige tamano y suavizado.
Si lo cortas, vuelve a lanzarlo igual: sigue donde iba. Para repetir un tramo borra esos cuadros y lanzalo de nuevo."""
import json, os, shutil, subprocess, sys, time
from pathlib import Path
P, C, TOTAL = Path(sys.argv[1]).resolve(), Path(sys.argv[2]).resolve(), int(sys.argv[3]); MIN = float(sys.argv[4]) if len(sys.argv) > 4 else 75; TIPO = sys.argv[5] if len(sys.argv) > 5 else "3d"
# (alto, suavizado, paso): de mejor a mas rapido. En 3d el suavizado son pasadas; en dibujo es el tamano interno.
OPC = [(1920, 3, 1), (1920, 2, 1), (1600, 2, 1), (1440, 2, 1), (1280, 2, 1), (1280, 1, 1), (960, 2, 1), (960, 1, 1)] if TIPO == "3d" else [(1920, 1.5, 1), (1920, 1, 1), (1600, 1, 1), (1920, 1, 2), (1600, 1, 2), (1440, 1, 2), (1280, 1, 2)]
def corre(carpeta, alto, aa, **env):
    return subprocess.run([sys.executable, "render.py", "todo", str(carpeta)], cwd=P, env={**os.environ, "MOTOR_RES": f"{alto * 9 // 16}x{alto}", "MOTOR_AA": str(aa), **env}).returncode
costo = lambda alto, aa: (alto * alto * 9 / 16) * (aa if TIPO == "3d" else aa * aa)
def mide():
    m = C.parent / "medida"; shutil.rmtree(m, ignore_errors=True); g = sorted({min(TOTAL - 2, int(TOTAL * f)) for f in (.04, .2, .4, .6, .8, .95)}); L = [i for a in g for i in (a, a + 1)]
    corre(m, 960, 1, CUADROS=",".join(map(str, L))); t = [(m / f"{a + 1:04d}.jpg").stat().st_mtime - (m / f"{a:04d}.jpg").stat().st_mtime for a in g if (m / f"{a + 1:04d}.jpg").exists() and (m / f"{a:04d}.jpg").exists()]
    if len(t) < len(g): sys.exit("ERR: render.py no dibujo todos los cuadros de prueba. Mira su error arriba.")
    shutil.rmtree(m, ignore_errors=True); return sum(t) / len(t)
C.mkdir(parents=True, exist_ok=True); f = C / "calidad.json"
if f.exists(): alto, aa, paso = json.loads(f.read_text())
else:
    s = mide(); est = [(costo(a, q) / costo(960, 1) * s * TOTAL / p / 60, (a, q, p)) for a, q, p in OPC]; e, (alto, aa, paso) = next((x for x in est if x[0] <= MIN), est[-1]); f.write_text(json.dumps([alto, aa, paso]))
    print(f"calidad: {alto * 9 // 16}x{alto}, suavizado {aa}, uno de cada {paso}; unos {e:.0f} minutos", flush=True)
    if e > MIN * 2: print("AVISO: la escena es muy pesada para esta maquina; simplificala antes de seguir.", flush=True)
falta = lambda: [i for i in range(0, TOTAL, paso) if not (C / f"{i:04d}.jpg").exists()]
t0 = time.time()
for intento in range(3):
    if not falta(): break
    corre(C, alto, aa, PASO=str(paso), RANGO=f"0,{TOTAL}")
if falta(): sys.exit(f"ERR: faltan {len(falta())} cuadros")
for i in range(TOTAL):
    if i % paso and not (C / f"{i:04d}.jpg").exists(): shutil.copyfile(C / f"{i - i % paso:04d}.jpg", C / f"{i:04d}.jpg")
print(f"FIN dibujo: {TOTAL} cuadros en {(time.time() - t0) / 60:.0f} min")
