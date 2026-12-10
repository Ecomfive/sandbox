// Anuncios Meta › ¿sigue siendo rentable? (27 nov 2026, pedido de Hernán). A la calculadora de costos (CPA real, envíos, operativo) se le suma lo que paga el cliente y lo que cuesta el producto, para saber cuánto deja
// cada venta entregada y hasta qué CPA de Meta se puede pagar sin perder. Por ahora **solo informa**: no cambia el CPA tope ni lo que el sistema recomienda apagar.
//
//   Venta    = lo que se cobra por pedido (el total de los pedidos entregados de un solo producto, en promedio).
//   Producto = costo por unidad × unidades del pedido. Un 2x1 o un «PACK 2» trae 2 unidades por oferta; con cantidad 2 o más, la cantidad ya cuenta unidades (`unidadesDeLinea`). El costo es el promedio de Compras (primero el del país); si no hay, el de la Matriz. Sin flete ni IVA.
//   Queda para anuncios por venta entregada = venta − producto − envíos − operativo.
//   CPA de Meta para no perder = eso × % de envío × % de entrega (el CPA real es el de Meta ÷ envío ÷ entrega).
//   Ganancia por venta entregada = venta − producto − costo por venta entregada (CPA real + envíos + operativo).
// Lógica pura, con prueba.

import { enviosPorVenta, impuestoDe, type CostoDeVenta, type CostosOperacion } from "./costos-operacion";
import { esSuplementoDeCampana } from "./suplementos";
import { DIAS_RECIENTES } from "./ventana";

export type FuenteCosto = "hoja" | "compras_pais" | "compras_todos" | "matriz";

export const NOMBRE_FUENTE: Record<FuenteCosto, string> = {
  hoja: "costo puesto de Costos de producto (compra, impuestos, envío y financiamiento)",
  compras_pais: "costo promedio de Compras del país",
  compras_todos: "costo promedio de Compras (todos los países)",
  matriz: "costo de la Matriz (puede estar desactualizado)",
};

/** Lo que se sabe de la venta y el costo de un producto de las campañas, por pedido, con los pedidos de la tienda. */
export interface EconomiaProducto {
  clave: string;
  /** Pedidos entregados de un solo producto con los que se calcula. */
  pedidos: number;
  /** Lo que paga el cliente por pedido, en promedio. */
  venta: number | null;
  /** Unidades por pedido, en promedio (un 2x1 cuenta 2). */
  unidades: number | null;
  /** Costo por unidad del producto (el más usado en sus pedidos). */
  costoUnitario: number | null;
  /** Costo del producto por pedido, en promedio (solo de los pedidos que se pudieron costear). */
  costoProducto: number | null;
  /** De cuántos de esos pedidos se sabe el costo. */
  costeados: number;
  fuente: FuenteCosto | null;
  /** Cuántos pedidos entregados hay, de qué fecha a qué fecha son los usados y si, por haber pocos entregados, se usaron también los que siguen en camino. Un análisis guardado antes no lo trae. */
  entregados?: number;
  desde?: string | null;
  hasta?: string | null;
  conPendientes?: boolean;
  /** El precio publicado en la tienda, de un producto que todavía no tiene pedidos. */
  precioCatalogo?: number | null;
  /** De sus pedidos con zona, la parte que va a ciudad (0 a 1); null si casi ninguno la trae. */
  ciudad?: number | null;
}

/**
 * Cuántas unidades del producto suelto trae una línea por su nombre: 2 en un 2x1 («2x1», «2 x 1», «Compra 1 y lleva 1», «lleva 2»), N en un «PACK N», «pack de N» o «x N»; si no, 1. Hernán (27 nov 2026): un 2x1 siempre
 * cuenta como 2, aunque diga «lleva 2».
 */
