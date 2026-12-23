// Comunicación despacho › Novedades (10 dic 2026, pedido de Jhokser): lo que llegó distinto a lo pedido o con un comentario de despacho. Se calcula de
// lo que despacho confirma, producto por producto; lo gestionado vuelve a quedar pendiente si después cambia lo que llegó. Reglas puras, con prueba.

import type { Captura } from "./capturas-novedad";
import type { EnvioPedido, ItemPedido, PedidoInventario } from "./reglas";

/** Los días hacia atrás que se miran, también en pedidos ya archivados. */
export const DIAS_NOVEDADES = 90;

export interface Novedad {
  pedidoId: string;
  pedido: number;
  creadoEn: string;
  pedidoPorNombre: string | null;
  itemId: string;
  skuId: string;
  producto: string;
  codigo: string | null;
  pedida: number;
  /** Lo que despacho confirmó que llegó; null = todavía no confirma todo. */
  llego: number | null;
  /** Lo que escribió despacho («Deposito Externo: faltaron dos»). */
  comentarios: string[];
  gestion: { texto: string; por: string | null; en: string; /** Capturas o fotos de lo que se hizo. */ capturas?: Captura[] } | null;
  /** Lo que se está viendo: se guarda al gestionar. */
  huella: string;
}

/** La novedad de un producto de un pedido, o null si llegó como se pidió y sin comentarios (pura). */
export function novedadDeItem(pedido: Pick<PedidoInventario, "id" | "numero" | "estado" | "creadoEn" | "pedidoPorNombre">, it: ItemPedido, envios: EnvioPedido[]): Novedad | null {
  if (pedido.estado === "cancelado") return null;
  const suyos = envios.filter((e) => e.itemId === it.id);
  const confirmados = suyos.filter((e) => e.cantidadRecibida !== null);
  const todos = suyos.length > 0 && confirmados.length === suyos.length;
  const suma = confirmados.reduce((t, e) => t + (e.cantidadRecibida ?? 0), 0);
  const cero = it.novedadCero ?? null;
  // Sin envíos: un pedido ya entregado (los de antes) dice lo entregado en el propio producto.
  const sinEnvios = !suyos.length && pedido.estado === "recibido" && it.cantidadEntregada !== null;

  const comentarios = [
    ...(cero?.nota ? [`${cero.bodega}: ${cero.nota}`] : []),
    ...confirmados.filter((e) => e.nota).map((e) => `${e.bodega}: ${e.nota}`),
  ];
  const distinta =
    !!cero || confirmados.some((e) => e.cantidadRecibida !== e.cantidadEnviada) || (todos && suma !== it.cantidadPedida) || (sinEnvios && it.cantidadEntregada !== it.cantidadPedida);
  if (!distinta && !comentarios.length) return null;

  const llego = suyos.length ? (todos ? suma : confirmados.length ? suma : null) : (it.cantidadEntregada ?? (cero ? 0 : null));
  const huella = [it.cantidadPedida, llego ?? "-", ...comentarios].join("|").slice(0, 600);
  const capturas = it.novedadAdjuntos ?? [];
  const gestion = it.novedadGestionadaEn && it.novedadHuella === huella ? { texto: it.novedadGestion ?? "", por: it.novedadGestionadaPor ?? null, en: it.novedadGestionadaEn, ...(capturas.length ? { capturas } : {}) } : null;
  return {
    pedidoId: pedido.id,
    pedido: pedido.numero,
    creadoEn: pedido.creadoEn,
    pedidoPorNombre: pedido.pedidoPorNombre,
    itemId: it.id,
    skuId: it.skuId,
    producto: it.producto,
    codigo: it.codigo,
    pedida: it.cantidadPedida,
    llego,
    comentarios,
    gestion,
    huella,
  };
}

/** Las novedades de los pedidos, la más nueva arriba (pura). */
export function novedadesDe(pedidos: PedidoInventario[]): Novedad[] {
  return pedidos.flatMap((p) => p.items.flatMap((it) => novedadDeItem(p, it, p.envios ?? []) ?? [])).sort((a, b) => b.creadoEn.localeCompare(a.creadoEn) || b.pedido - a.pedido);
}
