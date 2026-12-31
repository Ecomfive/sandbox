// App del delivery › las tiendas (31 dic 2026, pedido de María José): cada una con su color en toda la app y la ruta agrupada por tienda. Reglas puras, con prueba.

/** Oferfy verde, Kenku azul, Nuvo negro y ClickSi amarillo. En este orden sale también la ruta. */
export const COLOR_TIENDA: Record<string, string> = {
  OFERFY: "bg-[#15803d] text-white",
  KENKU: "bg-[#1d4ed8] text-white",
  NUVO: "bg-black text-white",
  CLICKSI: "bg-[#facc15] text-[#18181b]",
};

const ORDEN = Object.keys(COLOR_TIENDA);
export const claveTienda = (t: string | null | undefined): string => (t ?? "").trim().toUpperCase();

/** El color de una tienda; en otro espacio (o una tienda sin color propio), el morado de siempre. */
export const colorTienda = (tienda: string | null | undefined, principal: boolean): string => (principal && COLOR_TIENDA[claveTienda(tienda)]) || "bg-primario-suave text-[#5b2386]";

/**
 * Los pedidos juntos por tienda: primero todos los de Oferfy, luego Kenku, Nuvo y ClickSi; las demás después, por nombre, y los que no tienen tienda al
 * final. Dentro de cada tienda se respeta el orden en que vienen (el de las llamadas).
 */
export function agruparPorTienda<T extends { tienda: string | null }>(pedidos: readonly T[]): { tienda: string; pedidos: T[] }[] {
  const grupos = new Map<string, T[]>();
  for (const p of pedidos) grupos.set(claveTienda(p.tienda), [...(grupos.get(claveTienda(p.tienda)) ?? []), p]);
  const lugar = (t: string) => (t === "" ? ORDEN.length + 1 : ORDEN.includes(t) ? ORDEN.indexOf(t) : ORDEN.length);
  return [...grupos.entries()].sort(([a], [b]) => lugar(a) - lugar(b) || a.localeCompare(b)).map(([tienda, suyos]) => ({ tienda, pedidos: suyos }));
}
