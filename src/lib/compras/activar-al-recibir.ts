import type { SupabaseClient } from "@supabase/supabase-js";
import { registrarAuditoriaLote, type EntradaAuditoria } from "@/lib/auditoria";
import { pasarTestsAFiltro } from "@/lib/productos-test/pasar-a-filtro";

// Un producto nuevo se activa solo cuando se recibe (29 dic 2026, pedido de Jhokser: el Intimate Rose Inositol, #0558, llevaba meses «Inactivo» aunque ya había llegado y se había recibido, y solo se
// activó a mano). «Recibir» es dar la llegada a puerto por recepcionada (Llegadas a puerto › Archivar) o recibir la compra en el inventario. Solo pasa de Inactivo a Activo, y solo si nadie lo dejó
// Inactivo a propósito: un producto que una persona pasó a Inactivo o Descontinuado se queda como lo decidió. Descontinuado y Test no se tocan.

/** Lo que se guarda como «Estado» en la auditoría al cambiar el estado de un producto (`aplicarEstado`): «Inactivo», «Activo (desde Compras)», … */
export function dejadoAPropositoDe(estadoDespues: unknown): boolean {
  const t = String(estadoDespues ?? "").trim();
  return t.startsWith("Inactivo") || t.startsWith("Descontinuado");
}

/** Si un producto pasa a Activo al recibirlo: está Inactivo y ningún cambio de estado suyo lo dejó Inactivo o Descontinuado. */
export function activarAlRecibir(clase: string | null | undefined, estadosAnteriores: readonly unknown[]): boolean {
  return clase === "inactivo" && !estadosAnteriores.some(dejadoAPropositoDe);
}

export interface ProductoActivado {
  id: string;
  codigo: string;
  nombre: string;
}

const EN_TANDAS = 150;

/**
 * Activa los productos Inactivos de esas compras que nadie dejó Inactivos a propósito (ver arriba). `itemIds` limita a las líneas recibidas; sin él, todas las líneas de las compras. Una variante también
 * activa a su producto principal. Nunca lanza: un fallo no debe romper la recepción. Quien llama revalida `/producto`, `/inventario` y, si `filtro`, `/filtro-productos`.
 */
export async function activarProductosAlRecibir(
  supabase: SupabaseClient,
  compraIds: readonly string[],
  opciones: { itemIds?: readonly string[]; donde: string },
): Promise<{ activados: ProductoActivado[]; filtro: boolean }> {
  const vacio = { activados: [] as ProductoActivado[], filtro: false };
  try {
    if (!compraIds.length) return vacio;
    let q = supabase.from("wms_compra_items").select("compra_id, sku_maestro_id").in("compra_id", [...compraIds]).not("sku_maestro_id", "is", null);
    if (opciones.itemIds) {
      if (!opciones.itemIds.length) return vacio;
      q = q.in("id", [...opciones.itemIds]);
    }
    const { data: items, error } = await q;
    if (error || !items?.length) return vacio;
    const compraDe = new Map<string, string>();
    for (const i of items) if (!compraDe.has(String(i.sku_maestro_id))) compraDe.set(String(i.sku_maestro_id), String(i.compra_id));

    // Los productos de las líneas y, si alguno es una variante, su producto principal.
    const { data: lineas } = await supabase.from("skus_maestros").select("id, padre_id").in("id", [...compraDe.keys()]);
    const candidatos = new Map<string, string>(); // producto → compra
    for (const l of lineas ?? []) {
      const compra = compraDe.get(String(l.id))!;
      candidatos.set(String(l.id), compra);
      if (l.padre_id) candidatos.set(String(l.padre_id), compra);
    }
    const ids = [...candidatos.keys()];
    const inactivos: { id: string; codigo: string; nombre: string }[] = [];
    for (let i = 0; i < ids.length; i += EN_TANDAS) {
      const { data } = await supabase.from("skus_maestros").select("id, codigo, nombre, clase, tipo").in("id", ids.slice(i, i + EN_TANDAS)).eq("clase", "inactivo");
      for (const p of data ?? []) if (p.tipo !== "combo") inactivos.push({ id: String(p.id), codigo: String(p.codigo ?? ""), nombre: String(p.nombre ?? "") });
    }
    if (!inactivos.length) return vacio;

    // Los cambios de estado que ya tuvo cada uno: si alguno lo dejó Inactivo o Descontinuado, lo decidió una persona.
    const anteriores = new Map<string, unknown[]>();
    for (let i = 0; i < inactivos.length; i += EN_TANDAS) {
      const { data, error: eAud } = await supabase
        .from("historial_auditoria")
        .select("entidad_id, despues")
        .eq("accion", "cambiar_clase_producto")
        .eq("entidad", "skus_maestros")
        .in("entidad_id", inactivos.slice(i, i + EN_TANDAS).map((p) => p.id));
      // Sin poder leer su historial no se sabe si lo dejaron Inactivo a propósito: no se toca nada.
      if (eAud) return vacio;
      for (const a of data ?? []) anteriores.set(String(a.entidad_id), [...(anteriores.get(String(a.entidad_id)) ?? []), (a.despues as { Estado?: unknown } | null)?.Estado]);
    }
    const aActivar = inactivos.filter((p) => activarAlRecibir("inactivo", anteriores.get(p.id) ?? []));
    if (!aActivar.length) return vacio;

    const { data: compras } = await supabase.from("wms_compras").select("id, codigo").in("id", [...new Set(aActivar.map((p) => candidatos.get(p.id)!))]);
    const codigoDe = new Map((compras ?? []).map((c) => [String(c.id), String(c.codigo ?? "")]));

    const activados: ProductoActivado[] = [];
    const auditoria: EntradaAuditoria[] = [];
    let filtro = false;
    for (const p of aActivar) {
      // Solo si sigue Inactivo: otra persona pudo cambiarlo mientras tanto.
      const { data: cambiado, error: eUp } = await supabase.from("skus_maestros").update({ clase: "fisico" }).eq("id", p.id).eq("clase", "inactivo").select("id");
      if (eUp || !cambiado?.length) continue;
      activados.push(p);
      const compra = codigoDe.get(candidatos.get(p.id)!);
      auditoria.push({
        accion: "cambiar_clase_producto",
        entidad: "skus_maestros",
        entidadId: p.id,
        antes: { Estado: "Inactivo" },
        despues: { Estado: `Activo (${opciones.donde}${compra ? ` la compra ${compra}` : ""})` },
      });
      if (await pasarTestsAFiltro(supabase, { skuId: p.id })) filtro = true;
    }
    await registrarAuditoriaLote(auditoria).catch(() => null);
    return { activados, filtro };
  } catch {
    return vacio;
  }
}
