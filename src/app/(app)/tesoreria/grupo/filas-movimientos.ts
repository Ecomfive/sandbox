// Las filas de la tabla de movimientos del grupo (las usan Préstamos del grupo y Entre países). Puro: recibe lo leído.

import type { MovGrupoVista } from "@/lib/finanzas/cargar-prestamos-grupo";
import { etiquetaSegmento, segmentoDeMovimiento } from "@/lib/finanzas/financiamientos";
import { abonosPorCargo, historialPrestamo, type ClaseParte } from "@/lib/finanzas/prestamos-grupo";
import type { FilaMovGrupo } from "./vista-grupo";

export const NOMBRE_PAIS = new Map([
  ["PA", "Panamá"],
  ["CR", "Costa Rica"],
  ["MX", "México"],
  ["VE", "Venezuela"],
  ["CO", "Colombia"],
  ["HN", "Honduras"],
  ["GT", "Guatemala"],
  ["NI", "Nicaragua"],
  ["SV", "El Salvador"],
  ["IT", "Italia"],
]);

/** ¿Es entre dos empresas del grupo (préstamo entre países, sin interés)? */
export const esEntrePaises = (m: { acreedorId: string; deudorId: string }, clase: Map<string, ClaseParte>) => clase.get(m.acreedorId) === "empresa" && clase.get(m.deudorId) === "empresa";

export function filasMovimientos(todos: MovGrupoVista[], movs: MovGrupoVista[], nombre: Map<string, string>, clase: Map<string, ClaseParte>): FilaMovGrupo[] {
  const n = (id: string) => nombre.get(id) ?? "—";
  const aplicados = abonosPorCargo(todos);
  return [...movs]
    .sort((a, b) => b.fecha.localeCompare(a.fecha))
    .map((m) => ({
      id: m.id,
      fecha: m.fecha,
      vence: m.vence,
      tipo: m.tipo,
      acreedor: n(m.acreedorId),
      deudor: n(m.deudorId),
      monto: m.tipo === "abono" ? -m.monto : m.monto,
      concepto: m.concepto,
      ordenes: m.ordenes.join(", "),
      medio: m.medio ?? "",
      origen: m.origen,
      naturaleza: m.naturaleza ?? "deuda",
      segmento: etiquetaSegmento(segmentoDeMovimiento(m, clase.get(m.acreedorId), clase.get(m.deudorId))),
      paisFinanciado: m.paisFinanciado ? (NOMBRE_PAIS.get(m.paisFinanciado) ?? m.paisFinanciado) : "",
      paisPaga: m.paisPaga ? (NOMBRE_PAIS.get(m.paisPaga) ?? m.paisPaga) : "",
      soporte: m.soporte ?? "",
      historial: (() => {
        if (m.tipo !== "prestamo" || m.naturaleza === "aporte") return null;
        const h = historialPrestamo(todos, m.id, aplicados);
        return h
          ? {
              costos: h.costos.map((c) => ({ fecha: c.fecha, concepto: c.concepto, monto: c.monto })),
              abonos: h.abonos.map((a) => ({ fecha: a.fecha, monto: a.monto })),
              pagado: h.pagado,
              pendiente: h.pendiente,
              costoTotal: h.costoTotal,
              costoPct: h.costoPct,
            }
          : null;
      })(),
    }));
}
