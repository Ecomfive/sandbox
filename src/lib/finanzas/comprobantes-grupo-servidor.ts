// Los archivos de los comprobantes de los movimientos del grupo, en el servidor (no son acciones: los permisos los comprueba quien
// llama). Los usan `tesoreria/grupo-actions.ts` y `tesoreria/grupo/comprobantes-actions.ts`.

import type { SupabaseClient } from "@supabase/supabase-js";
import { rutaDeGrupo, type ComprobanteGrupo } from "./comprobantes-grupo";
import { BUCKET_COMPROBANTES, revisarArchivoSubido } from "./comprobantes-servidor";

/** Borra archivos que ya ningún movimiento tiene. Sin poder comprobarlo (o sin la migración 1226) no borra nada. */
export async function borrarComprobantesSueltos(supabase: SupabaseClient, rutas: string[]): Promise<void> {
  const sueltas: string[] = [];
  for (const ruta of rutas.filter(rutaDeGrupo)) {
    const { data, error } = await supabase.from("fin_grupo_movimientos").select("id").contains("comprobantes", JSON.stringify([{ ruta }])).limit(1);
    if (!error && !data?.length) sueltas.push(ruta);
  }
  if (sueltas.length) await supabase.storage.from(BUCKET_COMPROBANTES).remove(sueltas);
}

/** Revisa los archivos recién subidos (imagen o PDF por su contenido, hasta 15 MB). Con uno malo no sirve ninguno. */
export async function revisarNuevos(nuevos: { ruta: string; nombre: string }[]): Promise<ComprobanteGrupo[] | { error: string }> {
  const r = await Promise.all(nuevos.map(async (n) => ({ n, rev: await revisarArchivoSubido(n.ruta) })));
  const salida: ComprobanteGrupo[] = [];
  for (const { n, rev } of r) {
    if ("error" in rev) return { error: `${n.nombre}: ${rev.error}` };
    salida.push({ ...n, tipo: rev.tipo });
  }
  return salida;
}
