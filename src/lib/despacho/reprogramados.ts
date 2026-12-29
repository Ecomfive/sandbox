// Envíos Delivery › Reprogramados (29 dic 2026, pedido de María José, punto 3): los pedidos que el delivery devolvió con «Reprogramó» (con su fecha nueva)
// o «Fuera de mi ruta», en una sola lista por fecha, como el estante. El día que toca, Despacho los saca a ruta con un delivery sin volver a pistolearlos:
// se crea su fila del día (que apunta a la reprogramada con `salida_de`) y aquí pasan a Realizados, con quién salieron y cómo terminaron.
// Lo de aquí es puro (sin base de datos), para probarlo; lo lee `reprogramados-servidor.ts`.

import { MOTIVOS_DEVOLVER, MOTIVO_FUERA_RUTA } from "./panel-repartidor";

/** Máximo de salidas de un pedido: a la tercera se avisa a Administración. */
export const MAX_SALIDAS = 2;

/** Una fila de Envíos Delivery de un pedido, con lo que hace falta para saber sus salidas. */
export interface SalidaPedido {
  itemId: string;
  ordenId: string | null;
  otras: string[];
  tienda: string | null;
  numero: string | null;
  fecha: string | null;
  courier: string | null;
  estado: string | null;
  formaPago: string | null;
  salidaDe: string | null;
}

/** Un pedido en Reprogramados: su fila «Por devolver a bodega» con fecha nueva o fuera de ruta. */
export interface Reprogramado extends SalidaPedido {
  /** La fecha nueva (null: fuera de ruta sin fecha todavía). */
  para: string | null;
  motivo: string | null;
  horario: string | null;
  reprogramadoPor: string | null;
  /** En un fuera de ruta, el delivery que Despacho eligió para llevarlo. */
  lleva: string | null;
  porCobrar: number | null;
  comentario: string | null;
  /** Cuándo lo recibió Despacho en bodega (null: el paquete todavía lo tiene el delivery). */
  recibido: string | null;
}

export type GrupoReprogramado = "atrasados" | "hoy" | "manana" | "adelante" | "sin_fecha";

export const GRUPOS_REPROGRAMADOS: { id: GrupoReprogramado; titulo: string }[] = [
  { id: "sin_fecha", titulo: "Fuera de ruta: ¿quién lo lleva?" },
  { id: "atrasados", titulo: "Atrasados" },
  { id: "hoy", titulo: "Hoy" },
  { id: "manana", titulo: "Mañana" },
  { id: "adelante", titulo: "Más adelante" },
];

const VIAJES = ["CAMBIO", "RETIRO", "COMPLEMENTO"];
const esViaje = (f: { formaPago: string | null }) => VIAJES.includes(String(f.formaPago ?? "").toUpperCase());

/** El día siguiente a `dia` (AAAA-MM-DD). */
export function diaSiguiente(dia: string): string {
  const d = new Date(`${dia}T12:00:00Z`);
  d.setUTCDate(d.getUTCDate() + 1);
  return d.toISOString().slice(0, 10);
}

/** En qué grupo va según su fecha nueva y hoy. */
export function grupoReprogramado(para: string | null, hoy: string): GrupoReprogramado {
  if (!para) return "sin_fecha";
  if (para < hoy) return "atrasados";
  if (para === hoy) return "hoy";
  if (para === diaSiguiente(hoy)) return "manana";
  return "adelante";
}

/** El motivo: el guardado (migración 1251) o, en lo marcado antes, el que va al principio del comentario («Reprogramó · …»). */
export function motivoDeFila(motivo: string | null | undefined, comentario: string | null | undefined): string | null {
  if (motivo) return motivo;
  const primero = String(comentario ?? "").split(" · ")[0].trim();
  return (MOTIVOS_DEVOLVER as readonly string[]).includes(primero) ? primero : null;
}

/** ¿Es un fuera de ruta? */
export const esFueraDeRuta = (motivo: string | null) => motivo === MOTIVO_FUERA_RUTA;

/** Ficha F, «Que atención al cliente lo contacte» (29 dic 2026): sale de Reprogramados y va a Devoluciones (ya no es «Fuera de mi ruta»). */
export const MOTIVO_FUERA_RUTA_ATC = "Fuera de ruta: que lo contacte atención al cliente";

const limpio = (s: string | null) =>
  String(s ?? "")
    .toUpperCase()
    .replace(/[^A-Z0-9]/g, "");

/** ¿Las dos filas son del mismo pedido? Por la orden (también las unidas en un envío) o, sin orden, por tienda y número. */
export function mismoPedido(a: SalidaPedido, b: SalidaPedido): boolean {
  const ordenesA = [a.ordenId, ...a.otras].filter(Boolean) as string[];
  const ordenesB = [b.ordenId, ...b.otras].filter(Boolean) as string[];
  if (ordenesA.length && ordenesB.length) return ordenesA.some((o) => ordenesB.includes(o));
  return !!a.numero && limpio(a.numero) === limpio(b.numero) && limpio(a.tienda) === limpio(b.tienda);
}

/**
 * La salida que siguió a la reprogramada: la que se creó desde aquí (`salida_de`) o, si no (se pistoleó otra vez, o en Monday), la primera fila del mismo
 * pedido en un día posterior. Los cambios, retiros y complementos no cuentan: son otro viaje.
 */
export function siguienteSalida(fila: Reprogramado, filas: SalidaPedido[]): SalidaPedido | null {
  const directa = filas.find((f) => f.salidaDe === fila.itemId);
  if (directa) return directa;
  if (esViaje(fila)) return null;
  const despues = filas
    .filter((f) => f.itemId !== fila.itemId && !esViaje(f) && !!f.fecha && !!fila.fecha && f.fecha > fila.fecha && mismoPedido(fila, f))
    .sort((a, b) => String(a.fecha).localeCompare(String(b.fecha)));
  return despues[0] ?? null;
}

/** Cuántas veces salió el pedido hasta esta fila (incluida): sus filas de Envíos Delivery de ese día o antes, sin cambios ni retiros. */
export function salidasHasta(fila: SalidaPedido, filas: SalidaPedido[]): number {
  if (esViaje(fila)) return 1;
  const dias = new Set<string>([fila.fecha ?? ""]);
  for (const f of filas) if (f.itemId !== fila.itemId && !esViaje(f) && !!f.fecha && !!fila.fecha && f.fecha <= fila.fecha && mismoPedido(fila, f)) dias.add(f.fecha);
  return dias.size;
}

/** Por qué no se puede sacar a ruta ese día (null: se puede). `yaEnElDia`: el delivery que ya lo tiene en la ruta de ese día. */
export function motivoNoSale(fila: Reprogramado, dia: string, siguiente: SalidaPedido | null, yaEnElDia: string | null): string | null {
  const n = fila.numero ?? "El pedido";
  if (siguiente) return `${n} ya salió el ${diaCorto(siguiente.fecha)}${siguiente.courier ? ` con ${siguiente.courier}` : ""}.`;
  if (yaEnElDia) return `${n} ya está en la ruta del ${diaCorto(dia)} con ${yaEnElDia}.`;
  if (!fila.recibido) return `${n}: primero márcalo «Recibido en bodega» en la ficha de ${fila.courier ?? "su delivery"}.`;
  if (fila.para && fila.para > dia) return `${n} es para el ${diaCorto(fila.para)}: no sale antes.`;
  return null;
}

/** «2026-12-30» → «30/12». */
export const diaCorto = (d: string | null | undefined) => (d ? `${d.slice(8, 10)}/${d.slice(5, 7)}` : "");
