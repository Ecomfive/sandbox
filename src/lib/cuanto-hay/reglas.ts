// «¿Cuánto hay?» (16 nov 2026, migración 0302): las reglas puras. Una tienda pregunta cuánto hay de un producto (con una nota) y
// Yiletsi responde con la cantidad que contó despacho. Prueba en `reglas.test.ts`.

export const MAX_NOTA = 300;

/**
 * Una pregunta sin tienda es de Proveeduría (19 nov 2026, migración 0336: Nicol, de Gestión de IDs Dropi, también pregunta). En la base es
 * `tienda_id` null; en las pantallas va con este id, para elegirla y agruparla como una tienda más.
 */
export const PROVEEDURIA = { id: "proveeduria", nombre: "Proveeduría" } as const;
export const MAX_CANTIDAD = 1_000_000;

/** Lo que se le pide a despacho: contar cuánto hay (lo de siempre) o tomar fotos reales del producto (20 nov 2026, migración 0342, pedido de Nicole). */
export type TipoPregunta = "cantidad" | "fotos";
export const TIPOS_PREGUNTA: { valor: TipoPregunta; etiqueta: string }[] = [
  { valor: "cantidad", etiqueta: "Cuánto hay" },
  { valor: "fotos", etiqueta: "Fotos o video reales" },
];
export const leerTipo = (v: unknown): TipoPregunta => (v === "fotos" ? "fotos" : "cantidad");

/** El almacén privado de las fotos reales (migración 0342). */
export const BUCKET_FOTOS_CUANTO_HAY = "cuanto-hay-fotos";

/** Cuántos archivos se suben a la vez, cuántos admite una petición y cuánto pesa cada uno: fotos hasta 15 MB y videos hasta 50 MB (30 nov 2026, migración 0375). */
export const MAX_FOTOS_POR_SUBIDA = 8;
export const MAX_FOTOS_POR_PEDIDO = 20;
export const MAX_BYTES_FOTO = 15 * 1024 * 1024;
export const MAX_BYTES_VIDEO = 50 * 1024 * 1024;

/** Un archivo que despacho puede subir: foto de hasta 15 MB o video de hasta 50 MB (el tipo que dice el navegador; el servidor lo revisa por su contenido). */
export function archivoAdmitido(f: { size: number; type: string; name: string }): "foto" | "video" | null {
  if (f.size <= 0) return null;
  const video = f.type.startsWith("video/") || (f.type === "" && /\.(mp4|mov|m4v|webm)$/i.test(f.name));
  if (video) return f.size <= MAX_BYTES_VIDEO ? "video" : null;
  if (f.type === "" || f.type.startsWith("image/")) return f.size <= MAX_BYTES_FOTO ? "foto" : null;
  return null;
}

/** «3 fotos y 1 video», «1 foto», «2 videos». */
export function cuantosArchivos(fotos: number, videos: number): string {
  const partes = [fotos ? (fotos === 1 ? "1 foto" : `${fotos} fotos`) : "", videos ? (videos === 1 ? "1 video" : `${videos} videos`) : ""].filter(Boolean);
  return partes.join(" y ") || "0 fotos";
}

/** Una foto (o un video, desde el 30 nov 2026) subida por despacho, lista para mostrar (con su enlace firmado de una hora). */
export interface FotoCuantoHay {
  id: string;
  url: string;
  /** Es un video: se muestra con su reproductor. */
  video?: boolean;
}

export interface PreguntaCuantoHay {
  id: string;
  /** La tienda, o `PROVEEDURIA.id` si la pregunta es de Proveeduría. */
  tiendaId: string;
  tienda: string;
  producto: string;
  nota: string | null;
  pedidoPor: string;
  pedidoPorNombre: string | null;
  creadoEn: string;
  cantidad: number | null;
  respondidoPorNombre: string | null;
  respondidoEn: string | null;
  /** Qué se pidió: contar o tomar fotos. */
  tipo: TipoPregunta;
  /** El país de quien pidió (solo en las de fotos), para que despacho sepa de cuál es. */
  pais: string | null;
  /** Las fotos que subió despacho (solo en las de fotos). */
  fotos: FotoCuantoHay[];
  /** Las variantes del producto (tallas, colores) con lo contado de cada una; vacío si no tiene (1 dic 2026, migración 0380). */
  variantes: VarianteCuantoHay[];
  /** Las observaciones entre despacho y quien pidió, de la más vieja a la más nueva. */
  mensajes: MensajeCuantoHay[];
  /** El producto del catálogo por el que se preguntó (para abrir su ficha en Inventario). */
  skuId: string | null;
  /** Lo contado que el inventario de Despacho no refleja (16 dic 2026): vacío = cuadra, o ya se movió el producto después de la respuesta. */
  descuadres: Descuadre[];
}

