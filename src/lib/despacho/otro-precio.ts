// «El cliente dice otro precio» (29 dic 2026, pedido de María José, Ficha A4 y App 5). Puro: lo usan la app del delivery, Pedidos de tienda y las pruebas.
// El delivery no decide el monto: pide la revisión con el precio que dice el cliente y la foto del chat; atención al cliente aprueba, pone otro monto o no aprueba.

import { puedeVerUnidad } from "../finanzas/tiendas-permitidas";

/** El motivo que queda al aprobar el precio que mostró el cliente (así la Reportería sabe cuántas veces pasa y se corrige el bot). */
export const MOTIVO_PRECIO_CHAT = "Precio ofrecido en el chat";

export type EstadoPrecio = "pendiente" | "aprobado" | "no_aprobado";

/** Lo que ve el delivery y atención al cliente de un pedido de precio. */
export interface PedidoPrecio {
  estado: EstadoPrecio;
  ordenId: string | null;
  original: number;
  cliente: number;
  aprobado: number | null;
  motivo: string | null;
  pedidoEn: string | null;
  resueltoPor: string | null;
}

const centavos = (n: number) => Math.round(n * 100) / 100;

/** Un monto escrito («34.99», «$34,99»). null si no es un monto. */
export function leerMonto(texto: unknown): number | null {
  const t = String(texto ?? "").trim().replace(/[$\s]/g, "").replace(",", ".");
  if (!/^\d{1,6}(\.\d{1,2})?$/.test(t)) return null;
  return centavos(Number(t));
}

/** El precio que dice el cliente: menor que lo que había que cobrar (si es igual o más, no hay nada que revisar). */
export function leerPrecioCliente(texto: unknown, original: number): { precio: number } | { error: string } {
  const precio = leerMonto(texto);
  if (precio === null) return { error: "Escribe el precio que dice el cliente." };
  if (precio >= original) return { error: `Es lo mismo o más de lo que hay que cobrar (${original.toFixed(2)}): cobra eso.` };
  return { precio };
}

export type Decision = "aprobar" | "otro" | "no";

/** La respuesta de atención al cliente: el monto que queda (null = no aprobado) y el motivo. */
export function leerRespuestaPrecio(
  decision: unknown,
  monto: unknown,
  motivo: unknown,
  p: { cliente: number; original: number },
): { aprobado: number | null; motivo: string | null } | { error: string } {
  if (decision === "aprobar") return { aprobado: p.cliente, motivo: MOTIVO_PRECIO_CHAT };
  if (decision === "no") return { aprobado: null, motivo: String(motivo ?? "").replace(/\s+/g, " ").trim().slice(0, 300) || null };
  if (decision !== "otro") return { error: "Elige qué decides." };
  const m = leerMonto(monto);
  if (m === null || m <= 0) return { error: "Escribe el monto que se cobra." };
  if (m >= p.original) return { error: "Ese monto es igual o mayor que el del sistema: usa «No aprobar»." };
  const porque = String(motivo ?? "").replace(/\s+/g, " ").trim().slice(0, 300);
  if (porque.length < 3) return { error: "Escribe el motivo del monto." };
  return { aprobado: m, motivo: porque };
}

/** El «por cobrar» de la fila con el monto aprobado: baja solo la diferencia (en una entrega con dos pedidos, el otro sigue igual). */
export function porCobrarConAprobado(porCobrar: number | null, original: number, aprobado: number): number {
  return Math.max(0, centavos((porCobrar ?? original) - (original - aprobado)));
}

/** Lo que la Reportería toma de un precio aprobado: el original, el aprobado, la diferencia y el motivo. */
export interface AjustePrecio {
  original: number;
  aprobado: number;
  diferencia: number;
  motivo: string | null;
}

/**
 * El precio aprobado de un pedido, de sus filas de Envíos Delivery (la más reciente si se pidió más de una vez). Solo cuenta la fila que pidió el precio
 * para ESE pedido (`precio_orden_id`): en un envío con dos pedidos, el otro sigue igual.
 */
export function ajusteDePrecio(filas: readonly Record<string, unknown>[], ordenId: string): AjustePrecio | null {
  const aprobadas = filas
    .filter((f) => f.precio_estado === "aprobado" && String(f.precio_orden_id ?? "") === ordenId && f.precio_aprobado !== null && f.precio_aprobado !== undefined)
    .sort((a, b) => String(b.precio_resuelto_en ?? "").localeCompare(String(a.precio_resuelto_en ?? "")));
  const f = aprobadas[0];
  if (!f) return null;
  const original = Number(f.precio_original ?? 0);
  const aprobado = Number(f.precio_aprobado);
  const diferencia = centavos(original - aprobado);
  if (!Number.isFinite(diferencia) || diferencia <= 0) return null;
  return { original, aprobado, diferencia, motivo: (f.precio_motivo as string | null) ?? null };
}

/**
 * A quién le llega (31 dic 2026, pedido de María José): a los asesores de esa tienda (quienes tienen tiendas asignadas y esa es una de ellas), no a quien
 * supervisa todas. Si la tienda no tiene asesor, a quienes ven todas: el delivery está en la puerta y alguien tiene que responder.
 */
export function aQuienAvisarPrecio(personas: readonly { id: string; tiendas: string[] | null }[], unidadId: string): string[] {
  const asesores = personas.filter((p) => p.tiendas !== null && puedeVerUnidad(p.tiendas, unidadId));
  return (asesores.length ? asesores : personas.filter((p) => p.tiendas === null)).map((p) => p.id);
}
