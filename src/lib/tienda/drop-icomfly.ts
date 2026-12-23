// Costa Rica (16 dic 2026): el despacho es Drop y su estado llega a iComfly (la guía, la transportadora, «Enviado», «Entregado»…). Aquí se lee eso para dos cosas: (1) pasar a «entregado»
// en el sistema lo que iComfly da por entregado (Shopify no lo marca solo: lo hace la coordinadora a mano) y (2) la Logística de Costa Rica (en Drop, sin entregar). Solo lectura de iComfly;
// el sistema solo cambia su propio estado. Lo puro (leer un pedido, decir en qué está la guía) tiene prueba.

import type { SupabaseClient } from "@supabase/supabase-js";
import { prefijoDelEspacio } from "@/lib/espacios/registro";
import { cargarTiendasCuantoHay } from "@/lib/cuanto-hay/datos";
import { PAIS_DE_DROP } from "@/lib/plataformas";
import { FASES_ABIERTAS, ESTADO_DE_FASE } from "@/lib/ventas/ciclo";
import { mesCerrado } from "@/lib/ventas/operacion";
import { traerTodasLasFilas } from "@/lib/supabase/paginar";
import { estadoDeIcomfly, type EstadoIcomfly } from "./estado-icomfly";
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

export type ClaveSituacion = "entregado" | "devolucion" | "novedad" | "reparto" | "transito" | "guia" | "sin_guia" | "sin_datos" | "estancado";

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
  return { clave: "sin_guia", texto: p?.estado ? `Sin guía · iComfly: ${p.estado}` : "Todavía sin guía de Drop", atencion: false, orden: 6 };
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

const SOLO_DIGITOS = (n: string) => (/^[A-Z]{0,4}\d{3,}$/.test(n) ? n.replace(/\D/g, "") : null);

/**
 * Un mapa para buscar un pedido de iComfly por cualquiera de sus números. Primero el número de Shopify tal cual, luego el propio de iComfly y, al final, solo por los dígitos (16 dic 2026: iComfly puede
 * dar «1985» donde el sistema dice «NV1985»); un número exacto siempre gana a uno por dígitos. Es para **mostrar**: para cambiar el estado de un pedido se usa `indexarEstricto`.
 */
export function indexarPorNumero(pedidos: readonly PedidoIcomfly[]): Map<string, PedidoIcomfly> {
  const m = new Map<string, PedidoIcomfly>();
  const poner = (k: string, p: PedidoIcomfly) => {
    if (!m.has(k)) m.set(k, p);
  };
  for (const p of pedidos) poner(p.numero, p);
  for (const p of pedidos) for (const n of p.numeros) poner(n, p);
  for (const p of pedidos) for (const n of p.numeros) {
    const d = SOLO_DIGITOS(n);
    if (d) poner(`d:${d}`, p);
  }
  return m;
}

/** Como `indexarPorNumero`, pero solo con el número de Shopify de cada pedido (y sus dígitos), nunca el propio de iComfly: un número interno de iComfly no debe cambiar el estado de otro pedido. */
export function indexarEstricto(pedidos: readonly PedidoIcomfly[]): Map<string, PedidoIcomfly> {
  const m = new Map<string, PedidoIcomfly>();
  for (const p of pedidos) {
    if (!m.has(p.numero)) m.set(p.numero, p);
    const d = SOLO_DIGITOS(p.numero);
    if (d && !m.has(`d:${d}`)) m.set(`d:${d}`, p);
  }
  return m;
}

