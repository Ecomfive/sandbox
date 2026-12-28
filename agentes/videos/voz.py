"""La voz de los anuncios (Chatterbox, espanol latino, licencia MIT), en procesador y por etapas para gastar poca memoria.
  python voz.py guion.json CARPETA [maximo_segundos]
guion.json: {"frases": ["texto", {"texto": "...", "pausa": 0.35}, ...]}   (pausa = silencio despues de la frase, en segundos)
Deja CARPETA/voz.wav (44100 Hz, mono) y CARPETA/tiempos.json: [[inicio, fin, "texto"], ...]
Los modelos van en la carpeta de la variable VOZ_MODELO (preparar.sh la llena). No cambies de voz ni uses otra: es la que eligio el equipo."""
import gc, json, os, subprocess, sys, time
from pathlib import Path
import numpy as np

SR = 44100; AQUI = Path(__file__).resolve().parent; sys.path.insert(0, str(AQUI / "voz" / "codigo")); M = Path(os.environ.get("VOZ_MODELO", "/workspace/modelo_voz"))
RITMO = (.045, .092)  # segundos por letra: fuera de aqui la toma salio atropellada, cortada o con ruido

def leer_guion(ruta):
    d = json.loads(Path(ruta).read_text(encoding="utf-8")); L = []
    for f in d["frases"] if isinstance(d, dict) else d:
        t, p = (f, .28) if isinstance(f, str) else (f["texto"], float(f.get("pausa", .28))); t = " ".join(t.split())
        if t: L.append((t, max(0., min(2., p))))
    if not L: sys.exit("El guion no tiene frases.")
    return L

def env(x, n=int(.012 * SR)): return np.sqrt(np.convolve(x ** 2, np.ones(n) / n, "same"))
def recortar(x):
    e = env(x); i = np.flatnonzero(e > .02 * e.max()); return x[max(0, i[0] - 500):i[-1] + 1500]
def filtrar(x, sr, tempo=1.):
    from comun import ffmpeg
    r = subprocess.run([ffmpeg(), "-v", "error", "-f", "f32le", "-ar", str(sr), "-ac", "1", "-i", "-", "-af", f"highpass=f=70,atempo={tempo:.4f}", "-ar", str(SR), "-ac", "1", "-f", "f32le", "-"], input=x.astype("<f4").tobytes(), capture_output=True, check=True).stdout
    return np.frombuffer(r, "<f4").astype(float)

def unir(trozos, L, sal, maximo):
    """Junta las frases con sus pausas. Si se pasa del maximo acelera un poco (hasta 12 %); si ni asi cabe, avisa."""
    v = [recortar(filtrar(x, sr)) for x, sr in trozos]; total = .15 + sum(len(x) / SR for x in v) + sum(p for _, p in L[:-1]); k = 1.
    if maximo and total > maximo:
        k = min(1.12, total / maximo); v = [recortar(filtrar(x, SR, k)) for x in v]
    y = [np.zeros(int(.15 * SR))]; m = []; t = .15
    for x, (txt, p) in zip(v, L):
        x = x * (.13 / np.sqrt(np.mean(x ** 2))); x[:300] *= np.linspace(0, 1, 300); x[-900:] *= np.linspace(1, 0, 900)
        m.append([round(t, 3), round(t + len(x) / SR, 3), txt]); z = np.zeros(int(p / k * SR)); y += [x, z]; t += (len(x) + len(z)) / SR
    w = np.tanh(np.concatenate(y) * 1.9) / 1.25; w *= min(1, .85 / np.abs(w).max())
    import wave
    with wave.open(str(sal / "voz.wav"), "wb") as f: f.setnchannels(1); f.setsampwidth(2); f.setframerate(SR); f.writeframes((w * 32767).astype("<i2").tobytes())
    (sal / "tiempos.json").write_text(json.dumps(m, ensure_ascii=False), encoding="utf-8")
    print(f"voz lista: {m[-1][1]:.1f} s, acelerada x{k:.2f}")
    if maximo and m[-1][1] > maximo + .3: print("AVISO: sigue pasandose del maximo; acorta el guion.")

def main():
    L = leer_guion(sys.argv[1]); sal = Path(sys.argv[2]); sal.mkdir(parents=True, exist_ok=True); maximo = float(sys.argv[3]) if len(sys.argv) > 3 else 0
    import torch, torch.nn.functional as F
    from safetensors.torch import load_file
    from chatterbox.models.s3gen import S3GEN_SR, S3Gen
    from chatterbox.models.s3tokenizer import S3_TOKEN_RATE, drop_invalid_tokens
    from chatterbox.models.t3 import T3
    from chatterbox.models.t3.modules.cond_enc import T3Cond
    from chatterbox.models.t3.modules.t3_config import T3Config
    from chatterbox.models.tokenizers import MTLTokenizer, tokenizer as tk_mod
    from chatterbox.mtl_tts import punc_norm
    import perth
    tk_mod.ChineseCangjieConverter = lambda *a, **k: None  # solo sirve para chino y bajaria un archivo mas
    torch.set_num_threads(max(1, min(8, (os.cpu_count() or 4)))); t0 = time.time(); di = lambda *a: print(f"[{time.time() - t0:6.1f}s]", *a, flush=True)
    c = torch.load(AQUI / "voz" / "voz_elegida.pt", map_location="cpu", weights_only=True); t3c = T3Cond(**c["t3"]); fichas = []
    with torch.inference_mode():
        tk = MTLTokenizer(str(M / "grapheme_mtl_merged_expanded_v1.json")); t3 = T3(T3Config.multilingual()); t3.load_state_dict(load_file(M / "t3_es_mx_latam.safetensors")); t3.eval(); di("modelo de habla cargado")
        for i, (txt, _) in enumerate(L):
            tomas = []
            for toma in range(4):
                torch.manual_seed(100 + 10 * i + toma); x = tk.text_to_tokens(punc_norm(txt), language_id="es"); x = torch.cat([x, x])
                x = F.pad(F.pad(x, (1, 0), value=t3.hp.start_text_token), (0, 1), value=t3.hp.stop_text_token)
                y = drop_invalid_tokens(t3.inference(t3_cond=t3c, text_tokens=x, max_new_tokens=500, temperature=.75, cfg_weight=.5, repetition_penalty=1.2, min_p=.05, top_p=1.0)[0]); r = len(y) / S3_TOKEN_RATE / max(6, len(txt)); tomas.append((abs(np.log(max(r, .001) / .066)), y))
                di(f"frase {i + 1}/{len(L)} toma {toma + 1}: {len(y) / S3_TOKEN_RATE:.1f} s ({r:.3f} s por letra)")
                if RITMO[0] <= r <= RITMO[1]: break
            fichas.append(min(tomas, key=lambda q: q[0])[1])
        del t3; gc.collect(); s3 = S3Gen(); s3.load_state_dict(load_file(M / "s3gen_v3.safetensors"), strict=False); s3.eval(); marca = perth.PerthImplicitWatermarker(); trozos = []
        for i, y in enumerate(fichas):
            torch.manual_seed(i + 1); w = s3.inference(speech_tokens=y, ref_dict=c["gen"])[0].squeeze(0).numpy()[:max(1, len(y) - 1) * (S3GEN_SR // S3_TOKEN_RATE)]
            trozos.append((marca.apply_watermark(w / max(1e-6, np.abs(w).max()) * .8, sample_rate=S3GEN_SR), S3GEN_SR)); di(f"audio {i + 1}/{len(L)}")
    unir(trozos, L, sal, maximo)

if __name__ == "__main__": main()
