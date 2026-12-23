// Capturas y fotos de la gestión de una novedad (23 dic 2026, pedido de Jhokser): quien gestiona pega (Ctrl+V), arrastra o elige imágenes como respaldo de lo que hizo. Reglas puras, con prueba.

export const BUCKET_CAPTURAS_NOVEDAD = "despacho-novedades";
/** Cuántas imágenes por gestión. */
export const MAX_CAPTURAS = 6;
/** El tope del almacén por imagen (10 MB). */
export const MAX_BYTES_CAPTURA = 10 * 1024 * 1024;

export interface Captura {
  /** Dónde está en el almacén privado. */
  ruta: string;
  nombre: string;
}

/** La carpeta de las capturas de un producto de un pedido: lo que llega del navegador solo vale si está aquí. */
export const carpetaDeCapturas = (itemId: string) => `novedades/${itemId}/`;

/** Lo guardado en la base, con forma segura (cualquier otra cosa se ignora). */
export function leerCapturas(valor: unknown): Captura[] {
  if (!Array.isArray(valor)) return [];
  const salida: Captura[] = [];
  for (const v of valor) {
    const o = v as { ruta?: unknown; nombre?: unknown } | null;
    if (o && typeof o.ruta === "string" && o.ruta && typeof o.nombre === "string") salida.push({ ruta: o.ruta, nombre: o.nombre.slice(0, 120) || "captura" });
  }
  return salida.slice(0, MAX_CAPTURAS);
}

/**
 * Revisa las capturas que manda el navegador al guardar: pocas, sin repetir y todas de la carpeta de ese producto (la ruta la manda el navegador: nunca se confía en ella). `carpetaValida`
 * es la comprobación de ruta del servidor (`rutaEnCarpeta`).
 */
export function revisarCapturas(itemId: string, crudo: unknown, carpetaValida: (ruta: unknown, carpeta: string) => boolean): { capturas: Captura[] } | { error: string } {
  if (crudo === undefined || crudo === null) return { capturas: [] };
  if (!Array.isArray(crudo)) return { error: "Las capturas no son válidas." };
  if (crudo.length > MAX_CAPTURAS) return { error: `Pon hasta ${MAX_CAPTURAS} capturas por gestión.` };
  const carpeta = carpetaDeCapturas(itemId);
  const vistas = new Set<string>();
  const capturas: Captura[] = [];
  for (const v of crudo) {
    const o = v as { ruta?: unknown; nombre?: unknown } | null;
    if (!o || !carpetaValida(o.ruta, carpeta)) return { error: "Una captura no es válida: vuelve a subirla." };
    const ruta = o.ruta as string;
    if (vistas.has(ruta)) continue;
    vistas.add(ruta);
    capturas.push({ ruta, nombre: (typeof o.nombre === "string" ? o.nombre : "").replace(/[\u0000-\u001f]/g, "").trim().slice(0, 120) || "captura" });
  }
  return { capturas };
}

/** De lo que se pega o se arrastra, solo las imágenes, con un nombre si vienen sin él (un pantallazo pegado se llama «image.png»). */
export function imagenesDe(archivos: Iterable<File>): File[] {
  const salida: File[] = [];
  let n = 0;
  for (const f of archivos) {
    if (!f.type.startsWith("image/")) continue;
    n++;
    const generico = !f.name || /^image\.(png|jpe?g|gif|webp)$/i.test(f.name);
    const ext = f.type === "image/jpeg" ? "jpg" : (f.type.split("/")[1] ?? "png");
    salida.push(generico ? new File([f], `captura-${n}.${ext}`, { type: f.type, lastModified: f.lastModified }) : f);
  }
  return salida;
}
