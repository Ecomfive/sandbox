#!/bin/bash
# Prepara la maquina de la nube: programas, navegador y modelo de voz. Tarda pocos minutos. Uso: bash /workspace/motor/preparar.sh [sin-voz] > /workspace/preparar.log 2>&1 &
set -e
export VOZ_MODELO=${VOZ_MODELO:-/workspace/modelo_voz}
B=https://huggingface.co/ResembleAI
mkdir -p "$VOZ_MODELO"
bajar() { [ -s "$VOZ_MODELO/$2" ] || { curl -fsSL --retry 4 -o "$VOZ_MODELO/$2.parte" "$1" && mv "$VOZ_MODELO/$2.parte" "$VOZ_MODELO/$2"; }; }
modelo() {
  bajar $B/Chatterbox-Multilingual-es-mx-latam/resolve/main/t3_es_mx_latam.safetensors t3_es_mx_latam.safetensors & a=$!
  bajar $B/Chatterbox-Multilingual-es-mx-latam/resolve/main/s3gen_v3.safetensors s3gen_v3.safetensors & b=$!
  bajar $B/Chatterbox-Multilingual-es-mx-latam/resolve/main/grapheme_mtl_merged_expanded_v1.json grapheme_mtl_merged_expanded_v1.json
  wait $a; wait $b
  # Las firmas de los archivos con los que se eligio la voz: si no coinciden, no se usan.
  (cd "$VOZ_MODELO" && sha256sum -c --quiet - <<'FIRMAS'
c66c4517f11c2b35a56e28615c0689deb864cbc411e329552223bbd0a6a063f8  t3_es_mx_latam.safetensors
4a46190f3dccc2230fbb3488a930bccc925862ee68f2662433dfcfe93ce6c2cb  s3gen_v3.safetensors
69632f47220a788a52ce2661d096453c5655e9bf25289d89a8d832c46ee07dbf  grapheme_mtl_merged_expanded_v1.json
FIRMAS
  )
}
E=/workspace/entorno
[ "$1" = sin-voz ] || { modelo & P=$!; }
if command -v uv >/dev/null; then uv venv -q --seed --python 3.12 $E; else python3.12 -m venv $E; fi
if [ "$1" = sin-voz ]; then
  $E/bin/python -m pip install -q --no-cache-dir numpy==1.26.4 scipy==1.17.1 pillow==13.0.0; echo 'FIN preparar (sin voz)'; exit 0
fi
$E/bin/python -m pip install -q --no-cache-dir --no-deps torch==2.6.0 torchaudio==2.6.0 --index-url https://download.pytorch.org/whl/cpu
$E/bin/python -m pip install -q --no-cache-dir --no-deps -r /workspace/motor/voz/requisitos.txt
wait $P
command -v ffmpeg >/dev/null || $E/bin/python -m pip install -q imageio-ffmpeg
PYTHONPATH=/workspace/motor:/workspace/motor/voz/codigo $E/bin/python -c "import comun, torch, chatterbox.mtl_tts; print('navegador:', comun.ruta_navegador()); print('ffmpeg:', comun.ffmpeg())"
df -h /workspace | tail -1; nproc; free -g | sed -n 2p
echo "FIN preparar"
