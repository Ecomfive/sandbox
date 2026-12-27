// Cobros de tiendas: las tres tiendas y las cuentas donde cobran. Solo servidor.

import type { SupabaseClient } from "@supabase/supabase-js";
import { tiendasDeReporteria } from "@/lib/reporteria/periodo";
import type { CuentaCobros } from "./cobros-tiendas";
import { leerCuentas, type TiendaCobros } from "./cobros-tiendas-datos";

export const MODULO_COBROS = "cobros-tiendas";

/** Nuvo, Oferfy y Kenku, con las cuentas del banco donde entra su plata. */
export async function tiendasYCuentas(supabase: SupabaseClient): Promise<{ tiendas: TiendaCobros[]; cuentas: CuentaCobros[] }> {
  const [{ data }, cuentas] = await Promise.all([
    supabase.from("fin_unidades").select("id, nombre, paises!inner(codigo)").eq("clase", "tienda").eq("paises.codigo", "PA"),
    leerCuentas(supabase),
  ]);
  return { tiendas: tiendasDeReporteria((data ?? []).map((u) => ({ id: u.id as string, nombre: u.nombre as string }))), cuentas };
}
