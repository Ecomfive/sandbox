// La lectura de Pedidos Dropi › Resumen (migración 0340). Desde el 23 nov 2026 se ve un año a la vez: un mes con el anterior y la
// diferencia, o todo el año con su total (`elegirVista` / `armarVista` en resumen-mensual.ts). La usan la página y su Excel.
// Solo servidor.

import type { SupabaseClient } from "@supabase/supabase-js";
import { cargarCierres } from "./cierre-mes";
import { cargarContextoCostos, cargarCostosPorMes } from "./costos-pedidos";
import { armarVista, elegirVista, leerMeses, mesAnterior, type ColumnaVista, type FilaResumen, type MesDropi, type VistaElegida } from "./resumen-mensual";

export const SIN_MIGRACION_RESUMEN_DROPI = "Falta correr la migración 0340 en Supabase (resumen mensual de Dropi).";

const mesDePanama = () => new Date().toLocaleDateString("en-CA", { timeZone: "America/Panama" }).slice(0, 7);

export interface ResumenDropiVista {
  vista: VistaElegida;
  enCurso: string;
  columnas: ColumnaVista[];
  filas: FilaResumen[];
  /** Los meses leídos (ya con costes y cierres): para el resumen en dos columnas de un mes. */
  meses: MesDropi[];
  /** El primer mes con pedidos de Dropi guardados (`AAAA-MM-01`). */
  primerMes: string;
}

/** La vista pedida (`?anio=`, `?mes=`): null si el país todavía no tiene pedidos de Dropi guardados. */
export async function cargarResumenDropi(
  supabase: SupabaseClient,
  paisId: string,
  params: { anio?: unknown; mes?: unknown },
  /** Con `conCostos` (Panamá y quien puede abrir Costos de producto) se calcula el coste de productos entregados de cada mes. */
  opciones: { conCostos?: boolean } = {},
): Promise<ResumenDropiVista | null | { error: string }> {
  const enCurso = `${mesDePanama()}-01`;
  const { data: dropi } = await supabase.from("plataformas").select("id").eq("nombre", "Dropi").maybeSingle();
  if (!dropi) return null;
  // El primer mes con pedidos guardados (Panamá: marzo 2026): antes solo hay billetera, y un mes con 0 pedidos parecería sin ventas.
  const { data: primero, error: e1 } = await supabase.from("ordenes").select("fecha").eq("pais_id", paisId).eq("plataforma_id", dropi.id).order("fecha").limit(1).maybeSingle();
  if (e1) return { error: e1.message };
  if (!primero) return null;
  const vista = elegirVista(params, `${String(primero.fecha).slice(0, 7)}-01`, enCurso);
  // Lo que se lee: el año entero o el mes elegido con su anterior (que puede ser de otro año).
  const desde = vista.mes ? mesAnterior(vista.mes) : vista.mesesAnio[0];
  const hasta = vista.mes ?? vista.mesesAnio.at(-1)!;
  const { data, error } = await supabase.rpc("dropi_resumen_mensual", { p_pais: paisId, p_desde: desde, p_hasta: hasta });
  if (error) return { error: /dropi_resumen_mensual|function/i.test(error.message) ? SIN_MIGRACION_RESUMEN_DROPI : error.message };
  const meses = leerMeses((data ?? []) as Record<string, unknown>[]).filter((m) => m.filas > 0 || m.periodo === vista.mes);
  if (opciones.conCostos && meses.length) {
    try {
      const costos = await cargarCostosPorMes(supabase, paisId, meses[0].periodo, meses.at(-1)!.periodo, await cargarContextoCostos(supabase, paisId));
      // Sin la migración 1048 la fila queda «pendiente» en vez de romper el resumen.
      if (Array.isArray(costos)) {
        for (const m of meses) {
          const c = costos.find((x) => x.periodo === m.periodo);
          m.coste_productos = c?.coste ?? 0;
          m.entregados_sin_detalle = c?.ordenesSinDetalle ?? 0;
          m.unidades_sin_costo = c?.unidadesSinCosto ?? 0;
        }
      }
    } catch {
      // El coste es un dato de más: si falla, el resto del resumen sale igual.
    }
  }
  // Los meses cerrados (Cierre de mes, 1052) salen con las cifras de la foto del cierre: un pago que llegue después no los cambia.
  const cierres = await cargarCierres(supabase, paisId);
  for (const cierre of cierres) {
    const i = meses.findIndex((m) => m.periodo === cierre.mes);
    if (i < 0) continue;
    const foto = leerMeses([{ ...cierre.resumen, periodo: cierre.mes }])[0];
    if (opciones.conCostos && cierre.costeProductos !== null) foto.coste_productos = cierre.costeProductos;
    else if (!opciones.conCostos) delete foto.coste_productos;
    foto.cerrado = true;
    meses[i] = foto;
  }
  return { vista, enCurso, meses, primerMes: `${String(primero.fecha).slice(0, 7)}-01`, ...armarVista(meses, vista, enCurso) };
}
