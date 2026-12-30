import "server-only";

import type { SupabaseClient } from "@supabase/supabase-js";
import { indexar, type IndiceReferencias } from "@/lib/scraping/cruces";
import { cargarOtrasReferencias, cargarReferencias } from "@/lib/scraping/referencias";
import type { FotoLeida } from "@/lib/tuwinner/foto-leida";
import { cruzar, sinReferencias, type Cruce, type CruceGuardado, type IndicesCruce } from "./cruce";

export interface FilaACruzar {
  id: string;
  nombre: string;
  tuwinner_clave: string | null;
}

/** Lo que se ve en la columna «¿Lo tenemos?» de una fila. */
export interface CruceDeFila {
  cruce: (Cruce & { foto: string | null }) | null;
  otro: { por: string; en: string } | null;
  ia: CruceGuardado["ia"];
}

export async function cargarIndicesCruce(supabase: SupabaseClient): Promise<IndicesCruce> {
  const [base, otras] = await Promise.all([cargarReferencias(supabase), cargarOtrasReferencias(supabase)]);
  return { base, ...otras };
}

/** Lo que ya está en Selección sin descartar, venga de donde venga: para que otra fuente no mande el mismo producto dos veces (30 dic 2026). */
export async function cargarIndiceSeleccion(supabase: SupabaseClient): Promise<{ indice: IndiceReferencias; fotos: Map<string, string> }> {
  const { data } = await supabase.from("wms_seleccion_productos").select("id, numero, nombre, foto_url").neq("estado", "descartado").limit(1000);
  const filas = data ?? [];
  return {
    indice: indexar(filas.map((f) => ({ tipo: "test" as const, id: f.id as string, nombre: f.nombre as string, huella: null, detalle: `SEL-${String(f.numero).padStart(4, "0")}` }))),
    fotos: new Map(filas.filter((f) => /^https:\/\//.test((f.foto_url as string | null) ?? "")).map((f) => [f.id as string, f.foto_url as string])),
  };
}

/** Lo que cada fila ya creó por su cuenta (su test y el SKU de ese test) y su propia marca de Tu Winner no cuentan como «ya lo tenemos». */
async function propiasDe(supabase: SupabaseClient, filas: FilaACruzar[]): Promise<Set<string>> {
  const { data } = await supabase.from("wms_productos_test").select("id, sku_maestro_id").in("seleccion_id", filas.map((f) => f.id));
  return new Set([...(data ?? []).flatMap((t) => [t.id as string, (t.sku_maestro_id as string | null) ?? ""]), ...filas.flatMap((f) => [`seleccion|${f.id}`, `tuwinner|${f.tuwinner_clave}`])]);
}

/** La foto nuestra de cada coincidencia: la de su producto o, si no tiene, la de la compra, la publicación, el pedido o el Filtro. */
export async function fotosDe(supabase: SupabaseClient, indices: IndicesCruce, refs: Pick<Cruce, "lista" | "tipo" | "refId" | "nombre">[]): Promise<Map<string, string>> {
  const salida = new Map<string, string>();
  const skuDe = new Map(refs.map((r) => [r.refId, r.lista === "base" ? (indices.base.skuDe?.({ tipo: r.tipo, id: r.refId, nombre: r.nombre }) ?? null) : null]));
  const leer = async (tabla: string, columna: string, ids: string[]) => {
    if (!ids.length) return new Map<string, string>();
    // De a 100 por consulta: más ids no caben en la dirección (Scraping pide cientos).
    const trozos = Array.from({ length: Math.ceil(ids.length / 100) }, (_, i) => ids.slice(i * 100, i * 100 + 100));
    const data = (await Promise.all(trozos.map((t) => supabase.from(tabla).select(`id, ${columna}`).in("id", t).returns<Record<string, string | null>[]>()))).flatMap((r) => r.data ?? []);
    return new Map(data.filter((x) => /^https:\/\//.test(x[columna] ?? "")).map((x) => [x.id!, x[columna]!]));
  };
  const deLista = (prefijo: string) => refs.filter((r) => r.refId.startsWith(prefijo)).map((r) => r.refId.slice(prefijo.length));
  const [skus, compras, pubs, pedidos, filtros] = await Promise.all([
    leer("skus_maestros", "foto_url", [...new Set([...skuDe.values()].filter((x): x is string => !!x))]),
    leer("wms_compras", "foto_url", refs.filter((r) => r.lista === "base" && r.tipo === "compra").map((r) => r.refId)),
    leer("dropi_publicaciones", "foto_url", refs.filter((r) => r.lista === "base" && r.tipo === "publicacion").map((r) => r.refId)),
    leer("proveedor_pedidos", "foto_referencia", deLista("pedido|")),
    leer("wms_filtro_productos", "foto_url", deLista("filtro|")),
  ]);
  for (const r of refs) {
    const foto = skus.get(skuDe.get(r.refId) ?? "") ?? compras.get(r.refId) ?? pubs.get(r.refId) ?? pedidos.get(r.refId.replace("pedido|", "")) ?? filtros.get(r.refId.replace("filtro|", ""));
    if (foto) salida.set(r.refId, foto);
  }
  return salida;
}

/** Lo leído en la etiqueta de los que vinieron de Tu Winner. */
export async function etiquetasDe(supabase: SupabaseClient, filas: FilaACruzar[]): Promise<Map<string, FotoLeida>> {
  const claves = filas.filter((f) => f.tuwinner_clave);
  if (!claves.length) return new Map();
  const { data } = await supabase.from("tuwinner_productos").select("pais, dropi_id, foto_leida").in("dropi_id", claves.map((f) => f.tuwinner_clave!.split("|")[1]));
  const de = new Map((data ?? []).map((p) => [`${p.pais}|${p.dropi_id}`, p.foto_leida as FotoLeida | null]));
  return new Map(claves.flatMap((f) => (de.get(f.tuwinner_clave!) ? [[f.id, de.get(f.tuwinner_clave!)!] as const] : [])));
}

/** Vuelve a comparar las filas con todo lo nuestro. Sin la migración 1261 sale igual, sin lo decidido a mano. `yaCargando`: lo nuestro, si la pantalla ya lo pidió junto con sus otros datos. */
export async function cruzarFilas(supabase: SupabaseClient, filas: FilaACruzar[], yaCargando?: Promise<IndicesCruce>): Promise<{ indices: IndicesCruce; de: Map<string, CruceDeFila> }> {
  const [crudos, propias, etiquetas, guardadosR] = await Promise.all([
    yaCargando ?? cargarIndicesCruce(supabase),
    propiasDe(supabase, filas),
    etiquetasDe(supabase, filas),
    supabase.from("wms_seleccion_productos").select("id, cruce").in("id", filas.map((f) => f.id)).not("cruce", "is", null),
  ]);
  const guardados = new Map((guardadosR.error ? [] : (guardadosR.data ?? [])).map((g) => [g.id as string, g.cruce as CruceGuardado]));
  const indices: IndicesCruce = { ...crudos, base: sinReferencias(crudos.base, (r) => propias.has(r.id)), registrados: sinReferencias(crudos.registrados, (r) => propias.has(r.id)) };
  const cruces = filas.map((f) => ({ id: f.id, guardado: guardados.get(f.id) ?? null, cruce: cruzar(f.nombre, etiquetas.get(f.id) ?? null, indices, guardados.get(f.id) ?? null) }));
  const fotos = await fotosDe(supabase, indices, cruces.flatMap((c) => (c.cruce ? [c.cruce] : [])));
  return {
    indices,
    de: new Map(cruces.map((c) => [c.id, { cruce: c.cruce ? { ...c.cruce, foto: fotos.get(c.cruce.refId) ?? null } : null, otro: c.guardado?.otro ? { por: c.guardado.otro.por, en: c.guardado.otro.en } : null, ia: c.guardado?.ia ?? null }])),
  };
}

/** La de una sola fila, para frenar «Enviar a Test» y la campaña. */
export async function cruceDeUna(supabase: SupabaseClient, seleccionId: string): Promise<CruceDeFila | null> {
  const { data } = await supabase.from("wms_seleccion_productos").select("id, nombre, tuwinner_clave").eq("id", seleccionId).maybeSingle();
  return data ? ((await cruzarFilas(supabase, [data as FilaACruzar])).de.get(seleccionId) ?? null) : null;
}
