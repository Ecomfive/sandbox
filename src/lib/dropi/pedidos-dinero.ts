// El dinero de cada orden de Pedidos Dropi (19 dic 2026): lo que dice la billetera (`historial_cartera`) de esa orden. Un pedido
// puede tener varios movimientos —Dropi a veces lo paga en varios pagos, o lo paga y luego lo cobra de vuelta por corregir su
// estado—, así que se suman todos y se muestra el neto. Sin React, para poder probarlo.

import type { SupabaseClient } from "@supabase/supabase-js";
import { COMISION_B280 } from "./resumen-mensual";

export type CategoriaMovimiento = "ganancia" | "referidos" | "correccion" | "flete" | "recoleccion" | "devolucion" | "indemnizacion" | "otro";

export interface MovimientoCartera {
  id: string;
  fecha: string;
  tipo: string;
  monto: number;
  descripcion: string | null;
  guia: string | null;
}

export const ETIQUETA_CATEGORIA: Record<CategoriaMovimiento, string> = {
  ganancia: "Pago de ganancia",
  referidos: "Comisión de referidos",
  correccion: "Cobro por corregir el estado de la guía",
  flete: "Cobro de flete",
  recoleccion: "Cobro de flete por recolección (devolución)",
  devolucion: "Cobro de devolución de dinero",
  indemnizacion: "Indemnización",
  otro: "Otro movimiento",
};

/** De qué es un movimiento, por su descripción (las mismas categorías que usa el Resumen). */
export function categoriaDeMovimiento(m: Pick<MovimientoCartera, "descripcion" | "tipo">): CategoriaMovimiento {
  const d = (m.descripcion ?? "").toUpperCase();
  if (d.startsWith("ENTRADA POR GANANCIA")) return "ganancia";
  if (d.startsWith("PAGO POR COMISION DE REFERIDOS")) return "referidos";
  if (d.startsWith("SALIDA POR CORRECCION DE ESTADO DE GUIA")) return "correccion";
  if (d.startsWith("COBRO DE FLETE POR RECOLECCION")) return "recoleccion";
  if (d.startsWith("COBRO DE FLETE")) return "flete";
  if (d.startsWith("COBRO DE DEVOLUCION DE DINERO")) return "devolucion";
  if (d.includes("INDEMNIZACION")) return "indemnizacion";
  return "otro";
}

export type EstadoPago = "pagada" | "sin_pago" | "pagada_y_cobrada" | "pagada_sin_entregar" | "no_aplica";

export const ETIQUETA_ESTADO_PAGO: Record<EstadoPago, string> = {
  pagada: "Pagada",
  sin_pago: "Sin pago",
  pagada_y_cobrada: "Pagada y cobrada",
  pagada_sin_entregar: "Pagada sin estar entregada",
  no_aplica: "—",
};

export interface DineroOrden {
  /** Suma de los pagos de ganancia (todos los pagos de la orden). */
  pagado: number;
  nPagos: number;
  /** Fecha del último pago de ganancia. */
  fechaPago: string | null;
  /** Cobros de flete por la orden (garantías). */
  flete: number;
  /** Cobros de flete por recolectar la devolución. */
  recoleccion: number;
  devolucion: number;
  /** Lo cobrado de vuelta por corregir el estado de la guía. */
  correcciones: number;
  /** Los demás cobros (indemnizaciones, otras salidas). */
  otrosCobros: number;
  /** Todo lo que salió de la billetera por esta orden. */
  cobros: number;
  /** Entradas menos salidas de todos sus movimientos. */
  neto: number;
  estadoPago: EstadoPago;
  movimientos: MovimientoCartera[];
}

const redondear = (n: number) => Math.round(n * 100) / 100;

/** Suma los movimientos de una orden. `entregada` decide si «sin pago» es un problema o simplemente aún no toca. */
export function dineroDeOrden(movimientos: MovimientoCartera[], entregada: boolean): DineroOrden {
  const ordenados = [...movimientos].sort((a, b) => a.fecha.localeCompare(b.fecha) || a.id.localeCompare(b.id));
  let pagado = 0, nPagos = 0, flete = 0, recoleccion = 0, devolucion = 0, correcciones = 0, otrosCobros = 0, entradas = 0, salidas = 0;
  let fechaPago: string | null = null;
  for (const m of ordenados) {
    const monto = Math.abs(m.monto);
    const salida = m.tipo.toUpperCase() === "SALIDA";
    if (salida) salidas += monto;
    else entradas += monto;
    switch (categoriaDeMovimiento(m)) {
      case "ganancia":
        if (!salida) {
          pagado += monto;
          nPagos += 1;
          fechaPago = m.fecha;
        }
        break;
      case "flete": flete += monto; break;
      case "recoleccion": recoleccion += monto; break;
      case "devolucion": devolucion += monto; break;
      case "correccion": correcciones += monto; break;
      case "referidos": break;
      default:
        if (salida) otrosCobros += monto;
    }
  }
  let estadoPago: EstadoPago;
  if (pagado > 0 && correcciones > 0) estadoPago = "pagada_y_cobrada";
  else if (pagado > 0) estadoPago = entregada ? "pagada" : "pagada_sin_entregar";
  else estadoPago = entregada ? "sin_pago" : "no_aplica";
  return {
    pagado: redondear(pagado),
    nPagos,
    fechaPago,
    flete: redondear(flete),
    recoleccion: redondear(recoleccion),
    devolucion: redondear(devolucion),
    correcciones: redondear(correcciones),
    otrosCobros: redondear(otrosCobros),
    cobros: redondear(salidas),
    neto: redondear(entradas - salidas),
    estadoPago,
    movimientos: ordenados,
  };
}

/** La comisión de la bodega B280 (US$ 1,50 por orden en cualquier estado). */
export const BODEGA_B280 = 280;
export const comisionDeBodega = (bodegaId: number | null) => (bodegaId === BODEGA_B280 ? COMISION_B280 : 0);
/** «B280», «Ecomfive (81)» o el número de otra bodega. */
export function nombreBodega(bodegaId: number | null): string {
  if (bodegaId === null) return "—";
  if (bodegaId === BODEGA_B280) return "B280";
  if (bodegaId === 81) return "81";
  return String(bodegaId);
}

/**
 * Los movimientos de billetera de un grupo de órdenes (por su número de orden), por orden. Se piden en tandas de 200 números para no
 * pasar el largo de la dirección. Solo lee.
 */
export async function cargarMovimientosDeOrdenes(
  supabase: SupabaseClient,
  paisId: string,
  plataformaId: string,
  referencias: string[],
): Promise<Map<string, MovimientoCartera[]>> {
  const porOrden = new Map<string, MovimientoCartera[]>();
  for (let i = 0; i < referencias.length; i += 200) {
    const lote = referencias.slice(i, i + 200);
    const { data, error } = await supabase
      .from("historial_cartera")
      .select("dropi_id, fecha, tipo, monto, descripcion, guia, orden_referencia_externa")
      .eq("pais_id", paisId)
      .eq("plataforma_id", plataformaId)
      .in("orden_referencia_externa", lote)
      .limit(5000);
    if (error) throw new Error(`No se pudo leer la billetera: ${error.message}`);
    for (const r of data ?? []) {
      const ref = String(r.orden_referencia_externa);
      const lista = porOrden.get(ref) ?? [];
      lista.push({ id: String(r.dropi_id), fecha: String(r.fecha), tipo: String(r.tipo), monto: Number(r.monto), descripcion: (r.descripcion as string | null) ?? null, guia: (r.guia as string | null) ?? null });
      porOrden.set(ref, lista);
    }
  }
  return porOrden;
}
