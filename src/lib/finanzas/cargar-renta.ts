// El estimado del impuesto sobre la renta de Panamá con los meses de un año (Calendario fiscal y freno de utilidades).

import type { SupabaseClient } from "@supabase/supabase-js";
import { aniosDeRenta, rentaPorApartar } from "./caja-minima";
import { cargarEerr } from "./cargar-eerr";
import { total } from "./eerr";
import { estimarRenta, type EstimadoRenta } from "./inventario-contable";

export type RentaDelAnio = EstimadoRenta & { meses: number; registrado: number };

/** Los primeros `hastaMes` meses de `anio` de la entidad de Panamá; null si no hay datos o no se pudo leer. */
export async function cargarRenta(supabase: SupabaseClient, anio: number, hastaMes: number): Promise<RentaDelAnio | null> {
  const meses = Array.from({ length: hastaMes }, (_, i) => `${anio}-${String(i + 1).padStart(2, "0")}-01`);
  if (!meses.length) return null;
  const entidad = await supabase.from("fin_entidades").select("id").eq("codigo", "PA").maybeSingle();
  const r = await cargarEerr(supabase, null, meses, { entidadId: (entidad.data?.id as string | undefined) ?? null });
  if ("error" in r || !r.eerr.meses.length) return null;
  const e = r.eerr;
  const impuesto = e.secciones.find((x) => x.seccion === "impuesto_ganancias")?.efectoTotal ?? 0;
  const estimado = estimarRenta({
    meses: e.meses.length,
    ingresos: total(e.ingresosNetos),
    utilidadAntesImpuesto: total(e.resultadoNeto) + total(e.dividendos) - impuesto,
    registrado: -impuesto,
  });
  return estimado ? { ...estimado, meses: e.meses.length, registrado: -impuesto } : null;
}

/** La renta ya generada y sin registrar que hay que tener apartada hoy; null si no hay con qué estimarla. */
export async function cargarRentaPorApartar(supabase: SupabaseClient, hoy: string): Promise<number | null> {
  const anios = await Promise.all(aniosDeRenta(hoy).map((a) => cargarRenta(supabase, a.anio, a.meses)));
  const con = anios.filter((r): r is RentaDelAnio => r !== null);
  return con.length ? con.reduce((a, r) => a + rentaPorApartar(r, r.meses, r.registrado), 0) : null;
}
