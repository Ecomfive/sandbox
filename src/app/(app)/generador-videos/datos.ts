// Lo que muestran las páginas del Generador de videos. Solo servidor.

import type { SupabaseClient } from "@supabase/supabase-js";
import { apagada } from "@/lib/videos/puente";
import { gastoActual, leerAjustes, type Ajustes } from "@/lib/videos/servidor";
import { BUCKET_VIDEOS, ES_BASE } from "@/lib/videos/videos";

export interface EstiloVista {
  id: string;
  clave: string;
  nombre: string;
  descripcion: string;
  tipo: "animacion" | "guion";
  estado: "estudiando" | "por_revisar" | "aprobado" | "apagado" | "error";
  esBase: boolean;
  error: string | null;
  muestra: string | null;
}
export interface GastoVista {
  gastado: number;
  comprometido: number;
  topeMes: number;
  topeVideo: number;
}

/** La computadora de quien mira. `null` si no ha conectado ninguna. */
export interface ComputadoraVista {
  vistoEn: string | null;
  apagada: boolean;
}
export async function computadoraDe(supabase: SupabaseClient, perfilId: string | null): Promise<ComputadoraVista | null> {
  if (!perfilId) return null;
  const { data } = await supabase.from("gv_computadoras").select("visto_en").eq("perfil_id", perfilId).maybeSingle();
  return data ? { vistoEn: data.visto_en as string | null, apagada: apagada(data.visto_en as string | null, Date.now()) } : null;
}

/** Enlaces para ver archivos del bucket privado (6 horas: un video largo no se corta a la mitad). */
export async function enlaces(supabase: SupabaseClient, rutas: (string | null | undefined)[], descargar = false): Promise<Map<string, string>> {
  const buenas = [...new Set(rutas.filter((r): r is string => !!r))];
  if (!buenas.length) return new Map();
  const { data } = await supabase.storage.from(BUCKET_VIDEOS).createSignedUrls(buenas, 6 * 3600, descargar ? { download: true } : undefined);
  return new Map((data ?? []).flatMap((f) => (f.path && f.signedUrl ? [[f.path, f.signedUrl] as const] : [])));
}

/** Los ajustes (que ponen lo de base la primera vez), el gasto del mes y las animaciones. `null` si falta la migración 1235 o la 1237. */
export async function cargarComun(supabase: SupabaseClient): Promise<{ ajustes: Ajustes; gasto: GastoVista; estilos: EstiloVista[] } | null> {
  const [ajustes, puente] = await Promise.all([leerAjustes(supabase), supabase.from("gv_computadoras").select("id", { count: "exact", head: true })]);
  if (!ajustes || puente.error) return null;
  const [g, { data }] = await Promise.all([gastoActual(supabase), supabase.from("gv_estilos").select("id, clave, nombre, descripcion, tipo, estado, origen, error, muestra_ruta").order("creado_en").limit(200)]);
  const urls = await enlaces(supabase, (data ?? []).map((e) => e.muestra_ruta));
  const estilos = (data ?? []).map((e) => ({
    id: e.id as string,
    clave: e.clave as string,
    nombre: e.nombre as string,
    descripcion: e.descripcion as string,
    tipo: e.tipo as EstiloVista["tipo"],
    estado: e.estado as EstiloVista["estado"],
    esBase: e.origen === "base",
    error: e.error as string | null,
    muestra: e.muestra_ruta ? (urls.get(e.muestra_ruta) ?? null) : e.origen === "base" && ES_BASE(e.clave) ? `/videos-base/${e.clave}.jpg` : null,
  }));
  return { ajustes, gasto: { ...g, topeMes: ajustes.tope_mes_usd, topeVideo: ajustes.tope_video_usd }, estilos };
}
