// Pagado por adelantado, lo que toca Shopify y a las personas (27 dic 2026, pedido de María José): la espera se levanta sola cuando Conciliación acredita, se vuelve a poner si el
// depósito se desconcilia, y los avisos van a quien concilia y al asesor que lo marcó. La regla está en `pago-anticipado.ts`. Solo servidor; nada de aquí lanza: quien llama ya hizo
// su cambio y lo que falle queda en la cronología y lo repasa la carga programada (`repasarAdelantados`).

import type { SupabaseClient } from "@supabase/supabase-js";
import { personasConModulos } from "../whatsapp/personas-crm";
import { leerEnviosShopify, liberarEsperaEnShopify, quitarPreparadoEnShopify, retenerPorPagoEnShopify } from "./escribir-shopify";
import { ADELANTADO_EN_ESPERA, ESPERA_LEVANTADA, anuladoPorEtiqueta, confirmadoAtc, lineaSinEsperaLevantada } from "./gestion-atc";
import { etiquetasDe, mismaTiendaUnidad } from "./ordenes-finanzas";
import { COLUMNAS_PAGO, MODULO_CONCILIA, NO_APARECE, esperaPago, faltaLevantar, salidaSinPago, type PagoDePedido } from "./pago-anticipado";
import { appDeTienda, type AppTienda } from "./shopify-app";

/** Desde cuándo existe la marca: ningún pedido anterior la tiene. */
const DESDE = "2026-12-01";
const mensaje = (e: unknown) => (e instanceof Error ? e.message : "Shopify no respondió");
const sinSalir = (estado: unknown) => estado === "pendiente" || estado === null || estado === undefined;

export interface QuienAvisa {
  id: string | null;
  nombre: string;
}

const anotar = (supabase: SupabaseClient, ordenId: string, texto: string, autor: string) => supabase.from("ven_orden_notas").insert({ orden_id: ordenId, texto: texto.slice(0, 500), autor });

/** Cierra lo que Conciliación le preguntó al asesor por este pago: ya se resolvió. */
export async function cerrarNoAparece(supabase: SupabaseClient, ordenId: string, quien: string): Promise<void> {
  await supabase.from("rep_observaciones").update({ resuelta_en: new Date().toISOString(), resuelta_por_nombre: quien }).eq("orden_id", ordenId).eq("sobre", "deposito").like("texto", `${NO_APARECE}%`).is("resuelta_en", null);
}

/**
 * El pago por adelantado de un pedido ya está acreditado (o el asesor quitó la marca y vuelve a cobrarse al entregar): se levanta la espera para que Despacho lo vea. Solo si no ha
 * salido y está confirmado; uno en novedad o sin zona sigue esperando a la asesora. Devuelve el aviso si Shopify no la soltó; null si todo quedó bien o no había nada que levantar.
 */
export async function liberarAdelantado(supabase: SupabaseClient, app: AppTienda, orden: { id: string; numero: string; etiquetas: string[] }, porque: string, quien: QuienAvisa): Promise<string | null> {
  try {
    await cerrarNoAparece(supabase, orden.id, quien.nombre);
    const { data: o } = await supabase.from("ven_ordenes").select("estado_entrega").eq("id", orden.id).maybeSingle();
    if (!o || !sinSalir(o.estado_entrega) || !confirmadoAtc(orden.etiquetas) || anuladoPorEtiqueta(orden.etiquetas)) return null;
    const linea = `${ESPERA_LEVANTADA}: ${porque} y despacho ya puede prepararlo`;
    try {
      await liberarEsperaEnShopify(app, orden.numero);
      await anotar(supabase, orden.id, linea, quien.nombre);
      return null;
    } catch (e) {
      await anotar(supabase, orden.id, lineaSinEsperaLevantada(linea, mensaje(e)), quien.nombre);
      return `Shopify no levantó la espera: ${mensaje(e)}`;
    }
  } catch (e) {
    console.error("[adelantado] liberar", mensaje(e));
    return "No se pudo levantar la espera.";
  }
}

/** Un depósito se desconcilió: si su pedido era por adelantado y no ha salido, vuelve a quedar en espera. */
export async function volverAEspera(supabase: SupabaseClient, app: AppTienda, orden: { id: string; numero: string }, quien: QuienAvisa): Promise<void> {
  try {
    const { data: o } = await supabase.from("ven_ordenes").select(`estado_entrega, ${COLUMNAS_PAGO}`).eq("id", orden.id).maybeSingle();
    if (!o || !esperaPago(o as unknown as PagoDePedido) || !sinSalir((o as unknown as { estado_entrega: unknown }).estado_entrega)) return;
    await retenerPorPagoEnShopify(app, orden.numero);
    await anotar(supabase, orden.id, `${ADELANTADO_EN_ESPERA}: se desconcilió su depósito y Despacho no lo prepara hasta que se vuelva a acreditar`, quien.nombre);
  } catch (e) {
    await anotar(supabase, orden.id, `No se pudo dejar en espera al desconciliar: ${mensaje(e)}. Avísale a Despacho que no lo mande.`, quien.nombre).then(undefined, () => null);
  }
}

