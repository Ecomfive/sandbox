// Lo que toca la base y el almacén de «Recepción, dañados y mermas» (migración 1035). Sin permisos: los decide quien llama.

import type { SupabaseClient } from "@supabase/supabase-js";
import { detectarImagen } from "@/lib/seguridad/imagen";
import { detectarVideo } from "@/lib/seguridad/video";
import { BUCKET_DIFERENCIAS, rutasDePruebas } from "./diferencias";

export const SIN_MIGRACION_1035 = "Falta correr la migración 1035 (Recepción, dañados y mermas) en Supabase.";

export const faltaTabla = (e: { message?: string; code?: string } | null | undefined) => !!e && (e.code === "42P01" || e.code === "PGRST205" || /wms_diferencias|schema cache/i.test(e.message ?? ""));

export interface Prueba {
  ruta: string;
  video: boolean;
}

/** Los primeros bytes de un archivo del almacén, para saber qué es sin bajarlo entero. null si no se pudo leer. */
async function primerosBytes(supabase: SupabaseClient, ruta: string, cuantos = 64): Promise<Uint8Array | null> {
  try {
    const { data } = await supabase.storage.from(BUCKET_DIFERENCIAS).createSignedUrl(ruta, 60);
    if (!data?.signedUrl) return null;
    const r = await fetch(data.signedUrl, { headers: { Range: `bytes=0-${cuantos - 1}` }, signal: AbortSignal.timeout(20_000) });
    if (!r.ok || !r.body) return null;
    const lector = r.body.getReader();
    const partes: Uint8Array[] = [];
    let total = 0;
    while (total < cuantos) {
      const { done, value } = await lector.read();
      if (done || !value) break;
      partes.push(value);
      total += value.length;
    }
    await lector.cancel().catch(() => undefined);
    const bytes = new Uint8Array(total);
    let i = 0;
    for (const p of partes) {
      bytes.set(p, i);
      i += p.length;
    }
    return bytes.slice(0, cuantos);
  } catch {
    return null;
  }
}

/**
 * De las rutas que manda la pantalla, las que son de esa persona y de verdad son una foto o un video (se revisa el
 * contenido, no el nombre). Lo que no lo es se borra del almacén.
 */
export async function revisarPruebas(supabase: SupabaseClient, rutas: unknown, usuarioId: string): Promise<Prueba[]> {
  const candidatas = rutasDePruebas(rutas, usuarioId);
  const buenas: Prueba[] = [];
  const malas: string[] = [];
  for (const ruta of candidatas) {
    const bytes = await primerosBytes(supabase, ruta);
    if (bytes && detectarImagen(bytes)) buenas.push({ ruta, video: false });
    else if (bytes && detectarVideo(bytes)) buenas.push({ ruta, video: true });
    else malas.push(ruta);
  }
  if (malas.length) await supabase.storage.from(BUCKET_DIFERENCIAS).remove(malas);
  return buenas;
}

/** Un permiso de subida directa al almacén (lo crea si todavía no existe). */
export async function permisoDeSubida(supabase: SupabaseClient, ruta: string): Promise<{ ruta: string; token: string } | null> {
  let r = await supabase.storage.from(BUCKET_DIFERENCIAS).createSignedUploadUrl(ruta);
  if (r.error && /not found|does not exist/i.test(r.error.message)) {
    await supabase.storage.createBucket(BUCKET_DIFERENCIAS, { public: false, fileSizeLimit: 52428800 });
    r = await supabase.storage.from(BUCKET_DIFERENCIAS).createSignedUploadUrl(ruta);
  }
  return r.error || !r.data ? null : { ruta, token: r.data.token };
}

/** Enlaces temporales (una hora) para ver las pruebas. */
export async function firmarPruebas(supabase: SupabaseClient, rutas: string[]): Promise<Map<string, string>> {
  const salida = new Map<string, string>();
  const unicas = [...new Set(rutas)].slice(0, 400);
  if (!unicas.length) return salida;
  const { data } = await supabase.storage.from(BUCKET_DIFERENCIAS).createSignedUrls(unicas, 3600);
  for (const d of data ?? []) if (d.signedUrl && d.path) salida.set(d.path, d.signedUrl);
  return salida;
}

export const leerPruebas = (v: unknown): Prueba[] =>
  Array.isArray(v) ? v.flatMap((p) => (p && typeof p === "object" && typeof (p as Prueba).ruta === "string" ? [{ ruta: (p as Prueba).ruta, video: (p as Prueba).video === true }] : [])) : [];
