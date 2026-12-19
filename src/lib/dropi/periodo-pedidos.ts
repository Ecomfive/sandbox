// El período de Pedidos Dropi (19 dic 2026): un mes completo (`?mes=2026-09-01`) o un rango personalizado (`?desde=…&hasta=…`).
// Sin ninguno de los dos vale el mes en curso. Los enlaces viejos con `?preset=` siguen funcionando. Sin React, para poder probarlo.

import { resolverPeriodo } from "@/lib/dashboard/periodo";

export interface PeriodoPedidos {
  modo: "mes" | "personalizado" | "preset";
  /** El mes elegido («2026-09-01») cuando el modo es «mes». */
  mes: string | null;
  desde: string;
  hasta: string;
}

const MES = /^\d{4}-\d{2}-01$/;

/** El último día de un mes («2026-09-01» → «2026-09-30»). */
export function ultimoDiaDeMes(mes: string): string {
  const d = new Date(`${mes}T12:00:00Z`);
  d.setUTCMonth(d.getUTCMonth() + 1);
  d.setUTCDate(0);
  return d.toISOString().slice(0, 10);
}

export function periodoDePedidos(sp: { mes?: string; preset?: string; desde?: string; hasta?: string }, hoyPanama: string): PeriodoPedidos {
  if (sp.mes && MES.test(sp.mes) && !Number.isNaN(new Date(sp.mes).getTime())) {
    return { modo: "mes", mes: sp.mes, desde: sp.mes, hasta: ultimoDiaDeMes(sp.mes) };
  }
  if (sp.desde || sp.preset) {
    const p = resolverPeriodo({ preset: sp.preset, desde: sp.desde, hasta: sp.hasta });
    return { modo: sp.preset && !sp.desde ? "preset" : "personalizado", mes: null, desde: p.desde, hasta: p.hasta };
  }
  const mes = `${hoyPanama.slice(0, 7)}-01`;
  return { modo: "mes", mes, desde: mes, hasta: ultimoDiaDeMes(mes) };
}