/** El aviso en la campana de quienes concilian: el pedido y el enlace a su comprobante. Devuelve a cuántos les llegó. */
export async function avisarAConciliacion(supabase: SupabaseClient, p: { ordenId: string; numero: string; tienda: string; total: number | null }, nuevoComprobante: boolean, autor: QuienAvisa): Promise<number> {
  try {
    const personas = (await personasConModulos(supabase, [MODULO_CONCILIA])).filter((x) => !x.soloLectura && x.id !== autor.id);
    if (!personas.length) return 0;
    // A la dirección no se le llena la campana, salvo que nadie más concilie.
    const { data: perfiles } = await supabase.from("perfiles").select("id, roles(nombre)").in("id", personas.map((x) => x.id));
    const rolDe = new Map((perfiles ?? []).map((x) => [x.id as string, String((Array.isArray(x.roles) ? x.roles[0] : (x.roles as { nombre?: string } | null))?.nombre ?? "")]));
    const trabajan = personas.filter((x) => !/^(admin|ceo)$/i.test(rolDe.get(x.id) ?? ""));
    const destinos = trabajan.length ? trabajan : personas;
    const pedido = `#${p.numero.replace(/^#/, "")} de ${p.tienda}`;
    // A quien ve los pedidos se le abre el pedido con el comprobante a la vista, y de ahí va a «Por adelantado, en espera»; a los demás, directo a esa lista (30 dic 2026).
    const vePedidos = new Set((await personasConModulos(supabase, ["tienda-pedidos"])).map((x) => x.id));
    const { error } = await supabase.from("notificaciones_usuario").insert(
      destinos.map((x) => ({
        usuario_id: x.id,
        tipo: "tarea",
        titulo: nuevoComprobante ? `Nuevo comprobante del pedido ${pedido}` : `Pago por adelantado: ${pedido}`,
        texto: `${p.total ? `Son $${p.total.toFixed(2)}. ` : ""}El pedido espera a que veas el dinero en el banco para salir a despacho.`,
        href: vePedidos.has(x.id) ? `/tienda-pedidos?pedido=${p.ordenId}&ver=comprobantes` : `/conciliacion-bancaria/cobros-tiendas?ver=adelantados&pedido=${p.ordenId}`,
        autor_id: autor.id,
        autor_nombre: autor.nombre,
      })),
    );
    if (error) console.error("[adelantado] aviso", error.message);
    return error ? 0 : destinos.length;
  } catch (e) {
    console.error("[adelantado] aviso", mensaje(e));
    return 0;
  }
}

/** Le avisa al asesor que marcó el pago que Conciliación no lo encuentra. Quién fue sale del historial de cambios. */
export async function avisarAlAsesor(supabase: SupabaseClient, p: { ordenId: string; numero: string; tienda: string }, texto: string, autor: QuienAvisa): Promise<void> {
  const { data } = await supabase.from("ven_orden_ediciones").select("usuario_id").eq("orden_id", p.ordenId).eq("campo", "pago_anticipado").not("usuario_id", "is", null).order("creado_en", { ascending: false }).limit(1).maybeSingle();
  if (!data?.usuario_id || data.usuario_id === autor.id) return;
  const { error } = await supabase.from("notificaciones_usuario").insert({
    usuario_id: data.usuario_id,
    tipo: "tarea",
    titulo: `No aparece el pago del pedido #${p.numero.replace(/^#/, "")} de ${p.tienda}`,
    texto: texto.slice(0, 500),
    href: `/tienda-pedidos?pedido=${p.ordenId}`,
    autor_id: autor.id,
    autor_nombre: autor.nombre,
  });
  if (error) console.error("[adelantado] aviso al asesor", error.message);
}

