// Cobros de tiendas › la tabla única (30 dic 2026, pedido de María José): el banco, Yappy y MiPOS con las mismas columnas, el mismo estado y una
// observación que dice de dónde salió la conciliación. Sin base ni React. Prueba en `cobros-vista.test.ts`.
import { centavos, MINIMO_PROPINA, plata, separarPropina, type PedidoCobrado } from "./cobros-tiendas";
import type { ComprobanteVista, LineaVista, PedidoVista, TransaccionVista } from "./cobros-tiendas-datos";

export type EstadoFila = "por_revisar" | "sistema" | "manual";
export const ESTADO_FILA: Record<EstadoFila, string> = { por_revisar: "Por revisar", sistema: "Conciliado · sistema", manual: "Conciliado · manual" };

/** Lo que Carmen escribe al conciliar a mano empieza así, para distinguirlo de lo que cruzó el sistema. */
export const PREFIJO_MANUAL = "MANUAL / ";
/** Escribió algo, y no solo el comienzo que ya venía puesto. */
export const observacionEscrita = (t: string): boolean => t.replace(/\s+/g, " ").trim().replace(/^MANUAL\s*\/?\s*/i, "").length >= 3;

const CRUCE = "Cruce automático";
const CUENTA_REPORTE = { yappy: "Yappy", mipos: "MiPOS" } as const;
const dia = (iso: string) => `${iso.slice(8, 10)}/${iso.slice(5, 7)}`;

export interface FilaCobro {
  id: string;
  /** El id de la cuenta del banco, «yappy» o «mipos». */
  cuenta: string;
  de: string;
  fecha: string;
  hora: string | null;
  referencia: string | null;
  tarjeta: string | null;
  monto: number;
  /** Solo los que ya son suyos: los propuestos se ven al abrirla. */
  pedidos: PedidoVista[];
  tienda: string | null;
  estado: EstadoFila;
  /** Lo que dice la transacción: la descripción del banco o lo que escribió el cliente. */
  nota: string | null;
  /** De dónde salió, lo que escribió la persona o qué le falta. */
  observacion: string | null;
  linea: LineaVista | null;
  transaccion: TransaccionVista | null;
}

const tiendasDe = (ps: readonly { tienda: string }[]): string | null => [...new Set(ps.map((p) => p.tienda))].join(" y ") || null;

/** «Conciliada a mano · MANUAL / …» → «MANUAL / …». */
const loEscrito = (motivo: string): string => motivo.replace(/^(Conciliada a mano|Conciliada con un ajuste|Confirmada por la persona) · /, "");

function observacionDeLinea(l: LineaVista, estado: EstadoFila): string | null {
  if (l.tipoIngreso) return [l.tipoIngreso, l.motivo].filter(Boolean).join(": ");
  if (estado === "manual") return loEscrito(l.motivo) || null;
  if (estado === "por_revisar") return l.motivo || null;
  // El cierre dice «Cierre de July Calle del 12/12, Kenku: el cierre, la boleta y el banco dicen $…»: basta el comienzo.
  if (l.metodo === "cierre") return l.motivo.split(/, |: /)[0] || null;
  if (l.metodo === "servientrega") return l.informe ? `Informe de Servientrega del ${dia(l.informe)}` : l.motivo;
  if (l.metodo === "transferencia" && l.pedidos.length === 1) return `Comprobante del asesor en el pedido #${l.pedidos[0].numero}`;
  return l.motivo || null;
}

/** «Pago incompleto: a #1234 le faltan $0.80 · …»: va primero, para que se vea en la tabla. */
export function conPagoIncompleto(pedidos: readonly Pick<PedidoVista, "numero" | "parcial" | "falta">[], observacion: string | null): string | null {
  const cortos = [...new Map(pedidos.filter((p) => p.parcial).map((p) => [p.numero, p])).values()];
  const aviso = cortos.length ? `Pago incompleto: ${cortos.map((p) => `a #${p.numero} le ${p.falta === 1 ? "falta" : "faltan"} ${plata(p.falta)}`).join(", ")}` : null;
  return [aviso, observacion].filter(Boolean).join(" · ") || null;
}

