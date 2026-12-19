import type { SupabaseClient } from "@supabase/supabase-js";
import { prioridadDe } from "./automatico";

/** Un texto para `ilike` que no trate `%`, `_` ni `\` como comodines. */
const literal = (t: string) => t.replace(/[\\%_]/g, (c) => "\\" + c);
const BUCKET = "wms-productos";
const PREFIJO = `${process.env.NEXT_PUBLIC_SUPABASE_URL}/storage/v1/object/public/${BUCKET}/`;

/** Copia la foto del producto a `filtros/<uuid>/` y devuelve su URL pública (o null si no tiene o no se pudo copiar). */
async function copiarFoto(supabase: SupabaseClient, url: string | null | undefined): Promise<string | null> {
  if (!url || !url.startsWith(PREFIJO)) return null;
  const origen = url.slice(PREFIJO.length);
  if (origen.includes("..")) return null;
  const destino = `filtros/${crypto.randomUUID()}/${(origen.split("/").pop() ?? "foto").replace(/[^A-Za-z0-9._-]+/g, "-")}`;
  const { error } = await supabase.storage.from(BUCKET).copy(origen, destino);
  return error ? null : PREFIJO + destino;
}

const numero = (v: unknown) => (v === null || v === undefined ? null : Number(v));

/**
 * La prioridad con que llega a Filtro de productos, la misma de Test productos y Producto (19 dic 2026, Hernán: Flex-a, CPA $0.95, llegaba
 * «Normal»): «alta» con CPA menor a $2; si no, «normal».
 */
export const prioridadFiltro = (cpa: number | null): "alta" | "normal" => (prioridadDe(cpa) === "alta" ? "alta" : "normal");

/** Estados de un test que lo dan por ganador: «winner» y «enviado a compras». */
export const ESTADOS_WINNER_FILTRO = new Set(["winner", "enviado_a_compras"]);

/**
 * Qué pasa a Filtro de productos de un test (19 dic 2026, Hernán: «siempre deben pasar los winner para poder cotizarlos»). Puro, con prueba.
 * - Producto **Activo** (`fisico`): pasa el test, como desde el 12 oct 2026.
 * - Producto todavía **en Test**: pasa solo si el test es winner y el producto no se ha comprado (ni está marcado «Ya se compra como»).
 *   Un **combo** no se cotiza entero: pasan sus **componentes** que faltan por comprar (Compras cotiza las partes).
 * - Inactivo, descontinuado o sin producto: nada.
 */
export function queVaAlFiltro(p: {
  estadoTest: string;
  clase: string | null;
  tipo: string | null;
  comprado: boolean;
  componentes: { id: string; clase: string | null; comprado: boolean }[];
}): { tipo: "test" } | { tipo: "componentes"; ids: string[] } | null {
  if (p.clase === "fisico") return { tipo: "test" };
  if (p.clase !== "test" || !ESTADOS_WINNER_FILTRO.has(p.estadoTest) || p.comprado) return null;
  if (p.tipo === "combo") {
    const ids = p.componentes.filter((c) => !c.comprado && (c.clase === "fisico" || c.clase === "test")).map((c) => c.id);
    return ids.length ? { tipo: "componentes", ids } : null;
  }
  return { tipo: "test" };
}

/** Productos comprados (con una orden no anulada) o marcados «Ya se compra como», de entre `ids`. */
async function compradosDe(supabase: SupabaseClient, ids: string[]): Promise<Set<string>> {
  const set = new Set<string>();
  if (!ids.length) return set;
  const [items, como] = await Promise.all([
    supabase.from("wms_compra_items").select("sku_maestro_id, wms_compras(anulada_en)").in("sku_maestro_id", ids),
    supabase.from("producto_comprado_como").select("sku_maestro_id").in("sku_maestro_id", ids),
  ]);
  for (const f of (items.data ?? []) as { sku_maestro_id: string; wms_compras: { anulada_en: string | null } | { anulada_en: string | null }[] | null }[]) {
    const c = Array.isArray(f.wms_compras) ? f.wms_compras[0] : f.wms_compras;
    if (!c?.anulada_en) set.add(f.sku_maestro_id);
  }
  for (const f of (como.data ?? []) as { sku_maestro_id: string }[]) set.add(f.sku_maestro_id);
  return set;
}

/**
 * Todo producto de Test productos **vinculado** a un producto que está **Activo** en Producto pasa a Filtro de productos
 * (12 oct 2026), en «Cotizar», con su foto y sus métricas del test. Desde el 19 dic 2026 también el **winner** cuyo producto sigue
 * en Test y no se ha comprado (de un combo, sus componentes que faltan): ver `queVaAlFiltro`. No se duplica: si ya hay una fila de
 * ese test (migración 0100) o del mismo producto, o una del mismo nombre en el mismo país, se deja como está. Se llama al crear o
 * editar un producto en test, al pasar un producto a Activo y cuando la lectura de Meta decide un winner. Nunca lanza; devuelve
 * cuántos agregó.
 */
