import "server-only";

import type { SupabaseClient } from "@supabase/supabase-js";
import { puedeVerPais } from "@/lib/paises-permitidos";
import { puedeVerPaisId } from "@/lib/seguridad/pais-acceso";
import { dondeSeGuarda, origenDeLaFila, PAIS_DEL_PANEL, unirOrigen, type FilaConOrigen, type OrigenSeleccion } from "./origen-seleccion";

/** Las columnas que hacen falta para saber de dónde vino una fila de Selección. */
export const COLUMNAS_ORIGEN = "tuwinner_clave, competencia_clave, scraping_producto_id, sugerencia_id";

const TABLA_COMPETENCIA: Record<string, string> = {
  dropi: "competencia_productos",
  drop: "drop_competencia_productos",
  effi: "effi_competencia_productos",
  dunamixfy: "dunamixfy_competencia_productos",
  droplatam: "droplatam_competencia_productos",
};

/** El país donde se trabaja todo lo elegido (Panamá). */
export async function paisDelPanel(supabase: SupabaseClient): Promise<{ id: string; codigo: string; nombre: string } | null> {
  const { data } = await supabase.from("paises").select("id, codigo, nombre").eq("codigo", PAIS_DEL_PANEL).maybeSingle();
  return data;
}

/**
 * El país con el que se guarda algo que entra a Selección: el del panel. Quien tiene los países limitados y no ve Panamá lo guarda en el
 * de origen, para no escribir en un país que no tiene; si el de origen tampoco es suyo, null y no se guarda (28 dic 2026). `origenId` null = el país de
 * origen no está en Configuración (Ecuador): solo cuenta el del panel.
 */
export async function paisParaSeleccion(supabase: SupabaseClient, permitidos: string[] | null, origenId: string | null): Promise<string | null> {
  const vePanel = permitidos === null || puedeVerPais(permitidos, PAIS_DEL_PANEL);
  const [panel, veOrigen] = await Promise.all([vePanel ? paisDelPanel(supabase) : null, puedeVerPaisId(supabase, permitidos, origenId)]);
  return dondeSeGuarda(panel?.id ?? null, origenId, veOrigen);
}

/** De qué país y proveedor vino cada fila, por su id. Si una fuente no responde, queda lo que dice la propia fila. */
export async function cargarOrigenes(supabase: SupabaseClient, filas: FilaConOrigen[]): Promise<Map<string, OrigenSeleccion>> {
  const deFuente = new Map<string, Partial<OrigenSeleccion>>();
  const uno = <T,>(v: T | T[] | null): T | null => (Array.isArray(v) ? (v[0] ?? null) : v);

  const tw = filas.filter((f) => f.tuwinner_clave);
  const scr = filas.filter((f) => f.scraping_producto_id);
  const sug = filas.filter((f) => f.sugerencia_id);
  const comp = new Map<string, { fila: string; producto: string }[]>();
  for (const f of filas) {
    const [plataforma, producto] = (f.competencia_clave ?? "").split("|");
    if (producto && TABLA_COMPETENCIA[plataforma]) comp.set(plataforma, [...(comp.get(plataforma) ?? []), { fila: f.id, producto }]);
  }
  await Promise.all([
    (async () => {
      if (!tw.length) return;
      const { data } = await supabase.from("tuwinner_productos").select("pais, dropi_id, proveedor").in("dropi_id", tw.map((f) => f.tuwinner_clave!.split("|")[1]));
      const de = new Map((data ?? []).map((p) => [`${p.pais}|${p.dropi_id}`, p]));
      for (const f of tw) {
        const p = de.get(f.tuwinner_clave!);
        if (p) deFuente.set(f.id, { pais: p.pais as string, proveedor: p.proveedor as string | null });
      }
    })(),
    (async () => {
      if (!scr.length) return;
      const { data } = await supabase.from("scraping_productos").select("id, scraping_proveedores(nombre, pais)").in("id", scr.map((f) => f.scraping_producto_id!));
      const de = new Map((data ?? []).map((p) => [p.id as string, uno(p.scraping_proveedores as { nombre: string; pais: string } | { nombre: string; pais: string }[] | null)]));
      for (const f of scr) {
        const p = de.get(f.scraping_producto_id!);
        if (p) deFuente.set(f.id, { pais: p.pais, proveedor: p.nombre });
      }
    })(),
    (async () => {
      if (!sug.length) return;
      const { data } = await supabase.from("sugerencias_clientes").select("id, paises(codigo)").in("id", sug.map((f) => f.sugerencia_id!));
      const de = new Map((data ?? []).map((s) => [s.id as string, uno(s.paises as { codigo: string } | { codigo: string }[] | null)]));
      for (const f of sug) deFuente.set(f.id, { pais: de.get(f.sugerencia_id!)?.codigo ?? null });
    })(),
    ...[...comp].map(async ([plataforma, suyos]) => {
      const { data } = await supabase.from(TABLA_COMPETENCIA[plataforma]).select("id, proveedor_nombre, paises(codigo)").in("id", suyos.map((s) => s.producto));
      const de = new Map((data ?? []).map((p) => [p.id as string, p]));
      for (const s of suyos) {
        const p = de.get(s.producto);
        if (p) deFuente.set(s.fila, { pais: uno(p.paises as { codigo: string } | { codigo: string }[] | null)?.codigo ?? null, proveedor: p.proveedor_nombre as string | null });
      }
    }),
  ]);
  return new Map(filas.map((f) => [f.id, unirOrigen(deFuente.get(f.id), origenDeLaFila(f))]));
}
