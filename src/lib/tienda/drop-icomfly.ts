// Costa Rica (16 dic 2026): el despacho es Drop y su estado llega a iComfly (la guía, la transportadora, «Enviado», «Entregado»…). Aquí se lee eso para dos cosas: (1) pasar a «entregado»
// en el sistema lo que iComfly da por entregado (Shopify no lo marca solo: lo hace la coordinadora a mano) y (2) la Logística de Costa Rica (en Drop, sin entregar). Solo lectura de iComfly;
// el sistema solo cambia su propio estado. Lo puro (leer un pedido, decir en qué está la guía) tiene prueba.

import type { SupabaseClient } from "@supabase/supabase-js";
import { cargarTiendasCuantoHay } from "@/lib/cuanto-hay/datos";
import { PAIS_DE_DROP } from "@/lib/plataformas";
import { FASES_ABIERTAS, ESTADO_DE_FASE } from "@/lib/ventas/ciclo";
import { mesCerrado } from "@/lib/ventas/operacion";
import { herramientaIcomfly } from "./icomfly";

type Obj = Record<string, unknown>;
const esObjeto = (v: unknown): v is Obj => !!v && typeof v === "object" && !Array.isArray(v);
const texto = (v: unknown): string | null => (typeof v === "string" && v.trim() ? v.trim() : typeof v === "number" ? String(v) : null);

/** Un pedido como lo da iComfly (lo que se usa de él). */
export interface PedidoIcomfly {
  /** El número del pedido en Shopify («NV1979»), en mayúsculas y sin «#» (el `shopify_display_number` de iComfly; si no lo trae, el de iComfly). */
  numero: string;
  /** Todos los números con que se puede encontrar este pedido (el de Shopify y el propio de iComfly, normalizados). */
  numeros: string[];
  /** El estado del pedido en iComfly («Enviado», «Entregado», «Confirmada»…). */
  estado: string | null;
  /** El estado de la guía («GUIA_GENERADA», «EN_TRANSITO»…). */
  guiaEstado: string | null;
  guia: string | null;
  transportadora: string | null;
}

