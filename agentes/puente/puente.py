"""El puente del Generador de videos con esta computadora (28 dic 2026). Solo usa Python, sin instalar nada.

  python puente.py instalar                 copia el motor y este programa a la carpeta de trabajo (repetir para actualizarlos)
  python puente.py conectar https://SITIO   crea la llave de esta computadora y dice el codigo que se pega en «Lo que sabe»
  python puente.py confirmar [ID]           dice que cuenta pego el codigo; con su ID, esta computadora trabaja solo para ella
  python puente.py ver                      si hay algo por hacer (no toma nada)
  python puente.py tomar                    toma lo siguiente y prepara su carpeta
  python puente.py ideas ARCHIVO.json       entrega las ideas del pedido tomado
  python puente.py paso "Grabando la voz"   cuenta en que va (tambien dice que sigue vivo)
  python puente.py entregar                 sube lo que dejo entregar.py y cierra el trabajo
  python puente.py fallar "motivo"          cierra el video sin entregarlo
  python puente.py fallar "motivo" CARPETA  lo mismo con unas ideas: la carpeta que dijo «tomar»

La llave se guarda en esta computadora y no se imprime nunca. Solo viaja al sitio con el que se conecto, por https."""
import hashlib, json, os, re, secrets, shutil, sys, tarfile, urllib.error, urllib.request
from pathlib import Path
from urllib.parse import urlsplit

CASA = Path(os.environ.get("PUENTE_CASA") or Path.home() / "ecomfive-videos")
LLAVE, ACTUAL = CASA / "llave.json", CASA / "actual.json"
AQUI = Path(__file__).resolve().parent
PASOS = ["Preparando", "Grabando la voz", "Creando las escenas", "Dibujando las escenas", "Poniendo música y textos", "Revisando el video"]
LOCAL = ("127.0.0.1", "localhost")
MB = 1024 * 1024

class SinDesvios(urllib.request.HTTPRedirectHandler):
    """Un desvio se llevaria la llave a otro sitio: no se sigue ninguno."""
    def redirect_request(self, *a, **k): return None
RED = urllib.request.build_opener(SinDesvios)

def salir(t): sys.exit(f"ERR: {t}")
def segura(url):
    u = urlsplit(url)
    return bool(u.hostname) and not u.username and (u.scheme == "https" or (u.scheme == "http" and u.hostname in LOCAL))
def leer(ruta): return json.loads(ruta.read_text(encoding="utf-8"))
def escribir(ruta, o):
    ruta.parent.mkdir(parents=True, exist_ok=True); t = ruta.with_suffix(".parte"); t.write_text(json.dumps(o, ensure_ascii=False, indent=1), encoding="utf-8"); t.replace(ruta)

def pedir(que, **d):
    if not LLAVE.exists(): salir("esta computadora no esta conectada. Corre primero: puente.py conectar https://SITIO")
    k = leer(LLAVE)
    if not segura(k["sitio"]): salir("la direccion guardada no es segura.")
    if que != "quien" and not k.get("cuenta"): salir("falta confirmar de quien es esta computadora. Corre primero: puente.py confirmar")
    H = {"Authorization": f"Bearer {k['llave']}", "Content-Type": "application/json", "User-Agent": "puente-videos"}
    if que != "quien": H["X-Cuenta"] = k["cuenta"]
    r = urllib.request.Request(k["sitio"] + "/api/puente-videos", data=json.dumps(dict(que=que, **d)).encode(), method="POST", headers=H)
    try:
        with RED.open(r, timeout=70) as x: return json.loads(x.read(5 * MB))
    except urllib.error.HTTPError as e:
        try: motivo = json.loads(e.read(5000)).get("error")
        except Exception: motivo = None
        salir(f"{motivo or 'el sistema respondio con un error'} ({e.code})" + (" Si pegaste el codigo de nuevo, falta: puente.py confirmar" if e.code == 401 and que != "quien" else ""))
    except (urllib.error.URLError, TimeoutError, ValueError) as e: salir(f"no se pudo hablar con el sistema: {getattr(e, 'reason', e)}")

def instalar():
    origen = AQUI.parent / "videos"
    if not (origen / "LEEME.md").exists(): salir("esto se corre desde la carpeta agentes/puente del proyecto.")
    for de, a in ((origen, CASA / "motor"), (AQUI, CASA / "puente")):
        # Se reemplaza entero, para que no queden archivos de una version anterior.
        nuevo = a.with_name(a.name + ".nuevo"); shutil.rmtree(nuevo, ignore_errors=True); shutil.copytree(de, nuevo, ignore=shutil.ignore_patterns("__pycache__")); shutil.rmtree(a, ignore_errors=True); nuevo.replace(a)
    print(f"FIN instalar: {CASA}")

