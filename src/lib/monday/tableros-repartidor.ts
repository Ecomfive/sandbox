// Qué tableros de Monday son de un delivery (30 dic 2026). Regla pura; prueba en `tableros-repartidor.test.ts`.

import { REPARTIDOR_PRUEBA } from "@/lib/despacho/etiquetas";
import { nombreRepartidor } from "@/lib/despacho/panel-repartidor";

export interface TableroRegistrado {
  tablero_id: string;
  nombre: string;
  prueba: boolean;
  ultima_lectura: string | null;
}

/** Cada cuánto se vuelve a leer en Monday el tablero de un delivery cuando él lo pide. */
export const ENFRIAMIENTO_REPARTIDOR_MS = 60_000;

/**
 * Los tableros de un delivery: los que ya le dieron filas (`conFilas`) y los que llevan su nombre (uno nuevo todavía no tiene filas). El de prueba es solo
 * de la cuenta de prueba, y la cuenta de prueba solo lee ese.
 */
export function tablerosDelRepartidor(tableros: readonly TableroRegistrado[], couriers: readonly string[], conFilas: ReadonlySet<string>): TableroRegistrado[] {
  const claves = new Set(couriers.map((c) => nombreRepartidor(c)).filter(Boolean));
  const dePrueba = claves.has(nombreRepartidor(REPARTIDOR_PRUEBA));
  return tableros.filter((t) => (t.prueba || dePrueba ? t.prueba && dePrueba : conFilas.has(t.tablero_id) || claves.has(nombreRepartidor(t.nombre))));
}

/** Los que ya toca volver a leer. */
export const porLeer = (tableros: readonly TableroRegistrado[], ahora: number): TableroRegistrado[] =>
  tableros.filter((t) => !t.ultima_lectura || ahora - Date.parse(t.ultima_lectura) >= ENFRIAMIENTO_REPARTIDOR_MS);
