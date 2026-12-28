// Envío de archivos multimedia (imágenes, videos, audios y documentos) en el chat de WhatsApp de tienda vía iComfly.
// Busca `enviar_media_whatsapp` en la lista de herramientas del conector y arma los argumentos según su `inputSchema`. Lógica pura, con prueba.

import type { TipoEnvio } from "@/lib/whatsapp/archivos";
import type { HerramientaConEsquema } from "./flujos-chat";

type Propiedad = { type?: unknown; enum?: unknown[]; description?: unknown };

function propiedades(h: HerramientaConEsquema): Record<string, Propiedad> {
  const s = h.inputSchema as { properties?: Record<string, Propiedad> } | null | undefined;
  return s && typeof s === "object" && s.properties && typeof s.properties === "object" ? s.properties : {};
}

const ES_TELEFONO = ["telefono", "phone", "phone_number", "numero", "to", "contact_phone"];
const ES_URL = ["url", "media_url", "archivo_url", "file_url", "enlace", "link", "media"];
const ES_TIPO = ["tipo", "type", "media_type", "tipo_media", "kind", "formato"];
const ES_CAPTION = ["caption", "mensaje", "texto", "text", "message", "pie", "descripcion"];
const ES_NOMBRE = ["filename", "nombre", "nombre_archivo", "file_name", "name"];
const ES_MIME = ["mime_type", "mime", "content_type"];

const SINONIMOS_TIPO: Record<TipoEnvio, string[]> = {
  imagen: ["image", "imagen", "photo", "foto", "img"],
  video: ["video"],
  audio: ["audio", "voice", "voz"],
  documento: ["document", "documento", "file", "archivo", "doc"],
  sticker: ["sticker"],
};

function elegirTipo(prop: Propiedad, tipo: TipoEnvio): string {
  const opciones = SINONIMOS_TIPO[tipo];
  if (Array.isArray(prop.enum) && prop.enum.length) {
    const textos = prop.enum.map((v) => String(v));
    for (const op of opciones) {
      const encontrado = textos.find((t) => t.toLowerCase() === op);
      if (encontrado) return encontrado;
    }
    return textos[0];
  }
  const desc = typeof prop.description === "string" ? prop.description.toLowerCase() : "";
  if (desc) {
    for (const op of opciones) {
      if (new RegExp(`\\b${op}\\b`).test(desc)) return op;
    }
  }
  return opciones[0];
}

/** La herramienta del conector de iComfly para enviar archivos multimedia por WhatsApp; null si no está disponible. */
export function herramientaDeMedia(herramientas: HerramientaConEsquema[]): HerramientaConEsquema | null {
  const exacta = herramientas.find((h) => h.name === "enviar_media_whatsapp");
  if (exacta) return exacta;
  return herramientas.find((h) => /enviar_media|send_media|enviar_archivo|send_attachment/i.test(h.name)) ?? null;
}

/** Arma los argumentos para llamar `enviar_media_whatsapp` según el esquema que expone el conector de la tienda. */
export function armarLlamadaMedia(
  h: HerramientaConEsquema,
  p: { telefono: string; url: string; tipo: TipoEnvio; mime: string; nombre: string; pie: string },
): { args: Record<string, unknown> } | { error: string } {
  const props = propiedades(h);
  const llave = (opciones: string[]) => opciones.find((k) => k in props);
  const args: Record<string, unknown> = {};

  const tel = llave(ES_TELEFONO);
  if (!tel) return { error: "iComfly no indica qué campo usar para el teléfono al enviar archivos." };
  args[tel] = p.telefono;

  const url = llave(ES_URL);
  if (!url) return { error: "iComfly no indica qué campo usar para la URL del archivo." };
  args[url] = p.url;

  const tipo = llave(ES_TIPO);
  if (tipo) args[tipo] = elegirTipo(props[tipo], p.tipo);

  const pieLimpio = p.pie.trim();
  const caption = llave(ES_CAPTION);
  if (caption && pieLimpio && p.tipo !== "audio") args[caption] = pieLimpio;

  const nombre = llave(ES_NOMBRE);
  if (nombre && p.nombre.trim()) args[nombre] = p.nombre.trim();

  const mime = llave(ES_MIME);
  if (mime && p.mime) args[mime] = p.mime;

  return { args };
}

/**
 * ¿Respondió iComfly con un fallo aunque no lo marcó como error? (28 dic 2026, aviso de las asesoras: un archivo mandado desde el sistema llegó al cliente solo con su texto, sin el archivo.)
 * Algunas funciones del conector contestan con `{ ok: false, error: "…" }` o `{ status: "failed" }` sin marcar la llamada como error: sin esto el chat daba el archivo por enviado.
 * Devuelve el motivo en palabras o `null` si no se ve ningún fallo.
 */
export function fallaDeRespuestaMedia(datos: unknown): string | null {
  if (typeof datos === "string") return /^\s*(error|no se pudo|failed|fall[oó])/i.test(datos) ? datos.trim().slice(0, 300) : null;
  if (!datos || typeof datos !== "object" || Array.isArray(datos)) return null;
  const d = datos as Record<string, unknown>;
  const texto = (v: unknown) => (typeof v === "string" && v.trim() ? v.trim().slice(0, 300) : null);
  const motivo = texto(d.error) ?? texto(d.message) ?? texto(d.mensaje) ?? texto(d.detail) ?? texto(d.detalle);
  const estado = typeof d.status === "string" ? d.status.toLowerCase() : "";
  if (d.ok === false || d.success === false || d.exito === false || /^(error|failed|fallido|rejected|rechazado)$/.test(estado)) return motivo ?? "iComfly no pudo enviar el archivo.";
  if (d.error && typeof d.error === "string") return motivo;
  return null;
}

/** Lo que dijo iComfly, en una línea para el registro del servidor y sin datos de clientes: solo nombres de campo y valores cortos que no son un teléfono. */
export function resumenDeRespuestaMedia(datos: unknown): string {
  if (typeof datos === "string") return datos.replace(/\d{8,}/g, "…").slice(0, 160);
  if (!datos || typeof datos !== "object") return String(datos ?? "(sin respuesta)").slice(0, 60);
  return Object.entries(datos as Record<string, unknown>)
    .slice(0, 12)
    .map(([k, v]) => `${k.slice(0, 24)}=${typeof v === "string" ? v.replace(/\d{8,}/g, "…").slice(0, 50) : typeof v === "number" || typeof v === "boolean" ? String(v) : Array.isArray(v) ? `[${v.length}]` : v ? "{…}" : "null"}`)
    .join(" ");
}