/** Los pagados por adelantado que no están cancelados: los que esperan a Conciliación y los que ya no se cobran. Son muy pocos y se leen todos en una consulta. */
export async function pagosAdelantados(supabase: SupabaseClient): Promise<{ enEspera: Set<string>; pagados: Set<string>; fallo: boolean }> {
  const { data, error } = await supabase.from("ven_ordenes").select(`id, ${COLUMNAS_PAGO}`).gte("fecha", DESDE).not("pago_anticipado_en", "is", null).neq("estado_entrega", "cancelada").order("fecha", { ascending: false }).limit(1000);
  if (error) console.error("[adelantado] leer", error.message);
  const r = { enEspera: new Set<string>(), pagados: new Set<string>(), fallo: !!error };
  for (const o of (data ?? []) as unknown as (PagoDePedido & { id: string })[]) (esperaPago(o) ? r.enEspera : r.pagados).add(o.id);
  return r;
}

/** Le avisa a Despacho y a Conciliación que un pedido sin su pago confirmado se preparó en Shopify. */
async function avisarSalidaSinPago(supabase: SupabaseClient, orden: { id: string; numero: string }, tienda: string, texto: string): Promise<void> {
  const personas = (await personasConModulos(supabase, ["despacho", MODULO_CONCILIA])).filter((x) => !x.soloLectura);
  if (!personas.length) return;
  const { error } = await supabase.from("notificaciones_usuario").insert(
    personas.map((x) => ({
      usuario_id: x.id,
      tipo: "tarea",
      titulo: `No mandes el pedido #${orden.numero.replace(/^#/, "")} de ${tienda}: su pago no está confirmado`,
      texto,
      href: `/tienda-pedidos?pedido=${orden.id}`,
      autor_id: null,
      autor_nombre: SISTEMA.nombre,
    })),
  );
  if (error) console.error("[adelantado] aviso de salida", error.message);
}

type OrdenVigilada = PagoDePedido & { id: string; numero: string; estado_entrega: unknown };

/**
 * Un pagado por adelantado sin acreditar no sale aunque lo suelten o lo preparen directo en Shopify (30 dic 2026, pedido de María José): sin preparar vuelve a «En espera»; recién preparado y
 * sin guía se le quita el «Preparado» y vuelve a esperar; con guía no se toca, solo se avisa. Devuelve si hizo algo.
 */
export async function vigilarAdelantado(supabase: SupabaseClient, app: AppTienda, o: OrdenVigilada): Promise<boolean> {
  if (!esperaPago(o) || anuladoPorEtiqueta(etiquetasDe((o.etiquetas as string | null) ?? null))) return false;
  if (sinSalir(o.estado_entrega)) {
    if (!(await retenerPorPagoEnShopify(app, o.numero))) return false;
    await anotar(supabase, o.id, `${ADELANTADO_EN_ESPERA}: Despacho no lo prepara hasta que Conciliación vea el dinero en el banco`, SISTEMA.nombre);
    return true;
  }
  if (o.estado_entrega !== "en_transito") return false;
  const vivos = async () => (await leerEnviosShopify(app, o.numero)).filter((e) => e.status !== "CANCELLED" && e.status !== "ERROR");
  const envios = (await vivos()).map((e) => ({ creadoEn: String(e.createdAt), conGuia: (e.trackingInfo ?? []).some((t) => !!t.number?.trim()), entregado: !!e.deliveredAt || e.displayStatus === "DELIVERED" }));
  const que = salidaSinPago(envios, Date.now());
  if (!que) return false;
  if (que === "deshacer") {
    try {
      // Otro aviso de Shopify ya lo deshizo.
      if (!(await quitarPreparadoEnShopify(app, o.numero))) return false;
      await retenerPorPagoEnShopify(app, o.numero);
      const texto = "Lo prepararon en Shopify con el pago por adelantado sin confirmar. El sistema le quitó el «Preparado» y quedó en espera: aparta el paquete hasta que Conciliación acredite.";
      await anotar(supabase, o.id, `${ADELANTADO_EN_ESPERA}: lo prepararon en Shopify sin el pago confirmado y el sistema le quitó el «Preparado»`, SISTEMA.nombre);
      await avisarSalidaSinPago(supabase, o, app.tienda, texto);
      return true;
    } catch (e) {
      // Dos avisos a la vez: si el otro ya lo deshizo, no hay nada que contar.
      if (!(await vivos().catch(() => [null])).length) return false;
      return avisarUnaVez(supabase, app, o, `No se pudo deshacer: ${mensaje(e)}`);
    }
  }
  return avisarUnaVez(supabase, app, o, "Ya tiene guía o entrega, así que el sistema no lo tocó");
}

const SALIO_SIN_PAGO = "Se preparó en Shopify sin el pago confirmado";