export function unidadesPorNombre(nombre: string): number {
  const t = String(nombre ?? "").toLowerCase();
  if (/\b2\s*x\s*1\b|compra\s*1\s*y\s*lleva|lleva\s*1\s*gratis/.test(t)) return 2;
  const pack = /\bpack\s*(?:de\s*)?-?\s*(\d{1,2})\b/.exec(t) ?? /\bx\s*(\d{1,2})\b(?!\s*\d)/.exec(t);
  const n = pack ? Number(pack[1]) : 1;
  return n >= 2 && n <= 12 ? n : 1;
}

/**
 * Las unidades del producto suelto de una línea de un «2x1» o de un pack del mismo producto (30 nov 2026, regla de Jhokser). `porOferta` es lo que trae una oferta (2 en un 2x1) y `esPack`, que la línea va unida al pack.
 * Con cantidad 2 o más, la cantidad ya son unidades. Con cantidad 1 son 2 en un 2x1 o pack de 2, las del pack si va unida a él y, si no, una.
 */
export function unidadesDeLinea(cantidad: number, porOferta: number, esPack = false): number {
  if (porOferta <= 1 || cantidad >= 2) return cantidad;
  return porOferta === 2 || esPack ? cantidad * porOferta : cantidad;
}

/** Un pedido de un solo producto, ya con sus unidades contadas y su costo (null si no se sabe). */
export interface PedidoEconomia {
  venta: number;
  unidades: number;
  costo: number | null;
  fuente: FuenteCosto | null;
  costoUnitario: number | null;
}

const redondear = (n: number) => Math.round(n * 100) / 100;

/** El promedio de los pedidos de un producto. La fuente es la que más pedidos costeó. */
export function economiaDe(clave: string, pedidos: readonly PedidoEconomia[]): EconomiaProducto {
  const validos = pedidos.filter((p) => p.venta > 0 && p.unidades > 0);
  const n = validos.length;
  const conCosto = validos.filter((p) => p.costo !== null && p.costo > 0);
  const fuentes = new Map<FuenteCosto, number>();
  const unitarios = new Map<number, number>();
  for (const p of conCosto) {
    if (p.fuente) fuentes.set(p.fuente, (fuentes.get(p.fuente) ?? 0) + 1);
    if (p.costoUnitario !== null) unitarios.set(p.costoUnitario, (unitarios.get(p.costoUnitario) ?? 0) + 1);
  }
  const masUsado = <K>(m: Map<K, number>): K | null => [...m].sort((a, b) => b[1] - a[1])[0]?.[0] ?? null;
  return {
    clave,
    pedidos: n,
    venta: n ? redondear(validos.reduce((t, p) => t + p.venta, 0) / n) : null,
    unidades: n ? Math.round((validos.reduce((t, p) => t + p.unidades, 0) / n) * 100) / 100 : null,
    costoUnitario: masUsado(unitarios),
    costoProducto: conCosto.length ? redondear(conCosto.reduce((t, p) => t + (p.costo ?? 0), 0) / conCosto.length) : null,
    costeados: conCosto.length,
    fuente: masUsado(fuentes),
  };
}

/** Con menos pedidos que estos, la venta y el costo de un producto no son de fiar y no se muestran. */
export const MIN_PEDIDOS_RENTABILIDAD = 5;

export interface Rentabilidad {
  venta: number;
  producto: number;
  /** Lo que queda para pagar anuncios por cada venta entregada (venta − producto − envíos − operativo). */
  paraAnuncios: number;
  /** El CPA de Meta más alto con el que no se pierde (0 si se pierde aunque el anuncio fuera gratis). */
  cpaParaNoPerder: number;
  /** Lo que queda por venta entregada con el CPA de ahora (negativo = se pierde); null sin CPA. */
  ganancia: number | null;
  /** El CPA de ahora pasa del límite para no perder. */
  pierde: boolean;
  /** Un suplemento no se vende por debajo de $29.99. */
  suplemento?: boolean;
  /** El CPA de Meta más alto que todavía deja la utilidad mínima por venta entregada; solo si Finanzas escribió una. */
  cpaMaximo?: number;
}

