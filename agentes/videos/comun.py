"""Lo que comparten todos los estilos: letras, navegador, ffmpeg y tiempos de espera. Funciona en la nube (Linux, sin tarjeta grafica) y en Windows.
Antes de usar cualquier estilo:  export PYTHONPATH=/workspace/motor"""
import functools, glob, os, shutil, subprocess, sys, tempfile
from pathlib import Path
from PIL import ImageFont

MOTOR = Path(__file__).resolve().parent
# Letras libres (licencia OFL): se pueden usar en anuncios. La de la izquierda es el nombre que usan los estilos.
LETRAS = {"ariblk": "Outfit-Bold", "segoeuib": "Outfit-Bold", "arialbd": "InstrumentSans-Bold", "seguisb": "InstrumentSans-Bold", "bahnschrift": "WorkSans-Bold", "arialn": "BigShoulders-Bold", "arialnb": "BigShoulders-Bold"}

@functools.lru_cache(None)
def fuente(nombre, tam):
    return ImageFont.truetype(str(MOTOR / "fuentes" / f"{LETRAS.get(nombre.lower(), nombre)}.ttf"), tam)

def ffmpeg():
    r = shutil.which("ffmpeg")
    if r: return r
    import imageio_ffmpeg
    return imageio_ffmpeg.get_ffmpeg_exe()

def ruta_navegador():
    if os.environ.get("NAVEGADOR"): return os.environ["NAVEGADOR"]
    for n in ("google-chrome", "google-chrome-stable", "chromium", "chromium-browser"):
        if shutil.which(n): return shutil.which(n)
    if os.access("/opt/pw-browsers/chromium", os.X_OK) and Path("/opt/pw-browsers/chromium").is_file(): return "/opt/pw-browsers/chromium"
    casas = [os.environ.get("PLAYWRIGHT_BROWSERS_PATH") or "", str(Path.home() / ".cache/ms-playwright"), "/ms-playwright", "/root/.cache/ms-playwright", "/opt/pw-browsers", "/opt/ms-playwright"]
    for c in filter(None, casas):
        for p in ("chromium/chrome-linux*/chrome", "chromium/chrome", "chromium-*/chrome-linux*/chrome", "chromium_headless_shell-*/chrome-linux*/*headless*shell*"):
            r = sorted(glob.glob(f"{c}/{p}"))
            if r: return r[-1]
    for r in ("C:/Program Files/Google/Chrome/Application/chrome.exe",):
        if Path(r).exists(): return r
    try:
        from playwright.sync_api import sync_playwright
        with sync_playwright() as p: r = p.chromium.executable_path
        if Path(r).exists(): return r
    except Exception: pass
    sys.exit("No encontre un navegador. Prueba: pip install playwright && playwright install chromium, o define NAVEGADOR.")

def navegador(url, perfil=None):
    """Abre la pagina que dibuja, sin ventana. MOTOR_GPU=1 usa la tarjeta grafica (solo en una computadora que tenga)."""
    gpu = os.environ.get("MOTOR_GPU") == "1"
    grafica = ["--enable-gpu", "--ignore-gpu-blocklist", *(["--use-angle=d3d11"] if os.name == "nt" else [])] if gpu else ["--use-angle=swiftshader", "--enable-unsafe-swiftshader", "--ignore-gpu-blocklist"]
    caja = [] if os.name == "nt" else ["--no-sandbox", "--disable-dev-shm-usage"]
    return subprocess.Popen([ruta_navegador(), "--headless=new", f"--user-data-dir={perfil or tempfile.mkdtemp()}", "--no-first-run", *caja, *grafica, url], stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL)

def cerrar(p):
    p.terminate()
    try: p.wait(10)
    except subprocess.TimeoutExpired: p.kill()

def cuadros(total, carpeta):
    """Los cuadros que faltan por dibujar. RANGO=a,b repite solo un tramo; CUADROS=5,9 elige; PASO=2 dibuja uno si y uno no."""
    if os.environ.get("CUADROS"): L = [int(x) for x in os.environ["CUADROS"].split(",")]
    else: a, b = (int(x) for x in os.environ.get("RANGO", f"0,{total}").split(",")); L = [i for i in range(a, b) if i % int(os.environ.get("PASO", 1)) == 0]
    return [i for i in L if not (Path(carpeta) / f"{i:04d}.jpg").exists()]

def espera(prueba=False):
    """Segundos que se espera al dibujo. Sin tarjeta grafica una hoja de prueba puede tardar varios minutos."""
    return float(os.environ.get("MOTOR_ESPERA", 1200 if prueba else 6 * 3600))

def calidad(aa):
    """(ancho, alto, suavizado). MOTOR_RES=810x1440 y MOTOR_AA=1 lo hacen mas rapido; montar.py siempre entrega 1080x1920."""
    w, h = (int(x) for x in os.environ.get("MOTOR_RES", "1080x1920").split("x"))
    return [w, h], float(os.environ.get("MOTOR_AA", aa))