def conectar(sitio):
    sitio = sitio.rstrip("/")
    if not segura(sitio) or urlsplit(sitio).path: salir("la direccion tiene que ser https://sitio, sin nada mas.")
    # Si ya hay una para ese sitio se reutiliza: pedir el codigo otra vez no desconecta nada.
    k = leer(LLAVE) if LLAVE.exists() else {}
    if k.get("sitio") != sitio:
        k = dict(sitio=sitio, llave="evp_" + secrets.token_urlsafe(32)); escribir(LLAVE, k)
        try: os.chmod(LLAVE, 0o600)
        except OSError: pass
    print("Codigo para pegar en Generador de videos > Lo que sabe > Tu computadora:\nPC-" + hashlib.sha256(k["llave"].encode()).hexdigest())

def confirmar(cual=None):
    """El codigo lo pudo pegar cualquiera que lo haya visto: aqui se decide a que cuenta se obedece."""
    cuentas = pedir("quien")["cuentas"]
    if cual is None:
        print("Esta computadora trabajaria para esta cuenta. Pregunta a la persona si es la suya:" if len(cuentas) == 1 else "OJO: varias cuentas pegaron este codigo. Pregunta a la persona cual es la suya:")
        for c in cuentas: print(f"  {c['nombre']} <{c['correo']}> en «{c['espacio']}»\n    puente.py confirmar {c['id']}")
        return
    c = next((x for x in cuentas if x["id"] == cual), None)
    if not c: salir("esa cuenta no pego el codigo de esta computadora.")
    escribir(LLAVE, dict(leer(LLAVE), cuenta=c["id"])); pedir("ver"); print(f"FIN confirmar: trabaja solo para {c['nombre']} <{c['correo']}>")

def actual():
    if not ACTUAL.exists(): salir("no hay un video tomado.")
    return leer(ACTUAL)

def pedido_de(carpeta):
    """Las ideas se reconocen por su carpeta: dos ventanas con pedidos distintos no se cruzan."""
    C = Path(carpeta).resolve(); m = re.fullmatch(r"ideas-([0-9a-f-]{36})", C.name)
    if not m or C.parent != (CASA / "trabajos").resolve(): salir("esa no es la carpeta de unas ideas tomadas.")
    return m[1]

def bajar(url, destino, maximo):
    if not segura(url): salir("un archivo venia de una direccion que no es segura.")
    with RED.open(urllib.request.Request(url, headers={"User-Agent": "puente-videos"}), timeout=300) as r, open(destino, "wb") as f:
        n = 0
        while trozo := r.read(MB):
            n += len(trozo)
            if n > maximo: salir(f"{destino.name} pesa demasiado.")
            f.write(trozo)

def traer(archivos, carpeta, nombres):
    for a in archivos:
        if a["nombre"] not in nombres: salir("el sistema mando un archivo que no se esperaba.")
        bajar(a["url"], carpeta / a["nombre"], 100 * MB)

def tomar():
    r = pedir("tomar"); que = r.get("que")
    if que in ("nada", "ocupada"): return print("Nada por hacer." if que == "nada" else "Otra ventana esta haciendo un video: no tomes nada.")
    if que == "ideas":
        C = CASA / "trabajos" / f"ideas-{r['pedidoId']}"; C.mkdir(parents=True, exist_ok=True)
        traer(r.get("archivos") or [], C, ("producto.jpg", "producto.png", "producto.webp"))
        if r.get("averiguar"): r["encargo"] = "ANTES DE ESCRIBIR: averigua que es el producto, como dice «Averiguar el producto» en puente/LEEME.md, y ponlo en «producto».\nFoto: " + (", ".join(a["nombre"] for a in r.get("archivos") or []) or "no hay") + "\nPagina: " + (r.get("link") or "no hay") + "\n\n" + r["encargo"]
        (C / "encargo.md").write_text(r["encargo"] + "\n\nEntrega un archivo ideas.json con esta forma:\n" + json.dumps(r["forma"], ensure_ascii=False, indent=1), encoding="utf-8")
        return print(f"IDEAS: {r['cuantas']} para «{r['producto']}»\nLee: {C / 'encargo.md'}\nDespues: puente.py ideas {C / 'ideas.json'}")
    if que != "video": salir("respuesta desconocida; quiza hay que correr «instalar» otra vez.")
    C = CASA / "trabajos" / r["trabajoId"]; ya = C.exists(); (C / "entrada").mkdir(parents=True, exist_ok=True); (C / "salida").mkdir(exist_ok=True)
    (C / "encargo.md").write_text(r["encargo"], encoding="utf-8")
    for nombre in ("motor", "puente"):
        if not (C / nombre).exists(): shutil.copytree(CASA / nombre, C / nombre)
    traer(r["archivos"], C / "entrada", ("producto.jpg", "producto.png", "producto.webp", "proyecto.tgz"))
    z = C / "entrada" / "proyecto.tgz"
    if z.exists() and not (C / "proyecto").exists():
        # Solo la carpeta del proyecto, sin enlaces: nada de lo que trae puede reemplazar al motor ni a este programa.
        with tarfile.open(z, "r:gz") as t: t.extractall(C, members=[m for m in t if (m.isfile() or m.isdir()) and m.name.split("/")[0] == "proyecto" and ".." not in m.name.split("/")], filter="data")
    escribir(ACTUAL, dict(id=r["trabajoId"], carpeta=str(C)))
    print(f"{'CORRECCION' if r['tipo'] == 'correccion' else 'VIDEO'} de «{r['producto']}»: {r['titulo']}\nCarpeta: {C}" + ("\nYa estaba empezado: mira que hay hecho y sigue desde ahi." if ya else "") + f"\nLee: {C / 'encargo.md'} y {C / 'puente' / 'LEEME.md'}")