/** El CPA de Meta más alto que deja la utilidad mínima (`reserva`) por venta entregada; undefined si no se escribió una. */
export function cpaMaximoDe(paraAnuncios: number, envio: number, entrega: number, c: CostosOperacion): number | undefined {
  return (c.reserva ?? 0) > 0 ? redondear(Math.max(0, (paraAnuncios - (c.reserva ?? 0)) * envio * entrega)) : undefined;
}

/** Cuánto deja cada venta entregada y hasta qué CPA de Meta no se pierde. Null si faltan la venta, el costo, el % de envío o el de entrega, o si hay muy pocos pedidos. */
export function rentabilidadDe(e: EconomiaProducto | null | undefined, envio: number | null, entrega: number | null, c: CostosOperacion, costoVenta: CostoDeVenta | null): Rentabilidad | null {
  if (!e || e.pedidos < MIN_PEDIDOS_RENTABILIDAD || e.venta === null || e.costoProducto === null) return null;
  if (envio === null || entrega === null || envio <= 0 || entrega <= 0) return null;
  const envios = enviosPorVenta(c, entrega, { venta: e.venta, producto: e.costoProducto, ciudad: e.ciudad });
  const impuesto = impuestoDe(c, e.venta);
  const paraAnuncios = e.venta - impuesto - e.costoProducto - envios - c.operativo;
  const cpaParaNoPerder = Math.max(0, paraAnuncios * envio * entrega);
  const ganancia = costoVenta ? e.venta - impuesto - e.costoProducto - costoVenta.total : null;
  const cpaMaximo = cpaMaximoDe(paraAnuncios, envio, entrega, c);
  return {
    venta: e.venta,
    producto: e.costoProducto,
    paraAnuncios: redondear(paraAnuncios),
    cpaParaNoPerder: redondear(cpaParaNoPerder),
    ganancia: ganancia === null ? null : redondear(ganancia),
    pierde: ganancia !== null && ganancia < 0,
    suplemento: esSuplementoDeCampana(e.clave),
    ...(cpaMaximo === undefined ? {} : { cpaMaximo }),
  };
}

// ───────────────────────── La rentabilidad en las recomendaciones (27 nov 2026, pedido de Hernán) ─────────────────────────
// Con la venta, el costo del producto, los envíos y la entrega de cada producto, las sugerencias, «Por qué empeora» y las fichas avisan cuándo hay que tener más cuidado. Solo informa: el tope y lo que se recomienda
// apagar no cambian.

/** Lo que hace falta de un producto para saber cuánto deja una venta con cualquier CPA. */
export interface LimiteProducto {
  venta: number;
  producto: number;
  /** Lo que queda para anuncios por venta entregada (venta − producto − envíos − operativo). */
  paraAnuncios: number;
  envio: number;
  entrega: number;
  cpaParaNoPerder: number;
  fuente: FuenteCosto | null;
  /** Unidades por pedido (un 2x1 cuenta 2). */
  unidades: number | null;
  /** Un suplemento no se vende por debajo de $29.99. */
  suplemento?: boolean;
  /** El CPA de Meta más alto que deja la utilidad mínima; solo si Finanzas escribió una. */
  cpaMaximo?: number;
  /** La parte de sus pedidos que va a ciudad. */
  ciudad?: number | null;
}

/** Desde esta parte del límite para no perder, el margen es fino. */
export const MARGEN_FINO = 0.85;

