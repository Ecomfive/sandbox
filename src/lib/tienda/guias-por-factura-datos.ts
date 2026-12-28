import type { SupabaseClient } from "@supabase/supabase-js";
import { tiendasDeTodosLosPaises } from "./procesar-siscore";
import { claveDeNumero, numerosDeFactura, unirGuiaPorFactura, type GuiaParaUnir, type OrdenCandidata } from "./guias-por-factura";
import { mismaTiendaUnidad } from "./ordenes-finanzas";

// Une las guías de Servientrega que quedaron sueltas con los pedidos que nombra su factura (28 dic 2026, pedido de Jhokser: «si traen número de pedido, se unen solas»). Las reglas están en
// `guias-por-factura.ts`; aquí se leen las guías sueltas y los pedidos candidatos (de todas las tiendas del país: Kenku y ClickSi comparten la cuenta de Servientrega de Oferfy) y se escribe.

/** Hasta cuántos días atrás se miran las guías sueltas (por su fecha de emisión). */
const DIAS = 150;

export interface ResultadoUnirGuias {
  revisadas: number;
  unidas: number;
  deOtraTienda: number;
  conVarios: number;
  /** Falta la migración 1248: las guías con dos pedidos se unen solo al primero. */
  sinColumna: boolean;
}

const A_LA_VEZ = 8;
const AUTOR = "Sistema (guía de SISCORE)";

/** Lo que dice la guía de un pedido de otra tienda en su lugar de «Guía sin cargar» (no sale ahí: queda resuelta). */
export const MOTIVO_OTRA_TIENDA = "La guía salió por la cuenta de SISCORE de otra tienda: no se carga sola en Shopify ni se le escribe al cliente desde aquí.";

