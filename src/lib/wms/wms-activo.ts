// Las etiquetas «Stock actualizado» y «WMS» de un producto (24 dic 2026, pedido de Jhokser). «Stock actualizado»: el producto se contó en una bodega (Levantamiento). El WMS se enciende
// producto por producto con un conteo posterior a `WMS_ACTIVO_DESDE` (hoy apagado): el sistema parte de ese conteo. En la bodega de la que salen las tiendas (Despacho Plaza 100) además descuenta lo que salga de los pedidos después
// (`salidas-venta-servidor.ts`); en las demás bodegas el WMS lleva su inventario. Aquí está lo que dice cada etiqueta, sin red, con prueba.

import { formatearFecha } from "@/lib/formato";

/**
 * Desde cuándo cuenta un conteo para la etiqueta «Stock actualizado» (24 dic 2026, pedido de Jhokser): los conteos anteriores (el general del 7 dic, los de noviembre en Costa Rica)
 * dejan el stock «desactualizado», porque desde esas fechas no están registrados todos los movimientos de las tiendas. AAAA-MM-DD, hora de Panamá.
 */
export const STOCK_ACTUALIZADO_DESDE = "2026-12-24";

/**
 * Desde cuándo un conteo ENCIENDE el WMS de su producto: etiqueta «WMS» y descuento automático de lo que salga de los pedidos de las tiendas. **Apagado (null) hasta que
 * Jhokser confirme que Alex terminó la reportería** (24 dic 2026): entonces se pone esa fecha y cada producto se activa con su primer conteo desde ese día (no con uno anterior).
 * Mientras sea null no se descuenta nada solo y todo queda en sombra (solo se anota).
 */
export const WMS_ACTIVO_DESDE = null as string | null;

/**
 * ¿Se puede encender «Reservar al confirmar» en Salidas por venta? (Desde el 28 dic 2026 la reserva no es al confirmar sino al asignar delivery o guía, y se enciende con `WMS_ACTIVO_DESDE`.) **Apagado (false) hasta que Jhokser confirme que Alex terminó la reportería** (24 dic 2026), igual que `WMS_ACTIVO_DESDE`:
 * el botón no se ve y el servidor rechaza el cambio. Se enciende junto con el WMS.
 */
export const RESERVA_AL_CONFIRMAR_HABILITADA = false as boolean;

/** ¿Este conteo (su día, AAAA-MM-DD) deja el stock «actualizado»? */
export const conteoVigente = (dia: string): boolean => dia >= STOCK_ACTUALIZADO_DESDE;

/** ¿Este conteo enciende el WMS (el descuento automático) de su producto? */
export const descuentaDesde = (dia: string): boolean => WMS_ACTIVO_DESDE !== null && dia >= WMS_ACTIVO_DESDE;

/** Una bodega propia con su estado en el WMS. `ventas`: de ella salen las tiendas (`wms_tienda_bodega`), así que además lo que salga en sus pedidos se descuenta de un producto ya contado. */
export interface BodegaWms {
  bodegaId: string;
  nombre: string;
  ventas: boolean;
}

/** El último conteo de un producto en una bodega: el día (hora de Panamá) y quién lo hizo. */
export interface ConteoDeBodega {
  bodegaId: string;
  dia: string;
  por: string | null;
}

export interface ConteoNombrado {
  bodega: string;
  dia: string;
  por: string | null;
}

/** Lo que dice la etiqueta de un producto: su conteo en la bodega que más importa y, aparte, las demás donde también se contó. */
export interface WmsDeProducto extends ConteoNombrado {
  bodegaId: string;
  ventas: boolean;
  /** El conteo enciende el WMS (descuento automático); false mientras `WMS_ACTIVO_DESDE` esté apagado o el conteo sea anterior. */
  activo: boolean;
  otras: ConteoNombrado[];
}

/** El conteo del producto en cada bodega propia, de la que más importa (la de las tiendas, luego la más reciente) a la que menos; null si nunca se contó. */
export function wmsDeProducto(conteos: readonly ConteoDeBodega[] | undefined, bodegas: readonly BodegaWms[]): WmsDeProducto | null {
  // Un solo conteo por bodega: el más reciente.
  const ultimos = new Map<string, ConteoDeBodega>();
  for (const c of conteos ?? []) {
    if (!conteoVigente(c.dia)) continue;
    const antes = ultimos.get(c.bodegaId);
    if (!antes || c.dia > antes.dia) ultimos.set(c.bodegaId, c);
  }
  const hechos = [...ultimos.values()]
    .flatMap((c) => {
      const b = bodegas.find((x) => x.bodegaId === c.bodegaId);
      return b ? [{ b, c }] : [];
    })
    .sort((x, y) => Number(y.b.ventas) - Number(x.b.ventas) || (y.c.dia > x.c.dia ? 1 : y.c.dia < x.c.dia ? -1 : 0));
  if (!hechos.length) return null;
  const [{ b, c }, ...resto] = hechos;
  return { bodegaId: b.bodegaId, bodega: b.nombre, ventas: b.ventas, activo: descuentaDesde(c.dia), dia: c.dia, por: c.por, otras: resto.map((r) => ({ bodega: r.b.nombre, dia: r.c.dia, por: r.c.por })) };
}