/** El límite de cada producto (por la llave de su nombre), con sus porcentajes o, si tiene pocos pedidos, los de la tienda. Solo los que tienen venta, costo y porcentajes. */
export function limitesDeProductos(
  economia: readonly EconomiaProducto[],
  tasasDe: (clave: string) => { envio: number | null; entrega: number | null },
  c: CostosOperacion,
): Map<string, LimiteProducto> {
  const salida = new Map<string, LimiteProducto>();
  for (const e of economia) {
    const t = tasasDe(e.clave);
    const r = rentabilidadDe(e, t.envio, t.entrega, c, null);
    if (!r || t.envio === null || t.entrega === null) continue;
    salida.set(e.clave, { venta: r.venta, producto: r.producto, paraAnuncios: r.paraAnuncios, envio: t.envio, entrega: t.entrega, cpaParaNoPerder: r.cpaParaNoPerder, fuente: e.fuente, unidades: e.unidades, suplemento: r.suplemento, ...(r.cpaMaximo === undefined ? {} : { cpaMaximo: r.cpaMaximo }), ciudad: e.ciudad ?? null });
  }
  return salida;
}

/** Cuánto deja (o pierde, si es negativo) cada venta entregada con ese CPA de Meta. */
export const dejaCon = (l: LimiteProducto, cpaMeta: number) => redondear(l.paraAnuncios - cpaMeta / (l.envio * l.entrega));

export type EstadoRentable = "pierde" | "margen_fino" | "sobre_tope_rentable" | "bien";

export const NOMBRE_ESTADO_RENTABLE: Record<EstadoRentable, string> = { pierde: "Pierde", margen_fino: "Margen fino", sobre_tope_rentable: "Sobre el tope, rentable", bien: "Bien" };

/** Cómo va un CPA frente al límite para no perder y al tope. */
export function estadoRentable(cpaMeta: number, tope: number, l: LimiteProducto): EstadoRentable {
  if (cpaMeta > l.cpaParaNoPerder) return "pierde";
  if (cpaMeta > tope) return "sobre_tope_rentable";
  if (l.cpaParaNoPerder > 0 && cpaMeta >= l.cpaParaNoPerder * MARGEN_FINO) return "margen_fino";
  // Con utilidad mínima escrita, pasar del CPA máximo ya es margen fino aunque no se pierda.
  if (l.cpaMaximo !== undefined && cpaMeta > l.cpaMaximo) return "margen_fino";
  return "bien";
}

export interface AvisoRentabilidad {
  estado: EstadoRentable;
  /** «alerta» si pierde; «info» lo demás. */
  tono: "alerta" | "info";
  titulo: string;
  texto: string;
}

const usd = (n: number) => `$${Math.abs(n).toFixed(2)}`;
const pct = (n: number) => `${Math.round(n * 100)} %`;

/** El aviso de rentabilidad de algo con ese CPA de Meta (`periodo`: «8 días», «16 días»…), con la utilidad bruta y las reglas de producto que no cumple. */
export function avisoRentabilidad(cpaMeta: number, tope: number, l: LimiteProducto, periodo = `${DIAS_RECIENTES} días`): AvisoRentabilidad {
  const a = avisoDeCpa(cpaMeta, tope, l, periodo);
  const incumple = reglasIncumplidas(l);
  const utilidad = ` Utilidad bruta ${conSigno(l.paraAnuncios)} por venta entregada (${pct(margenBruto(l))}).`;
  return { ...a, tono: incumple.length ? "alerta" : a.tono, texto: `${a.texto}${utilidad}${incumple.length ? ` ${textoDeIncumplidas(incumple)}` : ""}` };
}