export async function unirGuiasPorFactura(supabase: SupabaseClient, opciones: { limite?: number } = {}): Promise<ResultadoUnirGuias> {
  const salida: ResultadoUnirGuias = { revisadas: 0, unidas: 0, deOtraTienda: 0, conVarios: 0, sinColumna: false };
  const desde = new Date(Date.now() - DIAS * 86_400_000).toISOString().slice(0, 10);
  const { data: sueltas, error } = await supabase
    .from("tienda_guias")
    .select("guia, tienda_id, numero_pedido, fecha_emision, recaudo")
    .is("orden_id", null)
    .not("numero_pedido", "is", null)
    .gte("fecha_emision", desde)
    .order("fecha_emision", { ascending: false })
    .limit(opciones.limite ?? 600);
  if (error || !sueltas?.length) return salida;
  const guias = (sueltas as { guia: string; tienda_id: string | null; numero_pedido: string | null; fecha_emision: string | null; recaudo: number | string | null }[])
    .map((g): GuiaParaUnir => ({ guia: String(g.guia), tienda_id: g.tienda_id, numero_pedido: g.numero_pedido, fecha_emision: g.fecha_emision, recaudo: g.recaudo === null ? null : Number(g.recaudo) }))
    .filter((g) => numerosDeFactura(g.numero_pedido).length > 0);
  salida.revisadas = guias.length;
  if (!guias.length) return salida;

  // Las tiendas y sus unidades de Finanzas (por país: un número igual en otro país no cuenta).
  const tiendas = await tiendasDeTodosLosPaises(supabase, null);
  const { data: unidadesDb, error: eUnidades } = await supabase.from("fin_unidades").select("id, nombre, pais").eq("clase", "tienda").eq("activo", true);
  if (eUnidades || !unidadesDb?.length) return salida;
  const unidadesDeTienda = new Map<string, Set<string>>();
  const unidadesPorPais = new Map<string, string[]>();
  for (const t of tiendas) {
    for (const u of unidadesDb) {
      if (String(u.pais) !== t.codigoPais || !mismaTiendaUnidad(t.tienda.nombre, String(u.nombre))) continue;
      (unidadesDeTienda.get(t.tienda.id) ?? unidadesDeTienda.set(t.tienda.id, new Set()).get(t.tienda.id)!).add(String(u.id));
    }
  }
  for (const u of unidadesDb) (unidadesPorPais.get(String(u.pais)) ?? unidadesPorPais.set(String(u.pais), []).get(String(u.pais))!).push(String(u.id));
  const paisDeTienda = new Map(tiendas.map((t) => [t.tienda.id, t.codigoPais]));

  // Los pedidos candidatos: por país de la guía, con los números que nombran sus facturas.
  const candidatasPorPais = new Map<string, Map<string, OrdenCandidata[]>>();
  const numerosPorPais = new Map<string, Set<string>>();
  for (const g of guias) {
    const pais = g.tienda_id ? paisDeTienda.get(g.tienda_id) : undefined;
    if (!pais) continue;
    const set = numerosPorPais.get(pais) ?? numerosPorPais.set(pais, new Set()).get(pais)!;
    for (const n of numerosDeFactura(g.numero_pedido)) set.add(n);
  }
  for (const [pais, numeros] of numerosPorPais) {
    const unidades = unidadesPorPais.get(pais) ?? [];
    const lista = [...numeros].flatMap((n) => [n, `#${n}`]);
    const mapa = new Map<string, OrdenCandidata[]>();
    for (let i = 0; i < lista.length; i += 150) {
      const { data } = await supabase.from("ven_ordenes").select("id, numero, unidad_id, fecha, total").in("unidad_id", unidades).in("numero", lista.slice(i, i + 150));
      for (const o of data ?? []) {
        const clave = claveDeNumero(String(o.numero));
        const c: OrdenCandidata = { id: String(o.id), numero: String(o.numero), unidad_id: String(o.unidad_id), fecha: (o.fecha as string | null) ?? null, total: o.total === null || o.total === undefined ? null : Number(o.total) };
        const previas = mapa.get(clave) ?? [];
        if (!previas.some((p) => p.id === c.id)) mapa.set(clave, [...previas, c]);
      }
    }
    candidatasPorPais.set(pais, mapa);
  }

  const uniones = guias
    .map((g) => {
      const pais = g.tienda_id ? paisDeTienda.get(g.tienda_id) : undefined;
      const candidatas = pais ? candidatasPorPais.get(pais) : undefined;
      return candidatas ? unirGuiaPorFactura(g, candidatas, (id) => unidadesDeTienda.get(id) ?? new Set<string>()) : null;
    })
    .filter((u): u is NonNullable<typeof u> => u !== null);

  let conColumna = true;
  const escribir = async (u: (typeof uniones)[number]) => {
    // La guía sigue en la tienda de la cuenta de SISCORE donde salió (así su lectura la sigue actualizando). Si su pedido es de otra tienda, «resuelta» la deja fuera de las cargas a Shopify y de los
    // WhatsApp al cliente de esta tienda: ninguna debe escribirle al pedido ni al cliente de otra.
    const base = { orden_id: u.orden_id, ...(u.deOtraTienda ? { shopify_estado: "resuelta", shopify_motivo: MOTIVO_OTRA_TIENDA, shopify_en: new Date().toISOString() } : {}) };
    let r = await supabase.from("tienda_guias").update(conColumna && u.otras_ordenes.length ? { ...base, otras_ordenes: u.otras_ordenes } : base).eq("guia", u.guia).is("orden_id", null);
    if (r.error && /otras_ordenes|schema cache/i.test(r.error.message) && u.otras_ordenes.length) {
      conColumna = false;
      salida.sinColumna = true;
      r = await supabase.from("tienda_guias").update(base).eq("guia", u.guia).is("orden_id", null);
    }
    if (r.error) return;
    // Una guía de otra tienda o con varios pedidos deja una nota en cada pedido: la lectura de SISCORE sale del navegador de quien la subió, así que esta unión queda a la vista.
    if (u.deOtraTienda || u.otras_ordenes.length) {
      const texto = u.deOtraTienda
        ? `Guía ${u.guia} de Servientrega unida por la factura: salió por la cuenta de SISCORE de otra tienda.`
        : `Guía ${u.guia} de Servientrega unida por la factura: la factura trae ${1 + u.otras_ordenes.length} pedidos.`;
      await supabase.from("ven_orden_notas").insert([u.orden_id, ...u.otras_ordenes].map((orden_id) => ({ orden_id, texto, autor: AUTOR })));
    }
    salida.unidas++;
    if (u.deOtraTienda) salida.deOtraTienda++;
    if (u.otras_ordenes.length) salida.conVarios++;
  };
  for (let i = 0; i < uniones.length; i += A_LA_VEZ) await Promise.all(uniones.slice(i, i + A_LA_VEZ).map(escribir));
  return salida;
}
