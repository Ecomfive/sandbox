// Producto › tablero «Para decidir» (23 oct 2026, pedido de Hernán, al estilo de Gestión de IDs Dropi): lo que le falta a cada
// producto para venderse o comprarse. Cada punto es un valor del campo «Para decidir» de la lista (un producto puede tener
// varios) y una tarjeta que lo cuenta y filtra. Salvo «Winner sin comprar», solo cuentan los productos activos. Sin base ni
// React, con prueba.

/** Con menos unidades en Dropi el stock está bajo (la tarjeta «Sin stock en Dropi» lo dice aparte). */
export const STOCK_BAJO = 50;

import { prioridadDe, type Prioridad } from "@/lib/productos-test/automatico";

export type PuntoDecidir = "sin_foto" | "sin_conectar" | "sin_stock" | "stock_bajo" | "nunca_comprado" | "categoria_revisar" | "winner_sin_comprar" | "por_pedir";

export const ETIQUETA_PUNTO: Record<PuntoDecidir, string> = {
  sin_foto: "Sin foto",
  sin_conectar: "Sin conectar",
  sin_stock: "Sin stock en Dropi",
  stock_bajo: `Menos de ${STOCK_BAJO} u. en Dropi`,
  nunca_comprado: "Nunca comprado",
  categoria_revisar: "Categoría a revisar",
  winner_sin_comprar: "Winner sin comprar",
  por_pedir: "Por pedir",
};

/** Estados de un test que lo dan por ganador: «winner» y «enviado a compras» (el winner que ya se pasó a Compras). */
const ESTADOS_WINNER = new Set(["winner", "enviado_a_compras"]);

export interface ProductoParaDecidir {
  clase: string;
  foto: string | null;
  categoria: { revisar: boolean } | null;
  /** Órdenes de compra (sin las anuladas) en que está. */
  compras: { ordenes: number };
  /** Tiendas, productos de Dropi y pedidos con que está vinculado. */
  asociaciones: unknown[];
  /** Sus publicaciones en Gestión de IDs Dropi. */
  nombresDropi: unknown[];
  tests: { estado: string; cpa?: number | null }[];
  /**
   * Un pack o combo cuyos componentes ya se compraron todos (17 dic 2026): cuenta como comprado. La compra se hace del
   * producto simple (OC-1177 compró los parches; el winner era el 2x1) y el pack nunca tiene orden propia.
   */
  componentesComprados?: boolean;
  /** Alguien anotó que ya se compra con otro producto (migración 1041, 17 dic 2026): cuenta como comprado sin unir las fichas. */
  compradoComo?: { id: string } | null;
  /** Los países donde alguien decidió «Pedir» en «Dónde se vende» y todavía no hay compra de este producto en ese país (migración 1042). */
  porPedir?: { pais: string; cantidad: number | null }[];
  /** Unidades en Dropi según la última lectura (suma de sus publicaciones); null si no tiene publicación leída. */
  stockDropi: number | null;
}

/** Los puntos «Para decidir» de un producto. */
export function puntosParaDecidir(p: ProductoParaDecidir): PuntoDecidir[] {
  const puntos: PuntoDecidir[] = [];
  const sinComprar = p.compras.ordenes === 0 && !p.componentesComprados && !p.compradoComo;
  if (p.clase === "fisico") {
    if (!p.foto) puntos.push("sin_foto");
    if (!p.asociaciones.length && !p.nombresDropi.length) puntos.push("sin_conectar");
    if (p.stockDropi === 0) puntos.push("sin_stock");
    else if (p.stockDropi !== null && p.stockDropi < STOCK_BAJO) puntos.push("stock_bajo");
    if (sinComprar) puntos.push("nunca_comprado");
    if (!p.categoria || p.categoria.revisar) puntos.push("categoria_revisar");
  }
  // Un winner que nunca se compró, esté activo o todavía en test (los inactivos y descontinuados ya se descartaron).
  if ((p.clase === "fisico" || p.clase === "test") && sinComprar && p.tests.some((t) => ESTADOS_WINNER.has(t.estado))) puntos.push("winner_sin_comprar");
  if (p.porPedir?.length) puntos.push("por_pedir");
  return puntos;
}

/** El mejor CPA (el más bajo) de los tests ganadores del producto; null si no ganó ninguno o ninguno tiene CPA. */
export function cpaWinner(p: Pick<ProductoParaDecidir, "tests">): number | null {
  const cpas = p.tests.filter((t) => ESTADOS_WINNER.has(t.estado) && typeof t.cpa === "number").map((t) => t.cpa as number);
  return cpas.length ? Math.min(...cpas) : null;
}

/** La prioridad del winner por su mejor CPA, la misma de Test productos: ALTA con menos de $2, Normal de $2 a $4. */
export function prioridadWinner(p: Pick<ProductoParaDecidir, "tests">): Prioridad | null {
  return prioridadDe(cpaWinner(p));
}