export function filaDeLinea(l: LineaVista, cuenta: string): FilaCobro {
  const hecha = l.estado === "conciliado" || l.estado === "otro_ingreso";
  const estado: EstadoFila = !hecha ? "por_revisar" : l.por === CRUCE && l.metodo !== "a_mano" ? "sistema" : "manual";
  const pedidos = l.pedidos.filter((p) => !p.propuesto);
  return { id: l.id, cuenta: l.cuentaId, de: cuenta, fecha: l.fecha, hora: null, referencia: l.referencia, tarjeta: null, monto: l.monto, pedidos, tienda: tiendasDe(pedidos) ?? l.tienda, estado, nota: l.descripcion || null, observacion: conPagoIncompleto(pedidos, observacionDeLinea(l, estado)), linea: l, transaccion: null };
}

export function filaDeTransaccion(t: TransaccionVista, origenDe: ReadonlyMap<string, ComprobanteVista["origen"]> = new Map()): FilaCobro {
  const [p] = t.pedidos;
  const estado: EstadoFila = !p ? "por_revisar" : p.por === CRUCE ? "sistema" : "manual";
  const deRepartidor = p?.comprobanteId ? origenDe.get(p.comprobanteId) === "reparto" : false;
  const observacion = !p
    ? (t.motivo ?? (t.lineaId ? null : "Su depósito todavía no aparece en el banco"))
    : estado === "manual"
      ? p.motivo
      : p.comprobanteId
        ? `Comprobante del ${deRepartidor ? "repartidor" : "asesor"} en el pedido #${p.numero}`
        : `El cobro trae el pedido #${p.numero}`;
  return { id: t.id, cuenta: t.fuente, de: CUENTA_REPORTE[t.fuente], fecha: t.fecha, hora: t.hora, referencia: t.referencia, tarjeta: t.ultimos4, monto: t.monto, pedidos: t.pedidos, tienda: tiendasDe(t.pedidos), estado, nota: t.comentario, observacion: conPagoIncompleto(t.pedidos, observacion), linea: null, transaccion: t };
}

/** A dónde lleva el enlace de una conciliación: el cierre del repartidor, la ficha del pedido o el detalle de la misma fila (su informe, su comprobante). */
export type OrigenFila = { a: "detalle" } | { a: "pedido"; ordenId: string } | { a: "cierre"; cierreId: string };

/** De dónde salió lo que concilió el sistema. Lo manual no tiene más origen que lo que escribió la persona: su pedido abre su ficha. */
export function origenDeFila(f: FilaCobro, comprobantes: ReadonlyMap<string, Pick<ComprobanteVista, "cierreId">>): OrigenFila {
  if (f.estado !== "sistema") return { a: "detalle" };
  const cierreId = f.linea?.metodo === "cierre" ? f.linea.comprobantes.map((c) => comprobantes.get(c)?.cierreId).find(Boolean) : null;
  if (cierreId) return { a: "cierre", cierreId };
  const deUno = f.pedidos.length === 1 && (f.linea ? f.linea.metodo === "transferencia" : true);
  return deUno ? { a: "pedido", ordenId: f.pedidos[0].ordenId } : { a: "detalle" };
}

