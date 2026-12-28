"""Espera a que avance un trabajo en segundo plano, sin gastar.  python esperar.py REGISTRO.log [CARPETA_DE_CUADROS TOTAL]
Vuelve a los 4 minutos como mucho, o antes si el registro dice FIN, ERR o Traceback. Llamalo de nuevo si falta."""
import sys, time
from pathlib import Path
r = Path(sys.argv[1]); t0 = time.time(); c = Path(sys.argv[2]) if len(sys.argv) > 3 else None; total = int(sys.argv[3]) if c else 0
cuantos = lambda: sum(1 for f in c.glob("*.jpg") if not f.name.startswith("9")) if c else 0
n0 = cuantos()
while time.time() - t0 < 235:
    s = r.read_text(encoding="utf-8", errors="replace")[-3000:] if r.exists() else ""
    if any(x in s for x in ("FIN", "ERR", "Traceback", "voz lista", "listo", "SHADER")) or (c and cuantos() >= total): break
    time.sleep(3)
n = cuantos(); v = (n - n0) / max(1, time.time() - t0)
if c: print(f"cuadros {n}/{total}" + (f", faltan unos {(total - n) / v / 60:.0f} min" if v > 0 and n < total else ""))
print("\n".join((r.read_text(encoding="utf-8", errors="replace") if r.exists() else "(sin registro)").splitlines()[-6:]))
