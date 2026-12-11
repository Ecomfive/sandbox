// Libro › Borrados (10 dic 2026): lo que se borró del libro queda en `fin_movimientos_borrados` (migración 1001) con la fila
// completa. Aquí está lo puro de su pantalla: quién lo borró, si se puede devolver y con qué datos. Con prueba.

/** De dónde vino el borrado, por el rol de la base que lo hizo. */
export function quienBorro(rol: string | null): string {
  if (rol === "service_role") return "El sistema (una pantalla, una importación o una tarea)";
  if (rol === "postgres" || rol === "supabase_admin") return "El editor SQL de Supabase";
  return rol ? `Rol «${rol}»` : "Sin dato";
}

export interface BorradoParaRevisar {
  movimientoId: string;
  /** «2026-12-01». */
  periodo: string | null;
  origenClave: string | null;
}

/**
 * Por qué un borrado no se puede devolver al libro (null = sí se puede): ya está de vuelta, su mes ya se cerró o el
 * sistema ya volvió a crear ese mismo movimiento (misma clave de origen).
 */
export function motivoNoRestaura(b: BorradoParaRevisar, existentes: ReadonlySet<string>, clavesVivas: ReadonlySet<string>, cerrados: ReadonlySet<string>): string | null {
  if (existentes.has(b.movimientoId)) return "Ya está en el libro.";
  if (!b.periodo) return "El registro no guardó el mes del movimiento.";
  if (cerrados.has(b.periodo.slice(0, 10))) return `El mes ${b.periodo.slice(0, 7)} ya está cerrado: reábrelo en Cierre de mes para devolverlo.`;
  if (b.origenClave && clavesVivas.has(b.origenClave)) return "El sistema ya volvió a crear este movimiento: devolverlo lo duplicaría.";
  return null;
}

/** Columnas que no se copian al devolver: las pone la base. */
const NO_SE_COPIAN = new Set(["actualizado_en"]);

/** La fila guardada, lista para volver a insertarse con su mismo id. Devuelve null si no es una fila del libro. */
export function filaParaRestaurar(fila: unknown): Record<string, unknown> | null {
  if (!fila || typeof fila !== "object" || Array.isArray(fila)) return null;
  const f = fila as Record<string, unknown>;
  if (typeof f.id !== "string" || typeof f.periodo !== "string" || typeof f.unidad_id !== "string" || f.monto === null || f.monto === undefined) return null;
  const salida: Record<string, unknown> = {};
  for (const [k, v] of Object.entries(f)) if (!NO_SE_COPIAN.has(k)) salida[k] = v;
  return salida;
}

/** El error de la base al devolver una fila, en palabras. */
export function errorAlRestaurar(mensaje: string): string {
  if (/foreign key|violates foreign/i.test(mensaje)) return "No se pudo devolver: su tienda, su tipo o su cuenta ya no existen en el libro.";
  if (/duplicate key|unique/i.test(mensaje)) return "No se pudo devolver: ya hay un movimiento igual en el libro.";
  if (/generated|non-DEFAULT|column .* does not exist|Could not find/i.test(mensaje)) return "No se pudo devolver: el libro cambió de forma desde que se borró. Hay que devolverlo a mano.";
  return `No se pudo devolver: ${mensaje}`;
}
