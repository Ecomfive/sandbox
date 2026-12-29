// Tu Winner: «Ya lo compramos», marcado a mano (29 dic 2026, Hernán: «que quede en verde como los ya comprados, para ir reconociendo los que ya tenemos»).
// Es para lo que el sistema no reconoce solo por el nombre ni por la foto. Lógica pura, con prueba.

import type { TipoReferencia } from "@/lib/scraping/cruces";

/** Lo que se guarda en `tuwinner_productos.comprado_marcado` (migración 1258). */
export interface MarcaComprado {
  por: string;
  por_id: string;
  en: string;
}

/** Lo que cambia de un ganador al marcarlo. */
export interface Marcable {
  estado: "nuestro" | "tenemos" | "privado" | "no";
  comprado: boolean;
  pareceA: string | null;
  tipoRef: TipoReferencia | null;
  /** Quién lo marcó y cómo estaba antes, para poder deshacerlo. */
  marcado: { por: string; estado: "tenemos" | "privado" | "no"; pareceA: string | null; tipoRef: TipoReferencia | null } | null;
}

/** Lo pasa a «Ya comprado». Lo que ya es nuestro o ya dice «Ya comprado» queda igual; lo que tiene producto o test conserva su código. */
export function conMarca<T extends Marcable>(g: T, por: string): T {
  if (g.estado === "nuestro" || g.comprado) return g;
  return { ...g, estado: "tenemos", comprado: true, pareceA: null, tipoRef: g.tipoRef ?? "compra", marcado: { por, estado: g.estado, pareceA: g.pareceA, tipoRef: g.tipoRef } };
}

/** «Deshacer»: vuelve a como estaba. */
export function sinMarca<T extends Marcable>(g: T): T {
  if (!g.marcado) return g;
  return { ...g, estado: g.marcado.estado, comprado: false, pareceA: g.marcado.pareceA, tipoRef: g.marcado.tipoRef, marcado: null };
}