const plano = (t: string) => t.normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase().replace(/[\s#$-]+/g, "");

/** La lupa: la referencia o confirmación, el monto («65.96», «65,96», «1,250.00») o el número de un pedido. */
export function coincide(f: Pick<FilaCobro, "referencia" | "monto"> & { pedidos: readonly { numero: string }[] }, texto: string): boolean {
  const q = plano(texto);
  if (!q) return true;
  if (f.pedidos.some((p) => plano(p.numero).includes(q))) return true;
  if (f.referencia && plano(f.referencia).includes(q)) return true;
  if (!/^[\d.,]+$/.test(q)) return false;
  const decimal = /[.,]\d{1,2}$/.test(q);
  const n = decimal ? `${q.slice(0, q.search(/[.,]\d{1,2}$/)).replace(/[.,]/g, "")}.${q.match(/\d{1,2}$/)![0]}` : q.replace(/[.,]/g, "");
  return decimal ? f.monto.toFixed(2).startsWith(n) : f.monto.toFixed(2).split(".")[0] === n;
}

/** Las cuentas del banco como las llama Finanzas. */
export const NOMBRE_CUENTA = { general: "Banco General", bac: "BAC Oceans", mipos: "BAC punto de venta" } as const;

/** Oferfy y Kenku comparten la cuenta de Banco General; Nuvo cobra en BAC, así que no van juntos en el mismo cobro. */
export function mezclaDeTiendas(tiendas: readonly string[]): string | null {
  const t = [...new Set(tiendas)];
  return t.length > 1 && t.includes("Nuvo") ? "Nuvo cobra en BAC: sus pedidos no van en el mismo cobro que los de Oferfy o Kenku." : null;
}

// ── Cuando lo que entró no es lo que vale el pedido (31 dic 2026, pedido de María José) ──

/** Qué es la diferencia: propina del repartidor, un pago al que le falta el resto, u otra diferencia que la persona acepta. */
export type ComoDiferencia = "propina" | "parcial" | "diferencia";
export const esComoDiferencia = (v: unknown): v is ComoDiferencia => v === "propina" || v === "parcial" || v === "diferencia";

/** Lo que la persona puede elegir. Con varios pedidos no se sabe de cuál es; con centavos de más es redondeo y no se pregunta. */
export function opcionesDeDiferencia(diferencia: number, pedidos: number): ComoDiferencia[] {
  if (pedidos !== 1 || !diferencia) return [];
  if (diferencia < 0) return ["parcial", "diferencia"];
  return diferencia < MINIMO_PROPINA ? [] : ["propina", "diferencia"];
}

export interface PedidoPorCobrar {
  id: string;
  numero: string;
  tienda: string;
  total: number;
  /** Lo que todavía no ha entrado de ese pedido. */
  falta: number;
}

/** Reparte lo que entró entre los pedidos que dijo la persona. `ajuste` es solo la diferencia que no es propina ni un pago por completar. */
export function repartirEntrada(os: readonly PedidoPorCobrar[], entro: number, como: ComoDiferencia | null, cobroId: string | null): { error: string } | { diferencia: number } | { pedidos: PedidoCobrado[]; ajuste: number; detalle: string } {
  const diferencia = (centavos(entro) - os.reduce((t, o) => t + centavos(o.falta), 0)) / 100;
  if (diferencia && !como) return { diferencia };
  const fila = (o: PedidoPorCobrar, cobrado: number): PedidoCobrado => ({ ordenId: o.id, numero: o.numero, tienda: o.tienda, esperado: o.total, cobrado, cobroId, comprobanteId: null });
  if (!diferencia) return { pedidos: os.map((o) => fila(o, o.falta)), ajuste: 0, detalle: "" };
  const [o] = os;
  if (como === "propina" || como === "parcial") {
    if (!opcionesDeDiferencia(diferencia, os.length).includes(como)) return { error: "La diferencia cambió. Vuelve a ver los pedidos." };
    if (como === "propina") return { pedidos: [{ ...fila(o, o.falta), ...separarPropina(entro, o.falta) }], ajuste: 0, detalle: `, propina ${plata(diferencia)}` };
    return { pedidos: [{ ...fila(o, entro), parcial: true }], ajuste: 0, detalle: `, pago incompleto: faltan ${plata(-diferencia)}` };
  }
  return { pedidos: os.length === 1 ? [fila(o, entro)] : os.map((x) => fila(x, x.falta)), ajuste: diferencia, detalle: `, diferencia ${plata(diferencia)}` };
}
