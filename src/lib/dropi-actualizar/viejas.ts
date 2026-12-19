// Las órdenes de Dropi con más de 30 días que el sistema todavía tiene sin terminar (extensión 0.13.0, 19 dic 2026): la lectura diaria solo mira los últimos 30
// días, así que una orden que cambió de estado después (en tránsito → entregada, en proceso de devolución → devolución…) no se actualizaba nunca. El panel
// «Actualizar Dropi» le pasa esta lista al lector, que las pide una por una. Solo servidor.

import type { SupabaseClient } from "@supabase/supabase-js";

/** Estados que ya no cambian: no hace falta volver a leerlos. */
export const ESTADOS_TERMINADOS = ["ENTREGADO", "DEVOLUCION", "DEVOLUCION EN BODEGA", "CANCELADO", "RECHAZADO", "CANCELADO POR TRANSPORTADORA", "SINIESTRO", "INCAUTADO"];

/** Cuántas se piden por lectura (cada una es una consulta a Dropi: unas 500 son 5 minutos). Primero las más viejas. */
export const MAX_VIEJAS = 500;

/** `[número de la orden en Dropi, fecha del pedido]`. */
export type OrdenVieja = [number, string];

/** Deja solo lo que la extensión acepta: número entero y fecha AAAA-MM-DD, sin repetidas y con tope. */
export function armarViejas(filas: { referencia_externa: unknown; fecha: unknown; estado?: unknown }[], max = MAX_VIEJAS): OrdenVieja[] {
  const vistas = new Set<number>();
  const lista: OrdenVieja[] = [];
  for (const f of filas) {
    const ref = String(f.referencia_externa ?? "");
    const fecha = String(f.fecha ?? "").slice(0, 10);
    if (!/^\d{1,12}$/.test(ref) || !/^\d{4}-\d{2}-\d{2}$/.test(fecha)) continue;
    if (ESTADOS_TERMINADOS.includes(String(f.estado ?? "").trim().toUpperCase())) continue;
    const id = Number(ref);
    if (vistas.has(id)) continue;
    vistas.add(id);
    lista.push([id, fecha]);
    if (lista.length >= max) break;
  }
  return lista;
}

/** «AAAA-MM-DD» de Panamá, `dias` atrás. */
export function diaPanama(dias: number, ahora = Date.now()): string {
  return new Date(ahora - dias * 86400000).toLocaleDateString("en-CA", { timeZone: "America/Panama" });
}

/** Las órdenes de Dropi de un país (código «pa», «cr»…) con más de 30 días y sin terminar, de la más vieja a la más nueva. */
export async function cargarViejasSinTerminar(supabase: SupabaseClient, paisCodigo: string): Promise<OrdenVieja[]> {
  const { data: pais } = await supabase.from("paises").select("id").eq("codigo", paisCodigo.toUpperCase()).maybeSingle();
  const { data: dropi } = await supabase.from("plataformas").select("id").eq("nombre", "Dropi").maybeSingle();
  if (!pais || !dropi) return [];
  const { data, error } = await supabase
    .from("ordenes")
    .select("referencia_externa, fecha, estado")
    .eq("pais_id", pais.id)
    .eq("plataforma_id", dropi.id)
    .lt("fecha", diaPanama(30))
    .not("estado", "in", `(${ESTADOS_TERMINADOS.map((e) => `"${e}"`).join(",")})`)
    .order("fecha")
    .limit(MAX_VIEJAS * 2);
  if (error) return [];
  return armarViejas(data ?? []);
}
