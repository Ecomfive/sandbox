import type { UsuarioActual } from "@/lib/auth";
import { campoVisible } from "./afinado";

/** El campo «Costos y márgenes» de los módulos de tienda que se pueden afinar. */
export const CAMPO_COSTOS_TIENDA = "costos";
const MODULOS_CON_COSTOS = ["tienda-reporteria", "tienda-pedidos"];

/**
 * ¿Ve los costos y márgenes de las tiendas? (30 dic 2026, pedido de María José: Carmen concilia y revisa la Reportería sin verlos.) Oculto en uno de los dos módulos, oculto en todos: el
 * costo de un pedido sale en la Reportería, en la ficha del pedido y en el Dashboard. No se manda al navegador.
 */
export const veCostosDeTienda = (u: Pick<UsuarioActual, "afinado">): boolean => MODULOS_CON_COSTOS.every((m) => campoVisible(u.afinado[m], CAMPO_COSTOS_TIENDA));
