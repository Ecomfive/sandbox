// Qué archivos se pueden pegar o arrastrar al chat de WhatsApp de un pedido, y con qué tipo se guardan (28 dic 2026, aviso de las asesoras: «no se están adjuntando los archivos»).
// Es una ayuda para la pantalla: el servidor vuelve a revisar los bytes de lo que se manda (`detectarArchivoWhatsapp`). Lógica pura, con prueba.

/** Las extensiones que el chat acepta y el tipo con que se guardan cuando el navegador no dice cuál es. */
const TIPO_POR_EXTENSION: Record<string, string> = {
  jpg: "image/jpeg",
  jpeg: "image/jpeg",
  png: "image/png",
  mp4: "video/mp4",
  "3gp": "video/3gpp",
  m4a: "audio/mp4",
  aac: "audio/aac",
  ogg: "audio/ogg",
  amr: "audio/amr",
  mp3: "audio/mpeg",
  pdf: "application/pdf",
  doc: "application/msword",
  docx: "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
  xls: "application/vnd.ms-excel",
  xlsx: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
  ppt: "application/vnd.ms-powerpoint",
  pptx: "application/vnd.openxmlformats-officedocument.presentationml.presentation",
  txt: "text/plain",
};

const TIPOS_ADMITIDOS = new Set(Object.values(TIPO_POR_EXTENSION));

/** Lo que se le dice a la asesora cuando el archivo no se puede mandar. */
export const MENSAJE_ARCHIVO_NO_ADMITIDO = "Ese tipo de archivo no se puede enviar por WhatsApp. Usa una foto JPG o PNG, un PDF, un Word, Excel o PowerPoint, un video MP4 o un audio.";

type ArchivoLike = { name?: string; type?: string };

function extensionDe(nombre: string | undefined): string {
  const m = /\.([a-z0-9]{2,5})$/i.exec((nombre ?? "").trim());
  return m ? m[1].toLowerCase() : "";
}

/** El tipo con que se guarda el archivo: el que dice el navegador o, si no dice ninguno, el que corresponde a su extensión. */
export function tipoParaGuardar(f: ArchivoLike): string | undefined {
  const t = (f.type ?? "").trim().toLowerCase();
  if (t && t !== "application/octet-stream") return t;
  return TIPO_POR_EXTENSION[extensionDe(f.name)] ?? (t || undefined);
}

/** ¿Es un archivo que el chat sabe mandar por WhatsApp? Por su tipo o, si el tipo no viene, por su extensión. */
export function archivoAdmitido(f: ArchivoLike): boolean {
  const t = (f.type ?? "").trim().toLowerCase();
  if (t.startsWith("audio/") || TIPOS_ADMITIDOS.has(t)) return true;
  return extensionDe(f.name) in TIPO_POR_EXTENSION;
}

/**
 * Qué hacer con lo que se pegó con Ctrl+V en la caja de texto: `null` = dejar que se pegue como texto; `"archivo"` = adjuntarlo; `"no_admitido"` = es un archivo que no se puede mandar.
 * Una imagen se adjunta siempre (una captura, o un rango copiado de Excel); otro archivo (un PDF, un Word…) solo si lo pegado no trae texto, para no robarle el pegado a quien copia texto.
 */
export function queHacerAlPegar(f: ArchivoLike | undefined, textoPegado: string): "archivo" | "no_admitido" | null {
  if (!f) return null;
  if ((f.type ?? "").startsWith("image/")) return archivoAdmitido(f) ? "archivo" : "no_admitido";
  if (textoPegado.trim()) return null;
  return archivoAdmitido(f) ? "archivo" : "no_admitido";
}