function avisoDeCpa(cpaMeta: number, tope: number, l: LimiteProducto, periodo: string): AvisoRentabilidad {
  const estado = estadoRentable(cpaMeta, tope, l);
  const deja = dejaCon(l, cpaMeta);
  const base = `venta ${usd(l.venta)} · producto ${usd(l.producto)}${l.fuente === "matriz" ? " (Matriz)" : ""} · envía ${pct(l.envio)} · entrega ${pct(l.entrega)}`;
  if (estado === "pierde")
    return { estado, tono: "alerta", titulo: "Pierde:", texto: `con el CPA de ${periodo} (${usd(cpaMeta)}) cada venta entregada pierde ${usd(deja)}. El límite para no perder es ${usd(l.cpaParaNoPerder)}${l.cpaParaNoPerder < tope ? ", más bajo que el tope" : ""} (${base}).` };
  if (estado === "sobre_tope_rentable")
    return { estado, tono: "info", titulo: "Ojo con la rentabilidad:", texto: `aunque pasa del tope, cada venta entregada todavía deja ${usd(deja)} (no pierde hasta un CPA de ${usd(l.cpaParaNoPerder)}; ${base}). La regla del tope sigue; antes de cortar, mira si conviene rescatar lo que vende.` };
  if (estado === "margen_fino")
    return { estado, tono: "info", titulo: "Margen fino:", texto: `cada venta entregada deja solo ${usd(deja)}: ya va en el ${pct(cpaMeta / l.cpaParaNoPerder)} del límite para no perder (${usd(l.cpaParaNoPerder)}${l.cpaMaximo !== undefined ? `; el CPA máximo con la utilidad mínima es ${usd(l.cpaMaximo)}` : ""}; ${base}).` };
  return { estado, tono: "info", titulo: "Rentabilidad:", texto: `con el CPA de ${periodo} cada venta entregada deja ${usd(deja)}. No pierde hasta un CPA de ${usd(l.cpaParaNoPerder)} (${base}).` };
}

// ───────────────────────── Las reglas de los productos que se venden (3 dic 2026) ─────────────────────────
// Utilidad bruta por venta entregada = venta − producto − envíos (con las devoluciones) − costo operativo (`paraAnuncios`): los anuncios no se restan (decidido por Jhokser).

export const REGLAS_DE_PRODUCTO = { margenMinimo: 0.15, utilidadMinima: 4, precioMinimo: 22.99, precioMinimoSuplemento: 29.99 } as const;

const conSigno = (n: number) => `${n < 0 ? "−" : ""}${usd(n)}`;

type CifrasDeRegla = Pick<LimiteProducto, "venta" | "producto" | "paraAnuncios" | "suplemento">;

/** El precio por debajo del cual no se vende: $29.99 un suplemento (cueste lo que cueste), $22.99 lo demás. */
export const precioMinimoDe = (suplemento: boolean | undefined) => (suplemento ? REGLAS_DE_PRODUCTO.precioMinimoSuplemento : REGLAS_DE_PRODUCTO.precioMinimo);

export const margenBruto = (l: CifrasDeRegla) => (l.venta > 0 ? l.paraAnuncios / l.venta : 0);

/** Las reglas que un producto no cumple, en palabras; vacío si las cumple todas. */
export function reglasIncumplidas(l: CifrasDeRegla): string[] {
  const R = REGLAS_DE_PRODUCTO;
  const centavo = 0.005;
  const salida: string[] = [];
  const minimo = precioMinimoDe(l.suplemento);
  if (l.venta < minimo - centavo) salida.push(`se vende a ${usd(l.venta)}, menos de ${usd(minimo)}${l.suplemento ? " (mínimo de un suplemento)" : ""}`);
  if (l.paraAnuncios < R.utilidadMinima - centavo) salida.push(`deja ${conSigno(l.paraAnuncios)} de utilidad bruta, menos de $${R.utilidadMinima}`);
  if (margenBruto(l) < R.margenMinimo - 1e-9) salida.push(`su margen bruto es ${pct(margenBruto(l))}, menos de ${pct(R.margenMinimo)}`);
  if (l.paraAnuncios < l.producto - centavo) salida.push(`su utilidad bruta (${conSigno(l.paraAnuncios)}) no iguala lo que cuesta (${usd(l.producto)})`);
  return salida;
}

export const textoDeIncumplidas = (incumple: readonly string[]) => `No cumple las reglas de producto: ${incumple.join("; ")}.`;

