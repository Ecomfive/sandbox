// Comprobantes de los movimientos entre países y de los préstamos del grupo (migración 1226). Parte pura, con prueba en
// `comprobantes-grupo.test.ts`: qué rutas valen, cómo se lee la lista guardada y cómo queda al agregar o quitar.

export const CARPETA_GRUPO = "grupo/movimientos/";
export const MAX_COMPROBANTES_GRUPO = 10;

export interface ComprobanteGrupo {
  ruta: string;
  nombre: string;
  tipo: string;
}

export const rutaDeGrupo = (ruta: unknown): ruta is string =>
  typeof ruta === "string" && ruta.startsWith(CARPETA_GRUPO) && ruta.length > CARPETA_GRUPO.length && !ruta.includes("..") && ruta.length <= 300 && /^[A-Za-z0-9._/-]+$/.test(ruta);

export const nombreComprobante = (v: unknown) => (typeof v === "string" ? v.trim().slice(0, 120) : "") || "comprobante";

/** La lista guardada en la base; lo que no tenga una ruta válida se ignora. */
export function leerComprobantes(v: unknown): ComprobanteGrupo[] {
  if (!Array.isArray(v)) return [];
  return v.flatMap((x) => {
    const c = x as { ruta?: unknown; nombre?: unknown; tipo?: unknown } | null;
    return c && rutaDeGrupo(c.ruta) ? [{ ruta: c.ruta, nombre: nombreComprobante(c.nombre), tipo: typeof c.tipo === "string" ? c.tipo : "" }] : [];
  });
}

const lista = (v: unknown): unknown[] | null => {
  if (v === null || v === undefined || v === "") return [];
  if (typeof v !== "string" || v.length > 20_000) return null;
  try {
    const x: unknown = JSON.parse(v);
    return Array.isArray(x) ? x : null;
  } catch {
    return null;
  }
};

/** Lo que manda la ficha: los archivos recién subidos y las rutas que se quitan (los dos como JSON). */
export function leerCambiosComprobantes(nuevos: unknown, quitar: unknown): { nuevos: { ruta: string; nombre: string }[]; quitar: string[] } | { error: string } {
  const n = lista(nuevos);
  const q = lista(quitar);
  if (!n || !q) return { error: "Los comprobantes no son válidos." };
  const salida: { ruta: string; nombre: string }[] = [];
  for (const x of n) {
    const c = x as { ruta?: unknown; nombre?: unknown } | null;
    if (!c || !rutaDeGrupo(c.ruta)) return { error: "Los comprobantes no son válidos." };
    if (!salida.some((s) => s.ruta === c.ruta)) salida.push({ ruta: c.ruta, nombre: nombreComprobante(c.nombre) });
  }
  if (!q.every(rutaDeGrupo)) return { error: "Los comprobantes no son válidos." };
  if (salida.length > MAX_COMPROBANTES_GRUPO) return { error: `Máximo ${MAX_COMPROBANTES_GRUPO} comprobantes por movimiento.` };
  return { nuevos: salida, quitar: q as string[] };
}

/** Cómo queda la lista: lo que había sin lo que se quita, más lo nuevo. `sobran`: lo que se quitó de verdad (para borrar el archivo). */
export function aplicarCambios(antes: ComprobanteGrupo[], nuevos: ComprobanteGrupo[], quitar: string[]): { lista: ComprobanteGrupo[]; sobran: string[] } | { error: string } {
  const quedan = antes.filter((c) => !quitar.includes(c.ruta));
  const lista = [...quedan, ...nuevos.filter((c) => !quedan.some((q) => q.ruta === c.ruta))];
  if (lista.length > MAX_COMPROBANTES_GRUPO) return { error: `Máximo ${MAX_COMPROBANTES_GRUPO} comprobantes por movimiento.` };
  return { lista, sobran: antes.filter((c) => quitar.includes(c.ruta)).map((c) => c.ruta) };
}

/**
 * ¿Se puede cambiar todo el movimiento? Solo lo escrito a mano o traído del Excel. Lo que nace de un pago de Financiamientos,
 * del libro, de ClickUp o del portal (interés, neteo) se cambia en su origen: aquí solo su soporte y sus comprobantes.
 */
export const seEditaEntero = (m: { origen: string; financiamiento: string | null; vinculoDe: string | null; pagoId: string | null }) =>
  (m.origen === "manual" || m.origen === "excel") && !m.financiamiento && !m.vinculoDe && !m.pagoId;