/** Un producto (o variante) cuyo inventario de Despacho no coincide con lo que contó despacho. */
export interface Descuadre {
  /** La variante («Beige / S»), o null si es el producto solo. */
  variante: string | null;
  contado: number;
  inventario: number;
  /** Para corregirlo ahí mismo: el producto (o variante), la bodega Despacho y si maneja vencimiento (se corrige por lote, en su ficha). */
  skuId: string;
  bodegaId: string;
  bodegaNombre: string;
  manejaVencimiento: boolean;
}

/**
 * Lo contado contra lo que dice el inventario de Despacho (16 dic 2026, pedido de Jhokser: Yiletsi contó 119 y la ficha decía 111, sin ningún aviso). Solo cuenta como
 * descuadre si **nadie movió ese producto en Despacho después de la respuesta** (una venta o un traslado cambian el número sin que nada esté mal) y los números difieren.
 */
export function descuadresDeConteo(items: (Descuadre & { movioDespues: boolean })[]): Descuadre[] {
  return items.filter((i) => !i.movioDespues && i.contado !== i.inventario).map(({ movioDespues: _m, ...d }) => d);
}

/** «Inventario 111 · se contaron 119: difiere en 8». */
export function textoDescuadre(d: Descuadre): string {
  const dif = Math.abs(d.contado - d.inventario);
  return `${d.variante ? `${d.variante}: ` : ""}el inventario dice ${d.inventario.toLocaleString("es-PA")} y se contaron ${d.contado.toLocaleString("es-PA")} (${d.contado > d.inventario ? "faltan" : "sobran"} ${dif.toLocaleString("es-PA")} en el sistema)`;
}

/** La nota, limpia: sin espacios de más y hasta 300 caracteres; vacía = null. */
export function limpiarNota(v: unknown): string | null {
  if (typeof v !== "string") return null;
  const t = v.replace(/\s+/g, " ").trim().slice(0, MAX_NOTA);
  return t || null;
}

/** La cantidad que se responde: un entero de 0 a 1.000.000 (acepta «14» o 14); cualquier otra cosa, null. */
export function leerCantidad(v: unknown): number | null {
  const n = typeof v === "number" ? v : typeof v === "string" && /^\s*\d{1,7}\s*$/.test(v) ? Number(v) : NaN;
  return Number.isInteger(n) && n >= 0 && n <= MAX_CANTIDAD ? n : null;
}

/** Las preguntas por tienda, en el orden de las tiendas; dentro de cada una, la más vieja primero (la que lleva más esperando). */
export function agruparPorTienda<T extends { tiendaId: string; creadoEn: string }>(preguntas: T[], tiendas: { id: string; nombre: string }[]): { tienda: { id: string; nombre: string }; preguntas: T[] }[] {
  return tiendas
    .map((tienda) => ({ tienda, preguntas: preguntas.filter((p) => p.tiendaId === tienda.id).sort((a, b) => a.creadoEn.localeCompare(b.creadoEn)) }))
    .filter((g) => g.preguntas.length > 0);
}

/**
 * Las tiendas en las que la persona puede preguntar: todas si no tiene tiendas asignadas (`permitidas` null); si tiene, solo las suyas.
 * `unidadDe` dice a qué tienda de finanzas (`fin_unidades`) corresponde cada tienda, que es lo que guarda `perfiles.tiendas_permitidas`.
 */
export function tiendasDePersona<T extends { id: string }>(tiendas: T[], permitidas: string[] | null, unidadDe: (t: T) => string | null): T[] {
  if (permitidas === null) return tiendas;
  return tiendas.filter((t) => {
    const u = unidadDe(t);
    return !!u && permitidas.includes(u.toLowerCase());
  });
}