const quien = (por: string | null) => (por ? ` por ${por}` : "");
const unConteo = (c: ConteoNombrado) => `${c.bodega} (${formatearFecha(c.dia)}${c.por ? ` · ${c.por}` : ""})`;

/** «Stock actualizado»: qué bodega se contó, cuándo y quién (sale al pasar el cursor). */
export function textoActualizado(bodega: string, dia: string, por: string | null): string {
  return `Stock actualizado en ${bodega}: contado el ${formatearFecha(dia)}${quien(por)}.`;
}

/** «WMS»: qué significa para este producto que su conteo encendió el WMS (solo se muestra con `activo`). */
export function textoWms(w: WmsDeProducto): string {
  const cuando = `se contó el ${formatearFecha(w.dia)}${quien(w.por)}`;
  const principal = w.ventas
    ? `WMS activo en ${w.bodega}: ${cuando}. Desde ese día, lo que salga en los pedidos de las tiendas se descuenta solo del inventario de esta bodega.`
    : `WMS activo en ${w.bodega}: ${cuando}. Desde ese día el WMS lleva el inventario de este producto en esta bodega. Las ventas de las tiendas se descuentan de la bodega que tiene una tienda asignada.`;
  return w.otras.length ? `${principal} También contado en ${w.otras.map(unConteo).join(", ")}.` : principal;
}

/** «WMS» de una bodega en la ficha (lo mismo que `textoWms`, con el conteo de esa bodega). */
export function textoWmsDeBodega(b: BodegaWms, c: ConteoDeBodega): string {
  return textoWms({ bodegaId: b.bodegaId, bodega: b.nombre, ventas: b.ventas, activo: descuentaDesde(c.dia), dia: c.dia, por: c.por, otras: [] });
}

/** Lo que la ficha de un producto sabe del WMS: las bodegas propias con su estado y, por producto (él y sus variantes), cuándo y quién lo contó en cada una. */
export interface WmsDeFicha {
  bodegas: BodegaWms[];
  conteos: Record<string, ConteoDeBodega[]>;
}

/** Los productos con variantes: cuántas ya se contaron (`contadas`) y cuántas de ellas ya tienen el WMS encendido (`activas`). */
export function resumenWmsDeVariantes(hijos: readonly { wms?: WmsDeProducto | null }[]): { contadas: number; activas: number; total: number } {
  return { contadas: hijos.filter((h) => !!h.wms).length, activas: hijos.filter((h) => h.wms?.activo).length, total: hijos.length };
}

export function textoWmsDeVariantes(r: { activas: number; total: number }, bodega: string): string {
  return r.activas === r.total
    ? `WMS: las ${r.total} variantes ya se contaron en ${bodega}.`
    : `WMS: ${r.activas} de ${r.total} variantes ya se contaron en ${bodega}. Las demás se descuentan cuando se cuenten.`;
}

export function textoContadasDeVariantes(r: { contadas: number; total: number }, bodega: string): string {
  return r.contadas === r.total ? `Stock actualizado: las ${r.total} variantes se contaron en ${bodega}.` : `Stock actualizado: ${r.contadas} de ${r.total} variantes se contaron en ${bodega}.`;
}

export type EstadoWmsDeLista = "contado" | "parcial" | "sin_contar";
export const ETIQUETA_ESTADO_WMS: Record<EstadoWmsDeLista, string> = { contado: "Actualizado", parcial: "Parcial (algunas variantes)", sin_contar: "Sin actualizar" };

/** Para filtrar la lista: un producto sin variantes está contado (stock actualizado) o no; uno con variantes, contado entero, parcial o sin contar. */
export function estadoWmsDeLista(f: { wms?: WmsDeProducto | null; variantes: readonly { wms?: WmsDeProducto | null }[] }): EstadoWmsDeLista {
  if (f.variantes.length === 0) return f.wms ? "contado" : "sin_contar";
  const r = resumenWmsDeVariantes(f.variantes);
  return r.contadas === 0 ? "sin_contar" : r.contadas === r.total ? "contado" : "parcial";
}
