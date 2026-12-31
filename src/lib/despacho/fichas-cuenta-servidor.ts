// App de deliverys › las fichas de una cuenta en un día (ver `fichas-cuenta.ts`). Solo servidor; la cuenta sale de la sesión, nunca del navegador.

import type { SupabaseClient } from "@supabase/supabase-js";
import { esDeLaCuenta, type CuentaRepartidor } from "./cuenta-repartidor";
import { aFila, COLUMNAS_DESPACHO, tableroConsolidado } from "./datos";
import { sinDuplicados } from "./etiquetas";
import { cuentaDeFicha, fichaElegida, fichasDe, type FichaCuenta } from "./fichas-cuenta";

/** Sus fichas del día, la que se mira y la cuenta ya puesta en ella. Con un solo nombre no se consulta nada. */
export async function cargarFichas(supabase: SupabaseClient, cuenta: CuentaRepartidor, dia: string, pedida: unknown): Promise<{ fichas: FichaCuenta[]; ficha: FichaCuenta | null; cuenta: CuentaRepartidor }> {
  if (cuenta.couriers.length < 2) return { fichas: [], ficha: null, cuenta };
  const [filas, consolidado, cierres] = await Promise.all([
    supabase.from("mon_despachos").select(COLUMNAS_DESPACHO).eq("clase", "ciudad").is("archivado_en", null).eq("fecha_despacho", dia).limit(2000),
    tableroConsolidado(supabase),
    supabase.from("despacho_cierres").select("courier, estado").eq("dia", dia).in("courier", cuenta.couriers),
  ]);
  if (filas.error) throw new Error("No se pudieron leer tus pedidos. Vuelve a probar.");
  // Sin repetidas (consolidado y su tablero), como la ruta: el número de la ficha es el de sus pedidos.
  const suyas = ((filas.data ?? []) as unknown as Record<string, unknown>[]).filter((r) => esDeLaCuenta(cuenta, r.courier as string | null)).map((r) => aFila(r, "ciudad"));
  const fichas = fichasDe(cuenta.couriers, sinDuplicados(suyas, consolidado), (cierres.data ?? []) as { courier: string; estado: string }[]);
  const ficha = fichaElegida(fichas, pedida);
  return { fichas, ficha, cuenta: ficha ? cuentaDeFicha(cuenta, ficha.courier) : cuenta };
}
