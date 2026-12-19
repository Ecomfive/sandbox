// Lo que se mira de un mes antes de cerrarlo (Pedidos Dropi › Cierre de mes y › Resumen en dos columnas). Solo servidor.

import type { SupabaseClient } from "@supabase/supabase-js";
import { cargarPrevioCierre, revisionesDeCierre, type PrevioCierre, type Revision } from "./cierre-mes";
import { cargarContextoCostos, cargarCostosPorMes } from "./costos-pedidos";
import { cargarSeguimientoGuias, type SeguimientoGuias } from "./seguimiento-guias";
import { PAIS_HOJA_COSTOS } from "@/lib/finanzas/sincronizar-costos-compras";

export interface RevisionDeMes {
  seguimiento: SeguimientoGuias | { error: string };
  /** Solo si se pidió la revisión: lo que entraría al cierre, o el error (con la 1052 sin correr). */
  previo: PrevioCierre | { error: string } | null;
  revisiones: Revision[];
  avisos: number;
  entran: number;
}

const ultimoDia = (mes: string) => {
  const d = new Date(`${mes}T12:00:00Z`);
  d.setUTCMonth(d.getUTCMonth() + 1);
  d.setUTCDate(0);
  return d.toISOString().slice(0, 10);
};

/**
 * El seguimiento del mes (las alertas de sus guías) y, con `conRevision`, lo que entraría al cierre y lo que conviene revisar antes de
 * cerrarlo. `mesesAnterioresAbiertos`: meses anteriores con pedidos que todavía no se cerraron.
 */
export async function cargarRevisionDeMes(
  supabase: SupabaseClient,
  datos: { paisId: string; paisCodigo: string; mes: string; puedeVerCostos: boolean; mesesAnterioresAbiertos: string[]; conRevision: boolean },
): Promise<RevisionDeMes> {
  const seguimiento = await cargarSeguimientoGuias(supabase, datos.paisId, datos.mes, ultimoDia(datos.mes));
  if (!datos.conRevision) return { seguimiento, previo: null, revisiones: [], avisos: 0, entran: 0 };

  const previo = await cargarPrevioCierre(supabase, datos.paisId, datos.mes);
  if ("error" in previo) return { seguimiento, previo, revisiones: [], avisos: 0, entran: 0 };

  let costos: { unidadesSinCosto: number; ordenesSinDetalle: number } | null = null;
  if (datos.paisCodigo === PAIS_HOJA_COSTOS && datos.puedeVerCostos) {
    const c = await cargarCostosPorMes(supabase, datos.paisId, datos.mes, datos.mes, await cargarContextoCostos(supabase, datos.paisId));
    if (Array.isArray(c)) {
      const delMes = c.find((x) => x.periodo === datos.mes);
      costos = { unidadesSinCosto: delMes?.unidadesSinCosto ?? 0, ordenesSinDetalle: delMes?.ordenesSinDetalle ?? 0 };
    }
  }
  const revisiones: Revision[] = revisionesDeCierre({
    previo,
    alertas: "error" in seguimiento ? {} : seguimiento.porAlerta,
    costos,
    mesesAnterioresAbiertos: datos.mesesAnterioresAbiertos,
    mes: datos.mes,
  });
  if ("error" in seguimiento) revisiones.push({ id: "seguimiento", nivel: "info", texto: seguimiento.error });
  return {
    seguimiento,
    previo,
    revisiones,
    avisos: revisiones.filter((r) => r.nivel === "aviso").length,
    entran: previo.entregadas + previo.devueltas + previo.siniestrosDelMes,
  };
}