/** El aviso «Para ti» de quien preguntó: «Hay 14 · Extracto de ajo». */
export function avisoRespuesta(p: { producto: string; tienda: string }, cantidad: number, quien: string): { titulo: string; texto: string } {
  return {
    titulo: `Hay ${cantidad.toLocaleString("es-PA")} · ${p.producto}`.slice(0, 300),
    texto: `${quien} respondió tu pregunta de ${p.tienda}: hay ${cantidad.toLocaleString("es-PA")} de ${p.producto}.`.slice(0, 600),
  };
}

/** El aviso «Para ti» de quien responde: «Kenku pregunta cuánto hay de Extracto de ajo» o «Proveeduría pide fotos reales de Extracto de ajo». */
export function avisoPregunta(p: { producto: string; tienda: string; nota: string | null; tipo?: TipoPregunta }, quien: string): { titulo: string; texto: string } {
  const fotos = p.tipo === "fotos";
  return {
    titulo: (fotos ? `${p.tienda} pide fotos reales de ${p.producto}` : `${p.tienda} pregunta cuánto hay de ${p.producto}`).slice(0, 300),
    texto: `${quien}${p.nota ? `: «${p.nota}»` : fotos ? " pide fotos reales." : " pregunta cuánto hay."}`.slice(0, 600),
  };
}

/** El aviso «Para ti» de quien pidió las fotos: «Fotos reales · Extracto de ajo (3)»; con videos, «Fotos y video reales · …». */
export function avisoFotos(p: { producto: string; tienda: string }, fotos: number, quien: string, videos = 0): { titulo: string; texto: string } {
  const que = videos ? (fotos ? "Fotos y video reales" : "Video real") : "Fotos reales";
  return {
    titulo: `${que} · ${p.producto} (${fotos + videos})`.slice(0, 300),
    texto: `${quien} subió ${cuantosArchivos(fotos, videos)} de ${p.producto} para ${p.tienda}.`.slice(0, 600),
  };
}

