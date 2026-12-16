// Costa Rica (16 dic 2026): Drop marca «Entregado» en iComfly solo, y la coordinadora logística lo pasa a mano a Shopify. Esta lista junta lo que iComfly ya da por entregado y el sistema
// todavía no tiene entregado (porque en Shopify nadie lo marcó), para que la coordinadora los vea todos juntos. Solo lectura. Lo puro (sacar los números de la respuesta de iComfly)
// está aquí con prueba; la lectura vive en `entregadosEnIcomflySinMarcar`.

import type { SupabaseClient } from "@supabase/supabase-js";
import { herramientaIcomfly } from "./icomfly";

type Obj = Record<string, unknown>;
const esObjeto = (v: unknown): v is Obj => !!v && typeof v === "object" && !Array.isArray(v);

/** Los números de pedido de una página de `listar_pedidos_recientes` y si hay otra página. */
export function numerosDePagina(datos: unknown): { numeros: string[]; hayMas: boolean } {
  const r = esObjeto(datos) ? datos : {};
  const lista = Array.isArray(r.pedidos) ? r.pedidos : [];
  const numeros = lista
    .filter(esObjeto)
    .map((p) => String(p.order_number ?? p.shopify_display_number ?? "").trim())
    .filter((n) => /^[A-Za-z0-9#-]{1,30}$/.test(n))
    .map((n) => n.replace(/^#/, "").toUpperCase());
  const pag = esObjeto(r.paginacion) ? r.paginacion : {};
  return { numeros, hayMas: pag.hay_mas === true };
}

/** Hasta cuántas páginas de 100 se leen (los entregados de los últimos días; lo más viejo ya no es de la coordinadora). */
const MAX_PAGINAS = 6;

export interface PedidoSinMarcar {
  id: string;
  numero: string;
  fecha: string | null;
  /** En qué fase lo tiene el sistema («despachada», «confirmada»…). */
  fase: string | null;
}

/**
 * Los pedidos que iComfly da por entregados y el sistema no. `unidadId` es la unidad de Finanzas de la tienda (los pedidos del sistema). Devuelve el error en palabras si iComfly no responde.
 */
export async function entregadosEnIcomflySinMarcar(supabase: SupabaseClient, tiendaId: string, unidadId: string): Promise<{ pedidos: PedidoSinMarcar[]; revisados: number } | { error: string }> {
  const numeros: string[] = [];
  for (let pagina = 1; pagina <= MAX_PAGINAS; pagina++) {
    const r = await herramientaIcomfly(supabase, tiendaId, "listar_pedidos_recientes", { limite: 100, pagina, estado: "Entregado" });
    if ("error" in r) return pagina === 1 ? { error: "iComfly no respondió: " + r.error.slice(0, 120) } : { pedidos: await sinMarcar(supabase, unidadId, numeros), revisados: numeros.length };
    const p = numerosDePagina(r.datos);
    numeros.push(...p.numeros);
    if (!p.hayMas || !p.numeros.length) break;
  }
  return { pedidos: await sinMarcar(supabase, unidadId, numeros), revisados: numeros.length };
}

/** De esos números, los que el sistema no tiene entregados ni anulados (si Shopify o el sistema ya lo cerraron, no hay nada que marcar). */
async function sinMarcar(supabase: SupabaseClient, unidadId: string, numeros: string[]): Promise<PedidoSinMarcar[]> {
  const unicos = [...new Set(numeros)];
  const salida: PedidoSinMarcar[] = [];
  for (let i = 0; i < unicos.length; i += 100) {
    const { data } = await supabase.from("ven_ordenes").select("id, numero, fecha, fase, estado_entrega").eq("unidad_id", unidadId).in("numero", unicos.slice(i, i + 100)).limit(200);
    for (const o of data ?? []) {
      const cerrada = o.fase === "entregada" || o.estado_entrega === "entregada" || o.fase === "cancelada";
      if (!cerrada) salida.push({ id: o.id as string, numero: String(o.numero), fecha: (o.fecha as string | null) ?? null, fase: (o.fase as string | null) ?? null });
    }
  }
  return salida.sort((a, b) => String(a.fecha ?? "").localeCompare(String(b.fecha ?? "")));
}