/** El pedido de iComfly de un número del sistema («NV1985»): exacto y, si no, por los dígitos. */
export function buscarEnIcomfly<T>(indice: ReadonlyMap<string, T>, numero: string): T | null {
  const n = numero.replace(/^#+/, "").trim().toUpperCase();
  const d = SOLO_DIGITOS(n);
  return indice.get(n) ?? (d ? indice.get(`d:${d}`) : null) ?? null;
}

export interface CerradosIcomfly {
  entregados: PedidoIcomfly[];
  cancelados: PedidoIcomfly[];
  /** Si alguna lista no se pudo leer entera (no se cambia nada con una lectura incompleta de entregados o cancelados). */
  error: string | null;
}

const CACHE_CERRADOS = new Map<string, { en: number; datos: CerradosIcomfly }>();
const VIGENCIA_CERRADOS_MS = 5 * 60_000;
/** Páginas de 100 de cada estado cerrado: lo más reciente (unos 1.000 pedidos por estado, más de 60 días de una tienda de este tamaño). */
const PAGINAS_CERRADOS = 10;

/** Los pedidos que iComfly da por entregados («Entregado», «Completado») o cancelados. Se guarda 5 minutos por tienda (la pantalla y la carga programada lo piden seguido). */
export async function leerCerradosIcomfly(supabase: SupabaseClient, tiendaId: string): Promise<CerradosIcomfly> {
  const clave = `${await prefijoDelEspacio()}${tiendaId}`;
  const hit = CACHE_CERRADOS.get(clave);
  if (hit && Date.now() - hit.en < VIGENCIA_CERRADOS_MS) return hit.datos;
  const [e, c, x] = await Promise.all([leerPedidosIcomfly(supabase, tiendaId, "Entregado", PAGINAS_CERRADOS), leerPedidosIcomfly(supabase, tiendaId, "Completado", PAGINAS_CERRADOS), leerPedidosIcomfly(supabase, tiendaId, "Cancelado", PAGINAS_CERRADOS)]);
  // «Completado» puede no existir en una tienda: su error no frena nada (con «Entregado» y «Cancelado» alcanza).
  const falla = [e, x].find((r) => "error" in r);
  const datos: CerradosIcomfly = {
    entregados: [...("pedidos" in e ? e.pedidos : []), ...("pedidos" in c ? c.pedidos : [])],
    cancelados: "pedidos" in x ? x.pedidos : [],
    error: falla && "error" in falla ? falla.error : null,
  };
  if (!datos.error) CACHE_CERRADOS.set(clave, { en: Date.now(), datos });
  return datos;
}

export interface ResultadoSincronizacion {
  entregados: number;
  cancelados: number;
  revisados: number;
  /** Pedidos a los que se les guardó la guía o la transportadora que trae iComfly. */
  guias?: number;
  /** Pedidos sin guía cuyo detalle se consultó a iComfly en esta pasada. */
  consultados?: number;
}

/**
 * Guarda en el pedido del sistema la guía y la transportadora que iComfly (Drop) trae (16 dic 2026, Jhokser: «que todas las partes de gestión tengan la misma información»). Pedidos,
 * Confirmación, Logística y la ficha leen `ven_ordenes.guia` y `ven_ordenes.transportista`, así que basta guardarlas ahí. Solo pedidos abiertos y no congelados, cruce estricto por el número de
 * Shopify, y solo se escribe lo que cambia. Solo cambia el sistema.
 */
export async function guardarGuiasDeIcomfly(supabase: SupabaseClient, unidadId: string, pedidos: readonly PedidoIcomfly[]): Promise<number> {
  const conGuia = pedidos.filter((p) => p.guia || p.transportadora);
  if (!conGuia.length) return 0;
  const indice = indexarEstricto(conGuia);
  const abiertas = await traerTodasLasFilas<{ id: string; numero: string; congelada: boolean | null; guia: string | null; transportista: string | null }>((d, h) =>
    supabase.from("ven_ordenes").select("id, numero, congelada, guia, transportista").eq("unidad_id", unidadId).in("fase", FASES_ABIERTAS).order("id").range(d, h),
  );
  let guardadas = 0;
  for (const o of abiertas) {
    if (o.congelada) continue;
    const p = buscarEnIcomfly(indice, o.numero);
    if (!p) continue;
    const cambio: Record<string, string> = {};
    if (p.guia && p.guia !== o.guia) cambio.guia = p.guia;
    if (p.transportadora && p.transportadora !== o.transportista) cambio.transportista = p.transportadora;
    if (!Object.keys(cambio).length) continue;
    const { error } = await supabase.from("ven_ordenes").update(cambio).eq("id", o.id);
    if (!error) guardadas++;
  }
  return guardadas;
}

/**
 * Pone el sistema al día con lo que iComfly (Drop) ya cerró (16 dic 2026, pedido de Jhokser: Logística de Costa Rica tenía pedidos «en camino» de 45 días que en realidad ya estaban entregados o
 * cancelados): los pedidos abiertos que iComfly da por entregados pasan a «entregada» y los que da por cancelados, a «cancelada». Solo cambia el sistema, nunca Shopify ni iComfly; no toca pedidos
 * congelados ni de un mes cerrado, y solo cruza por el número de Shopify (`indexarEstricto`). Una lectura incompleta de iComfly no cambia nada. `unidadId` es la tienda de Finanzas de los pedidos.
 */
export async function sincronizarConIcomfly(supabase: SupabaseClient, tiendaId: string, unidadId: string, opciones: { hasta?: number } = {}): Promise<ResultadoSincronizacion | { error: string }> {
  const cerrados = await leerCerradosIcomfly(supabase, tiendaId);
  if (cerrados.error) return { error: cerrados.error };
  const resultado = await aplicarCierres(supabase, unidadId, cerrados.entregados, cerrados.cancelados);
  // Lo que va en camino trae su guía y su transportadora: se guardan en el pedido para que todas las pantallas lo muestren igual.
  const enCamino = await leerEnLogisticaIcomfly(supabase, tiendaId, 6);
  if ("pedidos" in enCamino) resultado.guias = await guardarGuiasDeIcomfly(supabase, unidadId, enCamino.pedidos);
  // iComfly identifica sus pedidos con códigos propios («SHOP-…»), así que las listas no alcanzan a todos: los que siguen abiertos y sin guía se consultan uno por uno.
  const detalle = await completarDesdeDetalles(supabase, tiendaId, unidadId, opciones.hasta ?? Date.now() + 45_000);
  resultado.entregados += detalle.entregados;
  resultado.cancelados += detalle.cancelados;
  resultado.guias = (resultado.guias ?? 0) + detalle.guias;
  resultado.consultados = detalle.consultados;
  return resultado;
}

/** Lo último que se supo de un pedido en iComfly, guardado para que Logística no tenga que preguntarlo cada vez. */
export interface EstadoGuardado {
  /** El estado del pedido en iComfly («Enviado»…). */
  e: string | null;
  /** El estado de la guía en palabras («En tránsito»). */
  g: string | null;
  /** Lo último que le pasó, ya en texto («Enviado · 2026-12-01»). */
  u: string | null;
  /** Cuándo se consultó (ms). */
  a: number;
}

const CLAVE_ESTADOS = (tiendaId: string) => `icomfly_estados:${tiendaId}`;
/** Un estado guardado se vuelve a consultar pasado este tiempo (salvo los pedidos sin guía, que se consultan siempre). */
const REFRESCO_ESTADOS_MS = 3 * 60 * 60_000;

/** Los estados que la carga programada dejó guardados para esa tienda (`ven_config`); vacío si no hay o no se pudo leer. */
export async function leerEstadosGuardados(supabase: SupabaseClient, tiendaId: string): Promise<Map<string, EstadoGuardado>> {
  try {
    const { data } = await supabase.from("ven_config").select("valor").eq("clave", CLAVE_ESTADOS(tiendaId)).maybeSingle();
    const valor = data?.valor;
    if (!esObjeto(valor)) return new Map();
    const m = new Map<string, EstadoGuardado>();
    for (const [n, v] of Object.entries(valor)) {
      if (!esObjeto(v)) continue;
      m.set(n, { e: texto(v.e), g: texto(v.g), u: texto(v.u), a: Number(v.a) || 0 });
    }
    return m;
  } catch {
    return new Map();
  }
}

async function guardarEstados(supabase: SupabaseClient, tiendaId: string, estados: ReadonlyMap<string, EstadoGuardado>): Promise<void> {
  try {
    await supabase.from("ven_config").upsert({ clave: CLAVE_ESTADOS(tiendaId), valor: Object.fromEntries(estados), actualizado_en: new Date().toISOString() }, { onConflict: "clave" });
  } catch {
    // Sin la tabla o sin poder escribir, Logística consulta en vivo como antes.
  }
}

/** Un estado guardado, en la forma de `detalle_pedido` que usa `enriquecerConDetalle` (no entregado ni cancelado: esos se cierran y no se guardan). */
export function estadoDesdeGuardado(g: EstadoGuardado): EstadoIcomfly {
  return { estado: g.e, guiaEstado: g.g, transportadora: null, guia: null, recaudo: null, valorARecaudar: null, departamento: null, ciudad: null, distrito: null, motivoCancelacion: null, linea: g.u ? [{ evento: g.u, fecha: null }] : [], entregado: false, cancelado: false };
}

/** Los pedidos confirmados o despachados de la tienda (los que ya deberían tener guía) a consultar: primero los que no tienen guía o transportadora, luego los demás cuyo estado nunca se guardó o ya es viejo. Más viejos primero. */
async function pedidosPorConsultar(supabase: SupabaseClient, unidadId: string, guardados: ReadonlyMap<string, EstadoGuardado>): Promise<{ numeros: string[]; abiertos: Set<string> }> {
  const filas = await traerTodasLasFilas<{ numero: string; fecha: string; guia: string | null; transportista: string | null; congelada: boolean | null }>((d, h) =>
    supabase.from("ven_ordenes").select("numero, fecha, guia, transportista, congelada").eq("unidad_id", unidadId).in("fase", ["confirmada", "despachada", "fallida"]).order("id").range(d, h),
  );
  const abiertos = new Set(filas.map((o) => o.numero));
  const ahora = Date.now();
  const orden = (a: { fecha: string }, b: { fecha: string }) => String(a.fecha).localeCompare(String(b.fecha));
  const sinGuia = filas.filter((o) => !o.congelada && (!o.guia || !o.transportista)).sort(orden);
  const viejos = filas
    .filter((o) => !o.congelada && o.guia && o.transportista && ahora - (guardados.get(o.numero)?.a ?? 0) > REFRESCO_ESTADOS_MS)
    .sort((a, b) => (guardados.get(a.numero)?.a ?? 0) - (guardados.get(b.numero)?.a ?? 0) || orden(a, b));
  return { numeros: [...sinGuia, ...viejos].map((o) => o.numero), abiertos };
}

/**
 * Consulta el detalle de iComfly (`detalle_pedido`) de los pedidos confirmados o despachados y guarda lo que trae (16 dic 2026): la guía y la transportadora en el pedido, el estado y lo último que
 * pasó en `ven_config` (para que Logística lo muestre al instante) y, si ya está entregado o cancelado, el cierre. Hasta `max` por pasada y hasta el momento `hasta`; lo que no alcance sigue en la
 * próxima (cada 30 minutos): primero lo que no tiene guía, luego lo que nunca se consultó o lleva más de 3 horas.
 */
export async function completarDesdeDetalles(supabase: SupabaseClient, tiendaId: string, unidadId: string, hasta: number, max = 400): Promise<{ consultados: number; entregados: number; cancelados: number; guias: number }> {
  const guardados = await leerEstadosGuardados(supabase, tiendaId);
  const { numeros: todos, abiertos } = await pedidosPorConsultar(supabase, unidadId, guardados);
  const numeros = todos.slice(0, max);
  if (!numeros.length) return { consultados: 0, entregados: 0, cancelados: 0, guias: 0 };
  const detalles = await leerDetallesIcomfly(supabase, tiendaId, numeros, { max, hasta, concurrencia: 8 });
  const pseudo = (numero: string, d: EstadoIcomfly): PedidoIcomfly => ({ numero: numero.toUpperCase(), numeros: [numero.toUpperCase()], estado: d.estado, guiaEstado: null, guia: d.guia, transportadora: d.transportadora });
  const entregados: PedidoIcomfly[] = [];
  const cancelados: PedidoIcomfly[] = [];
  const conGuia: PedidoIcomfly[] = [];
  // Se conservan los estados de lo que sigue abierto (lo cerrado y lo que ya no está se descarta) y se suman los recién consultados.
  const nuevos = new Map<string, EstadoGuardado>([...guardados].filter(([n]) => abiertos.has(n)));
  const ahora = Date.now();
  for (const [n, d] of detalles) {
    if (!d) continue;
    if (d.cancelado) cancelados.push(pseudo(n, d));
    else if (d.entregado) entregados.push(pseudo(n, d));
    else {
      if (d.guia || d.transportadora) conGuia.push(pseudo(n, d));
      const ultimo = d.linea.length ? d.linea[d.linea.length - 1] : null;
      nuevos.set(n, { e: d.estado, g: d.guiaEstado, u: ultimo ? `${ultimo.evento}${ultimo.fecha ? ` · ${ultimo.fecha.slice(0, 10)}` : ""}` : null, a: ahora });
    }
    if (d.cancelado || d.entregado) nuevos.delete(n);
  }
  const cierres = await aplicarCierres(supabase, unidadId, entregados, cancelados);
  const guias = await guardarGuiasDeIcomfly(supabase, unidadId, conGuia);
  await guardarEstados(supabase, tiendaId, nuevos);
  return { consultados: detalles.size, entregados: cierres.entregados, cancelados: cierres.cancelados, guias };
}

/** Pasa a «entregada» o «cancelada» los pedidos abiertos de la tienda que están en esas dos listas (cruce estricto por el número de Shopify). Ver `sincronizarConIcomfly`. */
export async function aplicarCierres(supabase: SupabaseClient, unidadId: string, entregadosLista: readonly PedidoIcomfly[], canceladosLista: readonly PedidoIcomfly[]): Promise<ResultadoSincronizacion> {
  const entregados = indexarEstricto(entregadosLista);
  const cancelados = indexarEstricto(canceladosLista);
  if (!entregados.size && !cancelados.size) return { entregados: 0, cancelados: 0, revisados: 0 };
  const abiertas = await traerTodasLasFilas<{ id: string; numero: string; fase: string; fecha: string; congelada: boolean | null }>((d, h) =>
    supabase.from("ven_ordenes").select("id, numero, fase, fecha, congelada").eq("unidad_id", unidadId).in("fase", FASES_ABIERTAS).order("id").range(d, h),
  );
  const { data: cierres } = await supabase.from("ven_cierres").select("periodo");
  const periodos = ((cierres ?? []) as { periodo: string }[]).map((c) => c.periodo);
  const resultado: ResultadoSincronizacion = { entregados: 0, cancelados: 0, revisados: abiertas.length };
  for (const o of abiertas) {
    if (o.congelada || mesCerrado(String(o.fecha), periodos)) continue;
    const entregado = buscarEnIcomfly(entregados, o.numero);
    const cancelado = entregado ? null : buscarEnIcomfly(cancelados, o.numero);
    if (!entregado && !cancelado) continue;
    const ahora = new Date().toISOString();
    const cambio = entregado
      ? { fase: "entregada", estado_entrega: ESTADO_DE_FASE.entregada, entregada_en: ahora, actualizado_en: ahora }
      : { fase: "cancelada", estado_entrega: ESTADO_DE_FASE.cancelada, cod_esperado: null, actualizado_en: ahora };
    const { data: h, error } = await supabase.from("ven_ordenes").update(cambio).eq("id", o.id).eq("fase", o.fase).select("id");
    if (error || !h?.length) continue;
    if (entregado) resultado.entregados++;
    else resultado.cancelados++;
    await supabase.from("ven_orden_eventos").insert({ orden_id: o.id, tipo: "fase", fase_antes: o.fase, fase_despues: entregado ? "entregada" : "cancelada", detalle: entregado ? "Entregada: iComfly (Drop) la da por entregada" : "Cancelada: iComfly la da por cancelada", usuario: "iComfly" });
  }
  return resultado;
}

/** Hace lo anterior para las tiendas conectadas del país de Drop (la usa la carga programada). Una tienda sin iComfly o que falla no frena a las demás. */
export async function sincronizarConIcomflyDeLasTiendas(supabase: SupabaseClient, hasta?: number): Promise<Record<string, ResultadoSincronizacion | { error: string }>> {
  const salida: Record<string, ResultadoSincronizacion | { error: string }> = {};
  const { data: pais } = await supabase.from("paises").select("id").eq("codigo", PAIS_DE_DROP).maybeSingle();
  if (!pais) return salida;
  const [{ data: tiendas }, conUnidad] = await Promise.all([supabase.from("tiendas").select("id, nombre").eq("pais_id", pais.id as string).eq("estado", "conectada"), cargarTiendasCuantoHay(supabase)]);
  for (const t of (tiendas ?? []) as { id: string; nombre: string }[]) {
    const unidadId = conUnidad.find((x) => x.id === t.id)?.unidadId;
    if (!unidadId) continue;
    salida[t.nombre] = await sincronizarConIcomfly(supabase, t.id, unidadId, { hasta }).catch((e: unknown) => ({ error: e instanceof Error ? e.message : "falló" }));
  }
  return salida;
}


const CACHE_DETALLES = new Map<string, { en: number; datos: EstadoIcomfly | null }>();
const VIGENCIA_DETALLES_MS = 10 * 60_000;

/**
 * El estado de cada pedido en iComfly, uno por uno (`detalle_pedido`), para los que las listas no traen guía ni transportadora o no listan (16 dic 2026). `max` pedidos como mucho y `hasta`
 * (momento límite) para no alargar la pantalla; los que no alcanzan se quedan sin detalle. Se guarda 10 minutos por pedido. Un pedido que iComfly no encuentra queda en `null`.
 */
export async function leerDetallesIcomfly(supabase: SupabaseClient, tiendaId: string, numeros: readonly string[], opciones: { max?: number; hasta?: number; concurrencia?: number } = {}): Promise<Map<string, EstadoIcomfly | null>> {
  const { max = 60, hasta = Date.now() + 25_000, concurrencia = 6 } = opciones;
  const espacio = await prefijoDelEspacio();
  const resultado = new Map<string, EstadoIcomfly | null>();
  const faltan: string[] = [];
  for (const n of numeros.slice(0, max)) {
    const hit = CACHE_DETALLES.get(`${espacio}${tiendaId}|${n}`);
    if (hit && Date.now() - hit.en < VIGENCIA_DETALLES_MS) resultado.set(n, hit.datos);
    else faltan.push(n);
  }
  let siguiente = 0;
  const trabajar = async () => {
    while (siguiente < faltan.length && Date.now() < hasta) {
      const n = faltan[siguiente++];
      const r = await herramientaIcomfly(supabase, tiendaId, "detalle_pedido", { identificador: n.replace(/^#+/, "") }).catch(() => ({ error: "falló" }) as const);
      if ("error" in r) continue;
      const datos = estadoDeIcomfly(r.datos);
      CACHE_DETALLES.set(`${espacio}${tiendaId}|${n}`, { en: Date.now(), datos });
      resultado.set(n, datos);
    }
  };
  await Promise.all(Array.from({ length: Math.min(concurrencia, faltan.length) }, trabajar));
  return resultado;
}
