import "server-only";

// La huella de las fotos del catálogo de la competencia que todavía no la tienen (24 nov 2026): la misma cuenta que hacía el receptor de scripts
// (scripts/scraping-proveedores.ts › calcularHuellas), ahora en el servidor para «Drop: competencia» de Datos. Con tope de tiempo: lo que no alcance se hace en
// la próxima lectura.

import type { SupabaseClient } from "@supabase/supabase-js";
import { huellaFoto } from "@/lib/wms/huella-foto";
import { descargarPublico } from "@/lib/seguridad/url-externa";

/**
 * Tope de una foto del catálogo (auditoría de seguridad, 7 dic 2026). Las direcciones vienen del catálogo de Dropi, Drop o Effi, que escriben
 * sus proveedores (datos de terceros): se bajan solo con `descargarPublico` (http(s) a un host público, puertos 80/443, cada redirección
 * revisada, 10 s y este tamaño máximo), nunca con un `fetch` directo que seguía redirecciones a la red interna y leía todo el cuerpo.
 */
const MAX_BYTES_FOTO = 10 * 1024 * 1024;

/** Calcula y guarda la huella de las fotos sin huella de esa tabla (filtradas por `columna = filtro`), de 8 en 8, hasta `hastaMs`. Devuelve cuántas guardó. */
export function huellasCatalogo(supabase: SupabaseClient, hastaMs: number) {
  return async (filtro: string, tabla: string, columna: string): Promise<number> => {
    const cola: { id: string; foto_url: string | null }[] = [];
    for (let desde = 0; ; desde += 1000) {
      const { data, error } = await supabase.from(tabla).select("id, foto_url").eq(columna, filtro).not("foto_url", "is", null).is("foto_huella", null).order("id").range(desde, desde + 999);
      if (error) return 0;
      cola.push(...((data ?? []) as { id: string; foto_url: string | null }[]));
      if ((data ?? []).length < 1000) break;
    }
    let hechas = 0;
    await Promise.all(
      Array.from({ length: 8 }, async () => {
        for (let f = cola.shift(); f && Date.now() < hastaMs; f = cola.shift()) {
          try {
            if (!f.foto_url) continue;
            const descarga = await descargarPublico(f.foto_url, MAX_BYTES_FOTO);
            if ("error" in descarga) continue;
            const huella = await huellaFoto(descarga.bytes);
            if (huella && !(await supabase.from(tabla).update({ foto_huella: huella }).eq("id", f.id)).error) hechas++;
          } catch {
            // Una foto que no baja se intenta en la próxima lectura.
          }
        }
      }),
    );
    return hechas;
  };
}
