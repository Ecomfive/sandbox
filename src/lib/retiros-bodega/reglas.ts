// Comunicación despacho › Retiros de bodega (11 dic 2026, migración 1017): reglas puras, con prueba. Quien pide los retiros sube la orden (PDF o imagen) y despacho la ve y la descarga.

export const BUCKET_RETIROS = "despacho-retiros";
export const MAX_BYTES_RETIRO = 15 * 1024 * 1024;
export const MAX_TITULO = 120;
export const MAX_NOTA = 500;
/** Los archivos de un retiro: el principal más los que se le agregan (28 dic 2026, migración 1239). */
export const MAX_ARCHIVOS_RETIRO = 10;

export type TipoRetiro = "deposito_externo" | "propio";
export const TIPOS_RETIRO: { valor: TipoRetiro; etiqueta: string }[] = [
  { valor: "deposito_externo", etiqueta: "Depósito externo" },
  { valor: "propio", etiqueta: "Nuestro" },
];
export const leerTipoRetiro = (v: unknown): TipoRetiro | null => (v === "deposito_externo" || v === "propio" ? v : null);
export const etiquetaTipo = (t: string): string => TIPOS_RETIRO.find((x) => x.valor === t)?.etiqueta ?? t;

/** Texto de una línea, sin espacios de más y con su largo máximo. */
export const limpiarTexto = (v: unknown, max: number): string | null => {
  const t = typeof v === "string" ? v.replace(/\s+/g, " ").trim().slice(0, max) : "";
  return t || null;
};

/** El día elegido (AAAA-MM-DD) si es una fecha real. */
export const leerFecha = (v: unknown): string | null => {
  if (typeof v !== "string" || !/^\d{4}-\d{2}-\d{2}$/.test(v)) return null;
  return Number.isNaN(Date.parse(`${v}T00:00:00Z`)) || new Date(`${v}T00:00:00Z`).toISOString().slice(0, 10) !== v ? null : v;
};

/** Qué es un archivo según su contenido: PDF (empieza por «%PDF-») o imagen (JPG, PNG, WebP o GIF). Lo demás, null. */
export function claseDeArchivo(bytes: Uint8Array, imagen: (b: Uint8Array) => unknown): "pdf" | "imagen" | null {
  if (bytes.length >= 5 && String.fromCharCode(...bytes.slice(0, 5)) === "%PDF-") return "pdf";
  return imagen(bytes) ? "imagen" : null;
}

/** La ruta de un archivo de retiro: una sola carpeta («retiros/<uuid>-nombre»), sin trucos de ruta. */
export function rutaDeRetiroValida(ruta: unknown): ruta is string {
  if (typeof ruta !== "string" || ruta.length > 300 || !ruta.startsWith("retiros/")) return false;
  const resto = ruta.slice("retiros/".length);
  return resto.length > 0 && !/[\\?#\u0000-\u001f]/.test(ruta) && !/%(2e|2f|5c)/i.test(ruta) && !resto.includes("/") && !ruta.includes("..");
}

export interface DatosRetiro {
  tipo: string;
  titulo: string | null;
  fecha: string | null;
  nota: string | null;
  archivo: string;
}

/** Qué cambió al editar un retiro, en palabras (para la actividad). Vacío si no cambió nada. */
export function cambiosDeRetiro(antes: DatosRetiro, despues: DatosRetiro): string[] {
  const campos: [keyof DatosRetiro, string, (v: string) => string][] = [
    ["tipo", "De", etiquetaTipo],
    ["titulo", "Título", (v) => v],
    ["fecha", "Fecha", (v) => v],
    ["nota", "Nota", (v) => v],
    ["archivo", "Archivo", (v) => v],
  ];
  return campos.flatMap(([k, nombre, decir]) => (antes[k] === despues[k] ? [] : [`${nombre}: ${antes[k] ? decir(antes[k]) : "—"} → ${despues[k] ? decir(despues[k]) : "—"}`]));
}

/** Un archivo que se puede subir desde el navegador (el servidor lo revisa por su contenido). */
export function archivoAdmitido(f: { size: number; type: string; name: string }): boolean {
  if (f.size <= 0 || f.size > MAX_BYTES_RETIRO) return false;
  return f.type === "application/pdf" || f.type.startsWith("image/") || (f.type === "" && /\.(pdf|jpe?g|png|webp|gif)$/i.test(f.name));
}

export interface ArchivoSubido {
  ruta: string;
  nombre: string;
}

/**
 * Los archivos extra que llegan del navegador (ruta y nombre de cada uno): solo rutas válidas, sin repetir entre sí ni con el archivo principal, y sin pasar del máximo del retiro
 * (el principal cuenta). null si algo no sirve: así nunca se guarda a medias una lista torcida.
 */
export function leerArchivosExtra(v: unknown, principal: string | null, yaTiene = 0): ArchivoSubido[] | null {
  if (v === undefined || v === null) return [];
  if (!Array.isArray(v)) return null;
  const vistas = new Set<string>(principal ? [principal] : []);
  const salida: ArchivoSubido[] = [];
  for (const a of v) {
    const ruta = (a as { ruta?: unknown } | null)?.ruta;
    if (!rutaDeRetiroValida(ruta) || vistas.has(ruta)) return null;
    vistas.add(ruta);
    salida.push({ ruta, nombre: limpiarTexto((a as { nombre?: unknown }).nombre, 200) ?? "orden" });
  }
  return yaTiene + (principal ? 1 : 0) + salida.length > MAX_ARCHIVOS_RETIRO ? null : salida;
}