/** Con menos de esta diferencia entre la venta de hoy y el precio más bajo posible, no hay nada que bajar. */
export const REBAJA_QUE_CUENTA = 1;

/**
 * El piso según a cuánto se vende hoy (7 dic 2026, regla del equipo): lo que se vende a $40 o más no baja de $35, y lo que se vende como un suplemento ($30 a $39) no baja de $29.99, sea o no suplemento.
 * `desde` deja medio dólar de holgura porque la venta es el promedio por pedido.
 */
export const PISOS_POR_PRECIO = [
  { desde: 39.5, piso: 35 },
  { desde: 29.5, piso: 29.99 },
] as const;

export const pisoPorPrecio = (venta: number, suplemento?: boolean) => Math.max(PISOS_POR_PRECIO.find((r) => venta >= r.desde)?.piso ?? 0, precioMinimoDe(suplemento));

/**
 * El precio por pedido más bajo con el que el producto sigue cumpliendo las reglas y todavía paga un CPA de Meta igual a su tope sin perder (7 dic 2026). Supone las mismas unidades por pedido y los mismos
 * costos, envío y entrega de hoy.
 */
export function precioMasBajo(l: CifrasDeRegla, envio: number, entrega: number, tope: number): number {
  const R = REGLAS_DE_PRODUCTO;
  // Lo que cuesta cada venta entregada sin anuncios: producto, envíos y operativo.
  const costos = l.venta - l.paraAnuncios;
  const piso = Math.max(pisoPorPrecio(l.venta, l.suplemento), costos + Math.max(R.utilidadMinima, l.producto), costos / (1 - R.margenMinimo), costos + tope / (envio * entrega));
  return Math.ceil(piso * 100 - 1e-6) / 100;
}

/** Lo que dejó una campaña en el periodo con su producto. Las ventas entregadas son estimadas: compras de Meta × % de envío × % de entrega. */
export interface CuentaDeCampana {
  envios: number;
  operativo: number;
  entregadas: number;
  ingresos: number;
  costoProducto: number;
  costoEnvios: number;
  costoOperativo: number;
  utilidadBruta: number;
  anuncios: number;
  ganancia: number;
  /** El CPA de Meta repartido entre las ventas que de verdad llegan; null sin compras. */
  cpaReal: number | null;
  gananciaPorVenta: number | null;
}

export function cuentaDeCampana(gasto: number, compras: number, l: LimiteProducto, c: CostosOperacion): CuentaDeCampana {
  const envios = enviosPorVenta(c, l.entrega, { venta: l.venta, producto: l.producto, ciudad: l.ciudad });
  const entregadas = compras * l.envio * l.entrega;
  const cpaReal = entregadas > 0 ? gasto / entregadas : null;
  return {
    envios: redondear(envios),
    operativo: c.operativo,
    entregadas: redondear(entregadas),
    ingresos: redondear(entregadas * l.venta),
    costoProducto: redondear(entregadas * l.producto),
    costoEnvios: redondear(entregadas * envios),
    costoOperativo: redondear(entregadas * c.operativo),
    utilidadBruta: redondear(entregadas * l.paraAnuncios),
    anuncios: redondear(gasto),
    ganancia: redondear(entregadas * l.paraAnuncios - gasto),
    cpaReal: cpaReal === null ? null : redondear(cpaReal),
    gananciaPorVenta: cpaReal === null ? null : redondear(l.paraAnuncios - cpaReal),
  };
}

/** El producto del que habla un hallazgo, según su llave («entrega:<producto>:mala», «tendencia:Producto:<nombre>:…»); null si no es de un producto. */
export function productoDeHallazgo(id: string): string | null {
  const m = /^(?:entrega:(.+):(?:mala|buena)|tendencia:Producto:(.+):[^:]+)$/.exec(id);
  return m?.[1] ?? m?.[2] ?? null;
}
