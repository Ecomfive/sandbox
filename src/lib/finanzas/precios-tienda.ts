// El precio de venta de un producto a una tienda, con su historial (24 dic 2026, pedido de María José para ClickSi): cada precio vale
// desde una fecha, no se borra el anterior y cada pedido toma el vigente a su fecha. Lógica pura: sirve en el servidor y en el cliente.

export interface PrecioVigencia {
  /** null = desde ese día el producto dejó de tener precio. */
  precio: number | null;
  /** «AAAA-MM-DD»: el primer día en que vale. */
  desde: string;
  /** Quién lo puso. */
  por: string | null;
}

/** Del más nuevo al más viejo. */
export const ordenarHistorial = (h: PrecioVigencia[]): PrecioVigencia[] => [...h].sort((a, b) => b.desde.localeCompare(a.desde));

/** El precio que valía en una fecha: el de la vigencia más reciente que ya había empezado. Sin ninguna, null (no se adivina). */
export function precioVigente(historial: PrecioVigencia[], fecha: string): number | null {
  const v = ordenarHistorial(historial).find((p) => p.desde <= fecha);
  return v ? v.precio : null;
}

export type CambioDePrecio = { tipo: "nada" } | { tipo: "guardar"; desde: string; precio: number | null } | { tipo: "borrar"; desde: string };

/**
 * Qué hay que hacer al escribir `precio` con vigencia `desde`:
 *  · en una fecha que ya tiene precio, lo corrige (vacío: quita solo esa vigencia y vuelve a valer la anterior);
 *  · en otra fecha, agrega una vigencia nueva (vacío: desde ese día no hay precio);
 *  · si no cambia nada de lo que ya valía ese día, no hace nada.
 */
export function planearCambio(historial: PrecioVigencia[], desde: string, precio: number | null): CambioDePrecio {
  const exacta = historial.find((p) => p.desde === desde);
  if (exacta) {
    if (precio === null) return { tipo: "borrar", desde };
    return exacta.precio === precio ? { tipo: "nada" } : { tipo: "guardar", desde, precio };
  }
  return precioVigente(historial, desde) === precio ? { tipo: "nada" } : { tipo: "guardar", desde, precio };
}

/** El historial como queda después del cambio (lo mismo que hace la base). */
export function aplicarCambio(historial: PrecioVigencia[], cambio: CambioDePrecio, por: string | null): PrecioVigencia[] {
  if (cambio.tipo === "nada") return ordenarHistorial(historial);
  const resto = historial.filter((p) => p.desde !== cambio.desde);
  return ordenarHistorial(cambio.tipo === "borrar" ? resto : [...resto, { precio: cambio.precio, desde: cambio.desde, por }]);
}

const DIA_MS = 86_400_000;

/** Una fecha de vigencia aceptable: real, desde 2025 y no más de 60 días en el futuro. */
export function fechaDeVigenciaValida(desde: string, hoy: string): boolean {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(desde)) return false;
  const t = Date.parse(`${desde}T00:00:00Z`);
  if (!Number.isFinite(t) || new Date(t).toISOString().slice(0, 10) !== desde) return false;
  return desde >= "2025-01-01" && t <= Date.parse(`${hoy}T00:00:00Z`) + 60 * DIA_MS;
}
