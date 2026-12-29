// Envíos Delivery › Asignación delivery (28 dic 2026, pedido de María José): despacho elige el repartidor y pistolea sus pedidos; cada lectura crea su fila
// del día en Envíos Delivery (`mon_despachos`), que le sale en su app. Reglas puras: qué dice el ticket, si se puede cargar y con qué tarifa.

/** Lo que trae un ticket de cambio, retiro o complemento después del número del pedido (1234-CAM, 1234-CAM2, 1234-RET, 1234-COM). */
export type SufijoTicket = "CAM" | "RET" | "COM";

export const FORMA_DE_SUFIJO: Record<SufijoTicket, string> = { CAM: "CAMBIO", RET: "RETIRO", COM: "COMPLEMENTO" };

export interface Ticket {
  /** El número del pedido, sin «#» ni el sufijo. */
  numero: string;
  sufijo: SufijoTicket | null;
  /** El código completo de la solicitud (1234-CAM2), si es de cambio, retiro o complemento. */
  codigo: string | null;
}

/** Lo que leyó la pistola (o se escribió), limpio. null si no parece un pedido. */
export function leerTicket(texto: string): Ticket | null {
  const limpio = texto.trim().toUpperCase().replace(/^#+/, "").replace(/\s+/g, "");
  if (!limpio || limpio.length > 30 || !/^[A-Z0-9-]+$/.test(limpio)) return null;
  const m = /^(.+?)-(CAM|RET|COM)(\d{0,2})$/.exec(limpio);
  if (!m) return { numero: limpio, sufijo: null, codigo: null };
  const numero = m[1].replace(/-+$/, "");
  if (!numero) return null;
  return { numero, sufijo: m[2] as SufijoTicket, codigo: `${numero}-${m[2]}${m[3]}` };
}

export interface FilaDelDia {
  itemId: string;
  courier: string | null;
  dia: string | null;
  estado: string | null;
}

export type Decision = { tipo: "nueva" } | { tipo: "repetida"; itemId: string } | { tipo: "otro"; courier: string } | { tipo: "mover"; itemId: string };

/**
 * Qué hacer con un pedido que se le carga a `courier` el `dia`, según las filas que ya tiene en Envíos Delivery (sin archivar):
 * - ya está con ese repartidor ese día → repetida (no se vuelve a crear);
 * - lo tiene otro repartidor ese día → otro (se avisa y no se carga);
 * - `reusar` (el reparto de una solicitud, creado al aprobarla) sin entregar y en otro día o sin repartidor → mover (se le pasa a este repartidor y día);
 * - si no, una fila nueva (un pedido que vuelve a salir otro día lleva su fila de ese día).
 */
export function decidir(filas: FilaDelDia[], courier: string, dia: string, reusar: string | null = null): Decision {
  const delDia = filas.filter((f) => f.dia === dia);
  const mia = delDia.find((f) => f.courier === courier);
  if (mia) return { tipo: "repetida", itemId: mia.itemId };
  const otra = delDia.find((f) => !!f.courier && f.courier !== courier && f.estado !== "FALLIDO" && f.estado !== "POSPUESTO");
  if (otra?.courier) return { tipo: "otro", courier: otra.courier };
  const propia = reusar ? filas.find((f) => f.itemId === reusar) : null;
  if (propia && propia.estado !== "ENTREGADO") return { tipo: "mover", itemId: propia.itemId };
  const sinRepartidor = delDia.find((f) => !f.courier);
  if (sinRepartidor) return { tipo: "mover", itemId: sinRepartidor.itemId };
  return { tipo: "nueva" };
}

export interface Tarifas {
  entrega: number;
  cambio: number;
}

/** El coste de envío de la fila: la tarifa de entrega del repartidor, o la de cambio en cambios, retiros y complementos. */
export const costeDe = (t: Tarifas, sufijo: SufijoTicket | null): number => (sufijo ? t.cambio : t.entrega);

/** Lo que cobra el repartidor en un pedido normal: nada si ya está pagado (en Shopify o por adelantado y acreditado); si no, lo de contra entrega o el total. */
export function porCobrarDe(o: { total: number | null; codEsperado: number | null; pagado: boolean }): number {
  if (o.pagado) return 0;
  const v = o.codEsperado !== null && o.codEsperado > 0 ? o.codEsperado : (o.total ?? 0);
  return Math.max(0, Math.round(v * 100) / 100);
}

/** Resumen de un repartidor en su día: asignados, entregados y pendientes (sin estado todavía). */
export function resumenRepartidor(filas: { estado: string | null }[]): { asignados: number; entregados: number; pendientes: number } {
  return { asignados: filas.length, entregados: filas.filter((f) => f.estado === "ENTREGADO").length, pendientes: filas.filter((f) => !f.estado).length };
}

/** Los últimos 8 dígitos del teléfono (Panamá), para comparar «+507 6123-4567» con «61234567». */
const telefonoComparable = (t: string | null | undefined) => {
  const d = String(t ?? "").replace(/\D/g, "");
  return d.length >= 7 ? d.slice(-8) : "";
};
const direccionComparable = (t: string | null | undefined) =>
  String(t ?? "")
    .normalize("NFD")
    .replace(/\p{M}/gu, "")
    .toUpperCase()
    .replace(/[^A-Z0-9]+/g, " ")
    .trim();

/** ¿Son el mismo cliente? Por el teléfono o por la dirección completa (29 dic 2026: al pistolear, los del mismo cliente se unen en un envío). */
export function mismoCliente(a: { telefono?: string | null; direccion?: string | null }, b: { telefono?: string | null; direccion?: string | null }): boolean {
  const ta = telefonoComparable(a.telefono);
  if (ta && ta === telefonoComparable(b.telefono)) return true;
  const da = direccionComparable(a.direccion);
  return da.length >= 12 && da === direccionComparable(b.direccion);
}

/** El número de la fila de un envío con varios pedidos, como lo escribe Despacho en Monday: «150953 / CS22973». */
export const numeroUnido = (actual: string | null, nuevo: string) => {
  const partes = String(actual ?? "")
    .split("/")
    .map((x) => x.trim())
    .filter(Boolean);
  return partes.includes(nuevo) ? partes.join(" / ") : [...partes, nuevo].join(" / ");
};

/** Quita un número del envío unido («150953 / CS22973» sin CS22973 = «150953»). */
export const numeroSin = (actual: string | null, quitar: string) =>
  String(actual ?? "")
    .split("/")
    .map((x) => x.trim())
    .filter((x) => x && x.replace(/^#/, "") !== quitar.replace(/^#/, ""))
    .join(" / ");
