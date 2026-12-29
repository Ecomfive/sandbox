import type { SupabaseClient } from "@supabase/supabase-js";
import { registrarAuditoriaLote, type EntradaAuditoria } from "@/lib/auditoria";
import { pasarTestsAFiltro } from "@/lib/productos-test/pasar-a-filtro";

// Un producto se activa solo cuando se recibe (29 dic 2026, pedido de Jhokser: el Intimate Rose Inositol, #0558, llevaba meses «Inactivo» aunque ya había llegado y se había recibido, y solo se activó a
// mano; después pidió que también pasen a Activo los Descontinuados y los Test). «Recibir» es dar la llegada a puerto por recepcionada (Llegadas a puerto › Archivar) o recibir la compra en el inventario:
// la mercancía llegó, así que el producto se vende y tiene que estar Activo.

/** Los estados que pasan a Activo al recibir el producto (el valor de `skus_maestros.clase`) y cómo se llaman en la auditoría. */
export const ESTADOS_QUE_SE_ACTIVAN: Readonly<Record<string, string>> = { inactivo: "Inactivo", descontinuado: "Descontinuado", test: "Test" };

/** Si un producto pasa a Activo al recibirlo: cualquier estado menos Activo (los compuestos se compran por sus componentes y no pasan por aquí). */
export function activarAlRecibir(clase: string | null | undefined): boolean {
  return !!clase && Object.prototype.hasOwnProperty.call(ESTADOS_QUE_SE_ACTIVAN, clase);
}

export interface ProductoActivado {
  id: string;
  codigo: string;
  nombre: string;
  /** El estado que tenía. */
  clase: string;
}

const EN_TANDAS = 150;

/**
 * Pasa a Activo los productos de esas compras que estaban Inactivos, Descontinuados o en Test. `itemIds` limita a las líneas recibidas; sin él, todas las líneas de las compras. Una variante también activa
 * a su producto principal. Nunca lanza: un fallo no debe romper la recepción. Quien llama revalida `/producto`, `/inventario` y, si `filtro`, `/filtro-productos`.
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
    const aActivar: ProductoActivado[] = [];
    for (let i = 0; i < ids.length; i += EN_TANDAS) {
      const { data } = await supabase.from("skus_maestros").select("id, codigo, nombre, clase, tipo").in("id", ids.slice(i, i + EN_TANDAS)).in("clase", Object.keys(ESTADOS_QUE_SE_ACTIVAN));
      for (const p of data ?? []) if (p.tipo !== "combo" && activarAlRecibir(String(p.clase))) aActivar.push({ id: String(p.id), codigo: String(p.codigo ?? ""), nombre: String(p.nombre ?? ""), clase: String(p.clase) });
    }
    if (!aActivar.length) return vacio;

    const { data: compras } = await supabase.from("wms_compras").select("id, codigo").in("id", [...new Set(aActivar.map((p) => candidatos.get(p.id)!))]);
    const codigoDe = new Map((compras ?? []).map((c) => [String(c.id), String(c.codigo ?? "")]));

    const activados: ProductoActivado[] = [];
    const auditoria: EntradaAuditoria[] = [];
    let filtro = false;
    for (const p of aActivar) {
      // Solo si sigue en el estado que se leyó: otra persona pudo cambiarlo mientras tanto.
      const { data: cambiado, error: eUp } = await supabase.from("skus_maestros").update({ clase: "fisico" }).eq("id", p.id).eq("clase", p.clase).select("id");
      if (eUp || !cambiado?.length) continue;
      activados.push(p);
      const compra = codigoDe.get(candidatos.get(p.id)!);
      auditoria.push({
        accion: "cambiar_clase_producto",
        entidad: "skus_maestros",
        entidadId: p.id,
        antes: { Estado: ESTADOS_QUE_SE_ACTIVAN[p.clase] },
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