def ideas(archivo):
    r = pedir("ideas", pedidoId=pedido_de(Path(archivo).resolve().parent), ideas=json.loads(Path(archivo).read_text(encoding="utf-8")))
    if not r.get("guardadas"):
        print(f"NO SE GUARDARON: faltan {r.get('faltan')}. Sirven: {r.get('sirven')}\nNo sirven (precio, promesas, muy cortas o muy largas): {r.get('rechazado')}\nCorrige el archivo completo y entrega otra vez."); sys.exit(2)
    print(f"FIN ideas: {r['guardadas']} guardadas. La persona decide cuales se hacen.")

def subir(url, ruta, tipo):
    if not segura(url): salir("la direccion de subida no es segura.")
    with open(ruta, "rb") as f:
        r = urllib.request.Request(url, data=f, method="PUT", headers={"Content-Type": tipo, "Content-Length": str(ruta.stat().st_size), "User-Agent": "puente-videos"})
        with RED.open(r, timeout=900) as x: x.read()

def entregar():
    a = actual(); S = Path(a["carpeta"]) / "salida"; F = {"video": ("video.mp4", "video/mp4", 60), "portada": ("portada.jpg", "image/jpeg", 5), "proyecto": ("proyecto.tgz", "application/gzip", 90)}
    for n in ("video.mp4", "portada.jpg", "resultado.json"):
        if not (S / n).exists(): salir(f"falta {n} en {S}. Lo deja motor/entregar.py con SALIDA_FINAL apuntando ahi.")
    urls = pedir("subir", trabajoId=a["id"])["subidas"]
    for k, (n, tipo, maximo) in F.items():
        if not (S / n).exists(): continue
        if (S / n).stat().st_size > maximo * MB:
            if k == "proyecto": print("AVISO: el proyecto pesa mas de 90 MB y no se sube: este video no se podra corregir."); continue
            salir(f"{n} pesa mas de {maximo} MB.")
        try: subir(urls[k], S / n, tipo)
        except (urllib.error.URLError, TimeoutError) as e: salir(f"no se pudo subir {n}: {getattr(e, 'reason', e)}. Vuelve a correr entregar.")
    r = pedir("entregar", trabajoId=a["id"], resultado=leer(S / "resultado.json")); ACTUAL.unlink()
    print("FIN entregar: el video quedo listo para aprobar." + ("" if r.get("conProyecto") else " Sin proyecto: no se podra corregir."))

def main():
    for s in (sys.stdout, sys.stderr): s.reconfigure(encoding="utf-8")
    o, *r = sys.argv[1:] or [""]
    if o == "instalar": instalar()
    elif o == "conectar" and len(r) == 1: conectar(r[0])
    elif o == "confirmar" and len(r) < 2: confirmar(*r)
    elif o == "ver":
        v = pedir("ver"); print(json.dumps(v)); print("HAY TRABAJO" if v["ideas"] or v["videos"] or v["sinSenal"] else "NADA")
    elif o == "tomar": tomar()
    elif o == "ideas" and len(r) == 1: ideas(r[0])
    elif o == "paso" and len(r) == 1:
        if r[0] not in PASOS: salir("los pasos son: " + ", ".join(PASOS))
        pedir("paso", trabajoId=actual()["id"], paso=r[0]); print("anotado")
    elif o == "entregar": entregar()
    elif o == "fallar" and len(r) == 2: pedir("fallar-ideas", pedidoId=pedido_de(r[1]), motivo=r[0]); print("cerrado")
    elif o == "fallar" and len(r) == 1: pedir("fallar", trabajoId=actual()["id"], motivo=r[0]); ACTUAL.unlink(); print("cerrado")
    else: print(__doc__); sys.exit(1)

if __name__ == "__main__": main()