/** El pedido ya puede ir en camino: se avisa una sola vez, para que Despacho lo frene. */
async function avisarUnaVez(supabase: SupabaseClient, app: AppTienda, o: OrdenVigilada, porque: string): Promise<boolean> {
  const { data, error } = await supabase.from("ven_orden_notas").select("id").eq("orden_id", o.id).like("texto", `${SALIO_SIN_PAGO}%`).limit(1);
  if (error || data?.length) return false;
  await anotar(supabase, o.id, `${SALIO_SIN_PAGO}. ${porque}: Despacho tiene que frenarlo.`, SISTEMA.nombre);
  await avisarSalidaSinPago(supabase, o, app.tienda, `Lo prepararon en Shopify con el pago por adelantado sin confirmar. ${porque}: si todavía no salió, no lo entregues.`);
  return true;
}

/** Al llegar un aviso de Shopify de un pedido: si es uno por adelantado que espera su pago, que no salga. Nunca lanza; si falla, lo repasa la carga programada. */
export async function vigilarAdelantadoAlAvisar(supabase: SupabaseClient, app: AppTienda, origenClave: string): Promise<void> {
  try {
    const { data } = await supabase.from("ven_ordenes").select(`id, numero, unidad_id, estado_entrega, ${COLUMNAS_PAGO}`).eq("origen_clave", origenClave).not("pago_anticipado_en", "is", null).maybeSingle();
    const o = data as unknown as OrdenVigilada | null;
    if (!o || !esperaPago(o)) return;
    const { data: tienda } = await supabase.from("tiendas").select("estado, escribe_shopify").eq("dominio", app.dominio).maybeSingle();
    if (tienda?.estado === "conectada" && tienda.escribe_shopify) await vigilarAdelantado(supabase, app, o);
  } catch (e) {
    console.error("[adelantado] vigilar", mensaje(e));
  }
}

const SISTEMA: QuienAvisa = { id: null, nombre: "Sistema (carga programada)" };

/**
 * Repaso de la carga programada: los pagados por adelantado. El que espera su pago y no está «En espera» en Shopify se deja en espera (y si lo prepararon allá, `vigilarAdelantado`); el ya
 * acreditado al que Shopify no le levantó la espera se vuelve a intentar. Los demás no se tocan.
 */
export async function repasarAdelantados(supabase: SupabaseClient, hasta: number): Promise<{ retenidos: number; liberados: number; fallas: number }> {
  const r = { retenidos: 0, liberados: 0, fallas: 0 };
  const { data, error } = await supabase.from("ven_ordenes").select(`id, numero, unidad_id, estado_entrega, ${COLUMNAS_PAGO}`).not("pago_anticipado_en", "is", null).gte("fecha", DESDE).or("estado_entrega.is.null,estado_entrega.in.(pendiente,en_transito)").order("pago_anticipado_en", { ascending: false }).limit(200);
  const ordenes = (data ?? []) as unknown as (OrdenVigilada & { unidad_id: string })[];
  if (error || !ordenes.length) return r;
  const [{ data: tiendas }, { data: unidades }] = await Promise.all([
    supabase.from("tiendas").select("nombre, estado, escribe_shopify, paises!inner(codigo)").eq("paises.codigo", "PA"),
    supabase.from("fin_unidades").select("id, nombre, paises!inner(codigo)").eq("clase", "tienda").eq("paises.codigo", "PA"),
  ]);
  for (const o of ordenes) {
    if (Date.now() > hasta) break;
    const etiquetas = etiquetasDe((o.etiquetas as string | null) ?? null);
    if (anuladoPorEtiqueta(etiquetas)) continue;
    const unidad = (unidades ?? []).find((u) => u.id === o.unidad_id);
    const tienda = unidad ? (tiendas ?? []).find((t) => t.estado === "conectada" && t.escribe_shopify && mismaTiendaUnidad(t.nombre as string, unidad.nombre as string)) : null;
    const app = tienda ? await appDeTienda(tienda.nombre as string) : null;
    if (!app) continue;
    if (esperaPago(o)) {
      try {
        if (await vigilarAdelantado(supabase, app, o)) r.retenidos++;
      } catch {
        r.fallas++;
      }
      continue;
    }
    if (!sinSalir(o.estado_entrega)) continue;
    const { data: notas } = await supabase.from("ven_orden_notas").select("texto").eq("orden_id", o.id).order("creado_en");
    if (!confirmadoAtc(etiquetas) || !notas || !faltaLevantar(notas as { texto: string }[])) continue;
    if (await liberarAdelantado(supabase, app, { id: o.id, numero: o.numero, etiquetas }, "el pago por adelantado quedó acreditado", SISTEMA)) r.fallas++;
    else r.liberados++;
  }
  return r;
}