/** Lee un pedido de una lista de iComfly; null si no trae número. Tolera los nombres de campo que ha usado el conector. */
export function pedidoDeIcomfly(p: unknown): PedidoIcomfly | null {
  if (!esObjeto(p)) return null;
  // iComfly trae dos números: `order_number` (el suyo) y `shopify_display_number` (el de Shopify, el que usa el sistema). 16 dic 2026: leer solo el primero dejaba a todos «sin guía».
  const normalizar = (t: string | null) => (t ? t.replace(/^#+/, "").trim().toUpperCase() : null);
  const candidatos = [texto(p.shopify_display_number), texto(p.order_number), texto(p.numero), texto(p.number)].map(normalizar).filter((n): n is string => !!n && /^[A-Z0-9#-]{1,30}$/.test(n));
  if (!candidatos.length) return null;
  return {
    numero: candidatos[0],
    numeros: [...new Set(candidatos)],
    estado: texto(p.status) ?? texto(p.estado),
    guiaEstado: texto(p.tracking_status) ?? texto(p.estado_guia),
    guia: texto(p.tracking_number) ?? texto(p.guia) ?? texto(p.numero_guia),
    transportadora: texto(p.carrier_name) ?? texto(p.transportadora) ?? texto(p.carrier),
  };
}

export type ClaveSituacion = "entregado" | "devolucion" | "novedad" | "reparto" | "transito" | "guia" | "sin_guia" | "sin_datos";

export interface SituacionDrop {
  clave: ClaveSituacion;
  texto: string;
  /** Pide que alguien lo mire (novedad, devolución). */
  atencion: boolean;
  /** Para ordenar: lo que pide atención primero. */
  orden: number;
}

const SIN_TILDES = (t: string) => t.normalize("NFD").replace(/[\u0300-\u036f]/g, "");
const bonito = (t: string) => {
  const s = t.replace(/[_-]+/g, " ").trim().toLowerCase();
  return s ? s[0].toUpperCase() + s.slice(1) : "—";
};

/** En qué está la entrega según iComfly (estado del pedido y de la guía). Sin guía ni estado de guía, «Todavía sin guía de Drop». */
export function situacionDeDrop(p: Pick<PedidoIcomfly, "estado" | "guiaEstado" | "guia"> | null | undefined): SituacionDrop {
  const guiaEstado = SIN_TILDES(p?.guiaEstado ?? "").toUpperCase();
  const estado = SIN_TILDES(p?.estado ?? "").toUpperCase();
  const g = guiaEstado || (p?.guia ? "GUIA" : "");
  if (/DEVOL|RETORN|RECHAZ/.test(g) || /DEVOL/.test(estado)) return { clave: "devolucion", texto: "En devolución o rechazado", atencion: true, orden: 0 };
  // «Modificar Dirección» es un estado del pedido (la dirección tiene que corregirse antes de entregar): se dice así aunque la guía ya esté generada.
  if (/MODIFICAR/.test(estado)) return { clave: "novedad", texto: bonito(p?.estado ?? "Modificar dirección"), atencion: true, orden: 1 };
  if (/NOVEDAD|INCIDEN|FALLID|NO ENTREG|NO_ENTREG|PROBLEMA|REPROGRAM|AUSENTE/.test(g) || /NOVEDAD/.test(estado)) return { clave: "novedad", texto: guiaEstado ? bonito(guiaEstado) : "Con novedad", atencion: true, orden: 1 };
  if (/^ENTREG|ENTREGADO|DELIVERED/.test(g) || /^ENTREGADO|COMPLETADO/.test(estado)) return { clave: "entregado", texto: "Entregado", atencion: false, orden: 5 };
  if (/REPARTO|DISTRIBU|OUT_FOR|OUT FOR/.test(g)) return { clave: "reparto", texto: "En reparto", atencion: false, orden: 2 };
  if (/TRANSIT|RUTA|RECOLECT|ADMITID|CENTRO|BODEGA|ENVIADO/.test(g) || (!g && /ENVIADO/.test(estado))) return { clave: "transito", texto: guiaEstado && !/TRANSIT/.test(guiaEstado) ? bonito(guiaEstado) : "En tránsito", atencion: false, orden: 3 };
  if (g) return { clave: "guia", texto: /GUIA|GENERAD/.test(g) ? "Guía generada" : bonito(guiaEstado), atencion: false, orden: 4 };
  return { clave: "sin_guia", texto: "Todavía sin guía de Drop", atencion: false, orden: 6 };
}

/** Los números de pedido y si hay otra página de una respuesta de `listar_pedidos_recientes`. */
export function paginaDeIcomfly(datos: unknown): { pedidos: PedidoIcomfly[]; hayMas: boolean } {
  const r = esObjeto(datos) ? datos : {};
  const lista = Array.isArray(r.pedidos) ? r.pedidos : [];
  const pag = esObjeto(r.paginacion) ? r.paginacion : {};
  return { pedidos: lista.map(pedidoDeIcomfly).filter((x): x is PedidoIcomfly => !!x), hayMas: pag.hay_mas === true };
}

/** Hasta cuántas páginas de 100 se leen de un estado (lo más viejo ya no importa). */
const MAX_PAGINAS = 6;

/** Lee las páginas de una lista de pedidos de iComfly (`listar_pedidos_recientes`, `pedidos_en_logistica`…). Devuelve el error en palabras si la primera página no responde. */
export async function leerListaIcomfly(supabase: SupabaseClient, tiendaId: string, herramienta: string, args: Obj, maxPaginas = MAX_PAGINAS): Promise<{ pedidos: PedidoIcomfly[] } | { error: string }> {
  const todos: PedidoIcomfly[] = [];
  for (let pagina = 1; pagina <= maxPaginas; pagina++) {
    const r = await herramientaIcomfly(supabase, tiendaId, herramienta, { ...args, pagina });
    if ("error" in r) return pagina === 1 ? { error: `iComfly no respondió: ${r.error.slice(0, 120)}` } : { pedidos: todos };
    const p = paginaDeIcomfly(r.datos);
    todos.push(...p.pedidos);
    if (!p.hayMas || !p.pedidos.length) break;
  }
  return { pedidos: todos };
}

/** Los pedidos de iComfly con ese estado («Enviado», «Entregado», «Confirmada»). */
export function leerPedidosIcomfly(supabase: SupabaseClient, tiendaId: string, estado: string, maxPaginas = MAX_PAGINAS) {
  return leerListaIcomfly(supabase, tiendaId, "listar_pedidos_recientes", { limite: 100, estado }, maxPaginas);
}

/** Los pedidos que van en camino con guía y sin entregar (`pedidos_en_logistica`: hasta 200 por página), con su transportadora y el estado de la guía. */
export function leerEnLogisticaIcomfly(supabase: SupabaseClient, tiendaId: string, maxPaginas = MAX_PAGINAS) {
  return leerListaIcomfly(supabase, tiendaId, "pedidos_en_logistica", { limite: 200 }, maxPaginas);
}

/**
 * Pasa a «entregado» en el sistema los pedidos que iComfly (Drop) da por entregados (16 dic 2026, pedido de Jhokser: en Costa Rica no había ninguno entregado porque Shopify lo marca la
 * coordinadora a mano). Solo cambia el sistema, nunca Shopify; no toca pedidos congelados, de un mes cerrado ni los ya cerrados. `unidadId` es la tienda de Finanzas de los pedidos.
 */
export async function sincronizarEntregadosDeIcomfly(supabase: SupabaseClient, tiendaId: string, unidadId: string): Promise<{ marcados: number; revisados: number } | { error: string }> {
  // «Completado» también es un pedido que ya llegó (entregado y cerrado en iComfly).
  const [entregados, completados] = await Promise.all([leerPedidosIcomfly(supabase, tiendaId, "Entregado"), leerPedidosIcomfly(supabase, tiendaId, "Completado", 3)]);
  if ("error" in entregados) return entregados;
  const todos = [...entregados.pedidos, ...("error" in completados ? [] : completados.pedidos)];
  const numeros = [...new Set(todos.flatMap((p) => p.numeros))];
  if (!numeros.length) return { marcados: 0, revisados: 0 };
  const { data: cierres } = await supabase.from("ven_cierres").select("periodo");
  const periodos = ((cierres ?? []) as { periodo: string }[]).map((c) => c.periodo);
  let marcados = 0;
  for (let i = 0; i < numeros.length; i += 100) {
    const { data } = await supabase.from("ven_ordenes").select("id, numero, fase, fecha, congelada").eq("unidad_id", unidadId).in("numero", numeros.slice(i, i + 100)).in("fase", FASES_ABIERTAS).limit(200);
    for (const o of (data ?? []) as { id: string; numero: string; fase: string; fecha: string; congelada: boolean | null }[]) {
      if (o.congelada || mesCerrado(String(o.fecha), periodos)) continue;
      const ahora = new Date().toISOString();
      const { data: h, error } = await supabase.from("ven_ordenes").update({ fase: "entregada", estado_entrega: ESTADO_DE_FASE.entregada, entregada_en: ahora, actualizado_en: ahora }).eq("id", o.id).eq("fase", o.fase).select("id");
      if (error || !h?.length) continue;
      marcados++;
      await supabase.from("ven_orden_eventos").insert({ orden_id: o.id, tipo: "fase", fase_antes: o.fase, fase_despues: "entregada", detalle: "Entregada: iComfly (Drop) la da por entregada", usuario: "iComfly" });
    }
  }
  return { marcados, revisados: numeros.length };
}

/** Hace lo anterior para las tiendas conectadas del país de Drop (la usa la carga programada). Una tienda sin iComfly o que falla no frena a las demás. */
export async function sincronizarEntregadosDeLasTiendas(supabase: SupabaseClient): Promise<Record<string, { marcados: number; revisados: number } | { error: string }>> {
  const salida: Record<string, { marcados: number; revisados: number } | { error: string }> = {};
  const { data: pais } = await supabase.from("paises").select("id").eq("codigo", PAIS_DE_DROP).maybeSingle();
  if (!pais) return salida;
  const [{ data: tiendas }, conUnidad] = await Promise.all([supabase.from("tiendas").select("id, nombre").eq("pais_id", pais.id as string).eq("estado", "conectada"), cargarTiendasCuantoHay(supabase)]);
  for (const t of (tiendas ?? []) as { id: string; nombre: string }[]) {
    const unidadId = conUnidad.find((x) => x.id === t.id)?.unidadId;
    if (!unidadId) continue;
    salida[t.nombre] = await sincronizarEntregadosDeIcomfly(supabase, t.id, unidadId).catch((e: unknown) => ({ error: e instanceof Error ? e.message : "falló" }));
  }
  return salida;
}
