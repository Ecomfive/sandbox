// Cierre del día › las fotos de los depósitos ya guardadas (31 dic 2026). Solo servidor: la carpeta sale de la cuenta de la sesión, nunca del navegador.

import type { SupabaseClient } from "@supabase/supabase-js";
import type { CuentaRepartidor } from "./cuenta-repartidor";
import type { CierreGuardado } from "./datos-repartidor";
import { carpetaDepositos, enRuta, ultimasFotos } from "./depositos";

const BUCKET = "despacho-comprobantes";

export interface DepositoGuardado {
  tienda: string;
  /** «storage:cierres/…»: como se guarda en el cierre. */
  archivo: string;
  junto: boolean;
  /** Para verla (enlace firmado por una hora). */
  url: string | null;
}

/** La foto de cada tienda del cierre: la última que subió o, si no subió otra, la que ya iba en el cierre enviado. */
export async function depositosGuardados(supabase: SupabaseClient, cuenta: Pick<CuentaRepartidor, "id" | "courier">, dia: string, tiendas: string[], cierre: CierreGuardado | null, conEnlace = true): Promise<DepositoGuardado[]> {
  const carpeta = carpetaDepositos(cuenta.id, dia, cuenta.courier);
  const { data } = await supabase.storage.from(BUCKET).list(carpeta, { limit: 200, sortBy: { column: "created_at", order: "desc" } });
  const ultimas = ultimasFotos((data ?? []).map((f) => f.name));
  const res: DepositoGuardado[] = [];
  for (const tienda of tiendas) {
    const foto = ultimas.get(enRuta(tienda));
    const delCierre = cierre?.depositos.find((d) => d.tienda === tienda);
    const archivo = foto ? `storage:${carpeta}/${foto.nombre}` : (delCierre?.archivo ?? null);
    if (archivo) res.push({ tienda, archivo, junto: foto ? foto.junto : (delCierre?.junto ?? false), url: null });
  }
  if (conEnlace && res.length) {
    const { data: firmados } = await supabase.storage.from(BUCKET).createSignedUrls(res.map((d) => d.archivo.replace(/^storage:/, "")), 3600);
    res.forEach((d, i) => (d.url = firmados?.[i]?.signedUrl ?? null));
  }
  return res;
}