export async function pasarTestsAFiltro(supabase: SupabaseClient, por: { testIds?: string[]; skuId?: string }): Promise<number> {
  try {
    let q = supabase
      .from("wms_productos_test")
      .select("id, nombre, estado, pais_id, sku_maestro_id, metrica_oferta, metrica_cpm, metrica_efectividad, metrica_hook_rate, metrica_ctr, metrica_cpa, metrica_gasto, metrica_compras, metrica_cvr, skus_maestros(clase, tipo, foto_url)")
      .not("sku_maestro_id", "is", null);
    if (por.testIds) q = q.in("id", por.testIds);
    if (por.skuId) q = q.eq("sku_maestro_id", por.skuId);
    const { data: tests } = await q;
    let agregados = 0;
    for (const t of tests ?? []) {
      const sku = (Array.isArray(t.skus_maestros) ? t.skus_maestros[0] : t.skus_maestros) as { clase: string; tipo: string | null; foto_url: string | null } | null;
      if (!sku) continue;
      // Los componentes de un combo (solo hace falta leerlos si el winner es un combo todavía en Test).
      let componentes: { id: string; clase: string | null; nombre: string; foto_url: string | null; comprado: boolean }[] = [];
      let comprado = false;
      if (sku.clase === "test" && ESTADOS_WINNER_FILTRO.has(String(t.estado))) {
        const { data: filas } = sku.tipo === "combo"
          ? await supabase.from("sku_maestro_componentes").select("componente:componente_id(id, clase, nombre, foto_url)").eq("combo_id", t.sku_maestro_id)
          : { data: [] };
        const partes = ((filas ?? []) as { componente: { id: string; clase: string | null; nombre: string; foto_url: string | null } | { id: string; clase: string | null; nombre: string; foto_url: string | null }[] | null }[])
          .map((f) => (Array.isArray(f.componente) ? f.componente[0] : f.componente))
          .filter((c): c is { id: string; clase: string | null; nombre: string; foto_url: string | null } => !!c);
        const compradosSet = await compradosDe(supabase, [String(t.sku_maestro_id), ...partes.map((c) => c.id)]);
        comprado = compradosSet.has(String(t.sku_maestro_id));
        componentes = partes.map((c) => ({ ...c, comprado: compradosSet.has(c.id) }));
      }
      const va = queVaAlFiltro({ estadoTest: String(t.estado), clase: sku.clase, tipo: sku.tipo, comprado, componentes });
      if (!va) continue;
      const metricas = {
        metrica_oferta: numero(t.metrica_oferta),
        metrica_cpm: numero(t.metrica_cpm),
        metrica_efectividad: numero(t.metrica_efectividad),
        metrica_hook_rate: numero(t.metrica_hook_rate),
        metrica_ctr: numero(t.metrica_ctr),
        metrica_cpa: numero(t.metrica_cpa),
        metrica_gasto: numero(t.metrica_gasto),
        metrica_compras: numero(t.metrica_compras),
        metrica_cvr: numero(t.metrica_cvr),
      };

      if (va.tipo === "componentes") {
        // Cada componente que falta por comprar, una fila propia (sin el test: el índice único es uno por test), con las métricas del combo.
        for (const c of componentes.filter((x) => va.ids.includes(x.id))) {
          const { data: yaSku } = await supabase.from("wms_filtro_productos").select("id").eq("sku_maestro_id", c.id).limit(1);
          if (yaSku?.length) continue;
          const { data: yaNombre } = await supabase.from("wms_filtro_productos").select("id").eq("pais_id", t.pais_id).ilike("nombre", literal(c.nombre.trim())).limit(1);
          if (yaNombre?.length) continue;
          const { error } = await supabase.from("wms_filtro_productos").insert({
            pais_id: t.pais_id,
            nombre: c.nombre,
            foto_url: await copiarFoto(supabase, c.foto_url),
            estado_registro: "cotizar",
            estado: "pendiente",
            prioridad: prioridadFiltro(numero(t.metrica_cpa)),
            ...metricas,
            comentarios: `Componente del combo winner «${t.nombre}» (Test productos); las métricas son las del combo.`,
            sku_maestro_id: c.id,
          });
          if (!error) agregados++;
        }
        continue;
      }
      const { data: yaProducto } = sku.clase === "test" ? await supabase.from("wms_filtro_productos").select("id").eq("sku_maestro_id", t.sku_maestro_id).limit(1) : { data: [] };
      if (yaProducto?.length) continue;

      // ¿Ya está? Por el test (con la migración 0100) o por el nombre en el mismo país.
      const porTest = await supabase.from("wms_filtro_productos").select("id").eq("producto_test_id", t.id).limit(1);
      const conColumna = !porTest.error;
      if (porTest.data?.length) continue;
      const { data: porNombre } = await supabase
        .from("wms_filtro_productos")
        .select("id")
        .eq("pais_id", t.pais_id)
        .ilike("nombre", literal(String(t.nombre).trim()))
        .limit(1);
      if (porNombre?.length) {
        if (conColumna) await supabase.from("wms_filtro_productos").update({ producto_test_id: t.id, sku_maestro_id: t.sku_maestro_id }).eq("id", porNombre[0].id).is("producto_test_id", null);
        continue;
      }

      // La foto se COPIA a la carpeta de Filtro (como hace Compras): compartir la del producto hacía que editar o borrar la
      // fila de Filtro borrara la foto del producto, y al revés.
      const fotoFiltro = await copiarFoto(supabase, sku.foto_url);
      const { error } = await supabase.from("wms_filtro_productos").insert({
        pais_id: t.pais_id,
        nombre: t.nombre,
        foto_url: fotoFiltro,
        estado_registro: "cotizar",
        estado: "pendiente",
        prioridad: prioridadFiltro(numero(t.metrica_cpa)),
        ...metricas,
        comentarios: sku.clase === "fisico" ? "Viene de Test productos (vinculado a un producto Activo)." : "Winner de Test productos sin comprar (el producto sigue en Test).",
        ...(conColumna ? { producto_test_id: t.id, sku_maestro_id: t.sku_maestro_id } : {}),
      });
      if (!error) agregados++;
    }
    return agregados;
  } catch {
    return 0;
  }
}