/** Las rutas de fotos que se pueden registrar: de la carpeta de ese pedido, sin repetir y hasta el máximo por subida. */
export function rutasDeFotosValidas(rutas: unknown, preguntaId: string): string[] {
  if (!Array.isArray(rutas)) return [];
  const carpeta = `fotos/${preguntaId}/`;
  const ok = new Set<string>();
  for (const r of rutas) {
    if (typeof r !== "string" || r.length > 300 || !r.startsWith(carpeta) || r.length === carpeta.length) continue;
    if (/[\\?#\u0000-\u001f]/.test(r) || /%(2e|2f|5c)/i.test(r) || r.includes("//") || r.slice(carpeta.length).includes("/") || r.includes("..")) continue;
    ok.add(r);
    if (ok.size >= MAX_FOTOS_POR_SUBIDA) break;
  }
  return [...ok];
}

const diaPanama = (d: Date) => d.toLocaleDateString("en-CA", { timeZone: "America/Panama" });
const horaPanama = (d: Date) => d.toLocaleTimeString("es-PA", { timeZone: "America/Panama", hour: "numeric", minute: "2-digit", hour12: false });

/** Cuándo, corto y en hora de Panamá: «hace 5 min», «hoy 9:40», «ayer 16:10» o «14 nov 16:10». */
export function cuandoCorto(iso: string, ahora = new Date()): string {
  const d = new Date(iso);
  const min = Math.floor((ahora.getTime() - d.getTime()) / 60_000);
  if (min < 1) return "recién";
  if (min < 60) return `hace ${min} min`;
  const hoy = diaPanama(ahora);
  const ayer = diaPanama(new Date(ahora.getTime() - 86_400_000));
  const dia = diaPanama(d);
  if (dia === hoy) return `hoy ${horaPanama(d)}`;
  if (dia === ayer) return `ayer ${horaPanama(d)}`;
  return `${d.toLocaleDateString("es-PA", { timeZone: "America/Panama", day: "numeric", month: "short" }).replace(".", "")} ${horaPanama(d)}`;
}

/**
 * Al responder «¿Cuánto hay?» el inventario de la bodega Despacho queda en esa cantidad (19 nov 2026, pedido de Hernán: «para no hacerlo doble»). Esto decide qué se puede hacer con el producto y
 * arma el motivo que queda en el historial; si se equivocó, se corrige respondiendo otra vez o con «Corregir» del inventario.
 */
export type DecisionConteo = { tipo: "ajustar"; diferencia: number } | { tipo: "igual" } | { tipo: "no"; motivo: string };

export function decidirConteoDespacho(p: { actual: number; cantidad: number; tipo: string; clase: string; manejaVencimiento: boolean; conVariantes: boolean }): DecisionConteo {
  if (p.tipo === "combo") return { tipo: "no", motivo: "es un pack o combo y no guarda stock propio" };
  if (p.clase === "test") return { tipo: "no", motivo: "es un producto de prueba, sin stock hasta pasarlo a Activo" };
  if (p.manejaVencimiento) return { tipo: "no", motivo: "maneja vencimiento: se corrige por lote en el inventario" };
  if (p.conVariantes) return { tipo: "no", motivo: "tiene variantes: se corrige en cada variante" };
  if (p.actual === p.cantidad) return { tipo: "igual" };
  return { tipo: "ajustar", diferencia: p.cantidad - p.actual };
}

/** El motivo del ajuste en el historial del producto: «Conteo de despacho (¿Cuánto hay?) de Yiletsi, pedido por Nicol: 120 → 98». */
export function motivoConteoDespacho(p: { quien: string; pidio: string | null; antes: number; despues: number }): string {
  return `Conteo de despacho (¿Cuánto hay?) de ${p.quien}${p.pidio ? `, pedido por ${p.pidio}` : ""}: ${p.antes.toLocaleString("es-PA")} → ${p.despues.toLocaleString("es-PA")}`.slice(0, 500);
}

// ── Variantes y observaciones (1 dic 2026, pedido de Yiletsi, migración 0380) ──

/** Una variante del producto (talla, color) con lo que contó despacho (null = sin responder). */
export interface VarianteCuantoHay {
  skuId: string;
  /** Corta: «2XL / Beige». */
  variante: string;
  cantidad: number | null;
}

/** Una observación de la solicitud: de despacho o de quien la pidió. */
export interface MensajeCuantoHay {
  id: string;
  autor: string | null;
  deDespacho: boolean;
  texto: string;
  creadoEn: string;
}

export const MAX_MENSAJE = 1000;

/** El nombre corto de una variante: sus opciones («2XL / Beige») o, sin ellas, lo que sigue a « · » en el nombre («Faja Body Kim · M» → «M»). */
export function nombreVariante(opciones: unknown, nombre: string): string {
  if (opciones && typeof opciones === "object" && !Array.isArray(opciones)) {
    const valores = Object.values(opciones as Record<string, unknown>)
      .map((v) => (typeof v === "string" || typeof v === "number" ? String(v).trim() : ""))
      .filter(Boolean);
    if (valores.length) return valores.join(" / ");
  }
  const i = nombre.lastIndexOf(" · ");
  return (i >= 0 ? nombre.slice(i + 3) : nombre).trim() || nombre;
}

/**
 * Las cantidades por variante que manda despacho: una por cada variante del producto (las de `validas`), cada una un entero de 0 a 1.000.000.
 * Faltar una, repetir o mandar una que no es del producto es error. Devuelve la lista y el total.
 */
export function leerCantidadesVariantes(v: unknown, validas: { skuId: string; variante: string }[]): { lista: { sku_id: string; variante: string; cantidad: number }[]; total: number } | { error: string } {
  if (!Array.isArray(v)) return { error: "Escribe la cantidad de cada variante." };
  const por = new Map<string, number>();
  for (const x of v) {
    const id = x && typeof x === "object" ? (x as { skuId?: unknown }).skuId : null;
    if (typeof id !== "string" || !validas.some((w) => w.skuId === id) || por.has(id)) return { error: "Una de las variantes no es de este producto: recarga la página." };
    const n = leerCantidad((x as { cantidad?: unknown }).cantidad);
    if (n === null) return { error: "Escribe la cantidad de cada variante (un número entero, 0 si no hay)." };
    por.set(id, n);
  }
  const faltan = validas.filter((w) => !por.has(w.skuId));
  if (faltan.length) return { error: `Falta la cantidad de ${faltan.slice(0, 3).map((f) => f.variante).join(", ")}${faltan.length > 3 ? "…" : ""} (0 si no hay).` };
  const lista = validas.map((w) => ({ sku_id: w.skuId, variante: w.variante, cantidad: por.get(w.skuId)! }));
  return { lista, total: lista.reduce((s, x) => s + x.cantidad, 0) };
}

/** «M 4 · L 2 · XL 0»: el detalle por variante para el aviso y la lista. */
export function detalleVariantes(lista: { variante: string; cantidad: number | null }[]): string {
  return lista.map((x) => `${x.variante} ${x.cantidad === null ? "—" : x.cantidad.toLocaleString("es-PA")}`).join(" · ");
}

/** La observación, limpia: sin espacios de más al principio y al final, hasta 1000 caracteres; vacía = null. */
export function limpiarMensaje(v: unknown): string | null {
  if (typeof v !== "string") return null;
  const t = v.replace(/[ \t]+/g, " ").replace(/\n{3,}/g, "\n\n").trim().slice(0, MAX_MENSAJE);
  return t || null;
}

/** El aviso «Para ti» de una observación: «Observación de Yiletsi · Body Viral» o «Nicol responde · Body Viral». */
export function avisoMensaje(p: { producto: string }, texto: string, quien: string, deDespacho: boolean): { titulo: string; texto: string } {
  return {
    titulo: `${deDespacho ? `Observación de ${quien}` : `${quien} responde`} · ${p.producto}`.slice(0, 300),
    texto: texto.slice(0, 600),
  };
}

// ── Variantes ordenadas por color y talla (1 dic 2026, pedido de Yiletsi: «Negro S, Negro M, Beige S, Beige M…») ──

const ORDEN_TALLAS = ["XXS", "XS", "S", "M", "L", "XL", "2XL", "3XL", "4XL", "5XL", "6XL"];
/** XXL = 2XL, XXXL = 3XL. */
const normalTalla = (t: string) => t.toUpperCase().replace(/^XXXL$/, "3XL").replace(/^XXL$/, "2XL");
const esTalla = (t: string) => ORDEN_TALLAS.includes(normalTalla(t)) || /^\d{1,3}([.,]\d)?$/.test(t.trim());

/** La talla y el color de una variante por su nombre corto («Negro / S», «2XL», «Beige / 2XL»): la parte que es talla y lo demás es el color. */
export function partesVariante(variante: string): { color: string | null; talla: string | null } {
  const partes = variante.split(" / ").map((p) => p.trim()).filter(Boolean);
  const i = partes.findIndex(esTalla);
  const talla = i >= 0 ? partes[i] : null;
  const color = partes.filter((_, k) => k !== i).join(" / ") || null;
  return { color, talla };
}

const posTalla = (t: string | null) => {
  if (!t) return 999;
  const k = ORDEN_TALLAS.indexOf(normalTalla(t));
  if (k >= 0) return k;
  const n = Number(t.replace(",", "."));
  return Number.isFinite(n) ? 100 + n : 500;
};

/**
 * Las variantes agrupadas por color (en orden alfabético; las que no tienen color, al final como «Sin color») y, dentro de cada color, por talla de menor
 * a mayor (XS, S, M, L, XL, 2XL…; las numéricas por número). Sin tallas ni colores, un solo grupo en el orden de siempre.
 */
export function agruparVariantes<T extends { variante: string }>(lista: T[]): { color: string | null; variantes: T[] }[] {
  const grupos = new Map<string, T[]>();
  for (const v of lista) {
    const { color } = partesVariante(v.variante);
    const k = color ?? "";
    grupos.set(k, [...(grupos.get(k) ?? []), v]);
  }
  return [...grupos.entries()]
    .sort(([a], [b]) => (a === "" ? 1 : b === "" ? -1 : a.localeCompare(b, "es")))
    .map(([k, vs]) => ({
      color: k || null,
      variantes: [...vs].sort((x, y) => posTalla(partesVariante(x.variante).talla) - posTalla(partesVariante(y.variante).talla) || x.variante.localeCompare(y.variante, "es")),
    }));
}

/** Las variantes en el orden de `agruparVariantes`, una detrás de otra (para el detalle «Beige S 2 · Beige M 4…»). */
export const ordenarVariantes = <T extends { variante: string }>(lista: T[]): T[] => agruparVariantes(lista).flatMap((g) => g.variantes);
