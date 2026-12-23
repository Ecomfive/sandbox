// Las guías de SISCORE entran solas en Shopify (24 nov 2026, pedido de Hernán: «la guía trae el número de pedido, no hay forma de que el sistema se
// pierda; si hay alguna novedad la pone en el filtro y así se encarga un asesor»). Corre al terminar cada lectura de SISCORE de la tienda:
//  - toma las guías emitidas desde el 24 nov 2026 (últimos 10 días), en ruta o con novedad, con su pedido, que todavía no se cargaron; desde el 28 nov
//    también las ya entregadas que nunca se cargaron (entran sin escribirle al cliente: ya lo recibió). Las devueltas no;
//  - carga cada una en el envío del pedido en Shopify con su enlace de rastreo y el correo de seguimiento; sin correo, la guía va por WhatsApp (iComfly);
//  - si el pedido ya tenía una guía en Shopify, no la pisa ni le vuelve a escribir al cliente;
//  - lo que no entra (no preparado, anulado, Shopify no la aceptó) o cuyo aviso no salió va a Pedidos de tienda › «Guía sin cargar», con el motivo.
// Solo en las tiendas con «Escribir en Shopify». Si falta el permiso de envíos, no marca nada y lo avisa. Corre al terminar cada lectura de SISCORE y,
// desde el 28 nov 2026, cada 30 minutos desde el servidor (/api/cron/guias-shopify), sin depender de que alguien lea. Solo servidor.

import { registrarAuditoriaLote, type EntradaAuditoria } from "@/lib/auditoria";
import type { createServiceClient } from "@/lib/supabase/server";
import { cargarGuiaSiFalta } from "./escribir-shopify";
import { MOTIVOS_GUIA_SIN_CARGAR, desdeGuiasSolas, esperaDeIcomfly, guiaSolaSinShopify, leerGuia, lineaPaso } from "./gestion-atc";
import { guiaConPlantilla, guiaPorWhatsapp } from "./guia-cliente";
import { avisoDeGuia, telefonoParaIcomfly } from "./chat-tienda";
import { leerChat } from "./chat-tienda-datos";
import { etiquetasDe } from "./ordenes-finanzas";
import { appDeTienda } from "./shopify-app";

type Supabase = ReturnType<typeof createServiceClient>;

export interface ResultadoGuiasSolas {
  cargadas: number;
  yaTenian: number;
  pendientes: number;
  /** Las que no alcanzó a ver (se acabó el tiempo): entran en la próxima lectura. */
  quedan: number;
  /** Algo que frenó todo (sin permiso, sin migración, tienda sin escritura); null si corrió. */
  aviso: string | null;
  /** Los WhatsApp de la guía que iComfly había frenado por ir muy rápido y salieron ahora. */
  reenviados?: number;
  /** Los WhatsApp de la guía que WhatsApp rechazó por pasar de 24 h y se volvieron a mandar con la plantilla. */
  porPlantilla?: number;
}

const AUTOR = "Sistema (guía de SISCORE)";
const vacio = (aviso: string | null): ResultadoGuiasSolas => ({ cargadas: 0, yaTenian: 0, pendientes: 0, quedan: 0, aviso });

export async function cargarGuiasSolas(supabase: Supabase, tiendaId: string, persona: { id: string | null; nombre: string }, hasta: number): Promise<ResultadoGuiasSolas> {
  const { data: tienda } = await supabase.from("tiendas").select("id, nombre, estado, escribe_shopify, pais_id").eq("id", tiendaId).maybeSingle();
  // Sin escritura en Shopify (ClickSi, tiendas de solo lectura) no se intenta nada ni se marca nada.
  if (!tienda || tienda.estado !== "conectada" || !tienda.escribe_shopify) return vacio(null);
  const nombre = tienda.nombre as string;
  const app = await appDeTienda(nombre);
  if (!app) return vacio(`${nombre}: faltan las claves de Shopify en Vercel; las guías no se cargaron solas.`);
  const { data: pais } = await supabase.from("paises").select("codigo").eq("id", tienda.pais_id as string).maybeSingle();
  const codigoPais = String(pais?.codigo ?? "PA");
  const hoy = new Date().toLocaleDateString("en-CA", { timeZone: "America/Panama" });
  const reenviados = await reintentarAvisosFrenados(supabase, { tiendaId, nombre, codigoPais, persona, desde: desdeGuiasSolas(hoy), hasta: Math.min(hasta, Date.now() + 20_000) });
  // Las guías que se mandaron por WhatsApp como texto y WhatsApp rechazó (pasadas las 24 h) se vuelven a mandar con la plantilla.
  const porPlantilla = await repararAvisosFallidos(supabase, { tiendaId, nombre, codigoPais, persona, hasta: Math.min(hasta, Date.now() + 40_000) }).catch(() => 0);

  const { data: guias, error } = await supabase
    .from("tienda_guias")
    .select("guia, orden_id, fecha_emision, shopify_estado, estado_grupo")
    .eq("tienda_id", tiendaId)
    .gte("fecha_emision", desdeGuiasSolas(hoy))
    .in("estado_grupo", ["en_ruta", "novedad", "entregado"])
    .not("orden_id", "is", null)
    .or("shopify_estado.is.null,shopify_estado.eq.pendiente")
    .limit(500);
  if (error) return vacio(/shopify_estado/.test(error.message) ? "Falta correr en Supabase la migración 0361 (guías solas en Shopify)." : `No se pudieron leer las guías: ${error.message}`);
  if (!guias?.length) return { ...vacio(null), reenviados, porPlantilla };
  // Primero las que van en camino (al cliente le sirve el aviso), y dentro de ellas las que nunca se intentaron, de la más nueva a la más vieja.
  const entregada = (g: { estado_grupo: unknown }) => g.estado_grupo === "entregado";
  const lista = [...guias].sort(
    (a, b) =>
      Number(entregada(a)) - Number(entregada(b)) ||
      Number(!!a.shopify_estado) - Number(!!b.shopify_estado) ||
      String(b.fecha_emision ?? "").localeCompare(String(a.fecha_emision ?? "")),
  );

  const ids = [...new Set(lista.map((g) => g.orden_id as string))];
  const ordenes = new Map<string, { numero: string; etiquetas: string[]; estadoEntrega: string | null; guia: string | null }>();
  for (let i = 0; i < ids.length; i += 200) {
    const { data } = await supabase.from("ven_ordenes").select("id, numero, etiquetas, estado_entrega, guia").in("id", ids.slice(i, i + 200));
    for (const o of data ?? [])
      ordenes.set(o.id as string, { numero: String(o.numero ?? ""), etiquetas: etiquetasDe(o.etiquetas as string | null), estadoEntrega: (o.estado_entrega as string | null) ?? null, guia: (o.guia as string | null) ?? null });
  }

  const r: ResultadoGuiasSolas = { ...vacio(null), reenviados, porPlantilla };
  const auditoria: EntradaAuditoria[] = [];
  const marcar = (guia: string, cambios: Record<string, unknown>) => supabase.from("tienda_guias").update({ ...cambios, shopify_en: new Date().toISOString() }).eq("guia", guia);
  const pendiente = async (guia: string, motivo: string) => {
    await marcar(guia, { shopify_estado: "pendiente", shopify_motivo: motivo.slice(0, 300) });
    r.pendientes++;
  };

  for (let i = 0; i < lista.length; i++) {
    if (Date.now() > hasta) {
      r.quedan = lista.length - i;
      break;
    }
    const fila = lista[i];
    const guia = String(fila.guia);
    const orden = ordenes.get(fila.orden_id as string);
    if (!orden?.numero) continue;
    const antes = guiaSolaSinShopify(orden, guia);
    if (antes?.estado === "ya_tenia") {
      await marcar(guia, { shopify_estado: "ya_tenia", shopify_motivo: null });
      r.yaTenian++;
      continue;
    }
    if (antes) {
      await pendiente(guia, antes.motivo ?? "");
      continue;
    }
    const g = leerGuia({ numero: guia });
    if ("error" in g) {
      await pendiente(guia, g.error);
      continue;
    }
    const yaEntregada = entregada(fila);
    let carga;
    try {
      carga = await cargarGuiaSiFalta(app, orden.numero, g, !yaEntregada);
    } catch (e) {
      const msg = e instanceof Error ? e.message : "Shopify no aceptó la guía.";
      // Sin el permiso de envíos no se marca nada: entran todas cuando se apruebe.
      if (/permiso|write_/i.test(msg)) {
        r.aviso = `${nombre}: ${msg}`;
        r.quedan = lista.length - i;
        break;
      }
      await pendiente(guia, msg);
      continue;
    }
    if (carga.resultado === "no_preparado") {
      await pendiente(guia, yaEntregada ? MOTIVOS_GUIA_SIN_CARGAR.entregadaSinPreparar : MOTIVOS_GUIA_SIN_CARGAR.noPreparado);
      continue;
    }
    if (carga.resultado === "anulado") {
      await pendiente(guia, MOTIVOS_GUIA_SIN_CARGAR.anuladoShopify);
      continue;
    }
    if (carga.resultado === "ya_tenia") {
      await marcar(guia, { shopify_estado: "ya_tenia", shopify_motivo: carga.guia === guia ? null : `Shopify ya tenía la guía ${carga.guia}` });
      r.yaTenian++;
      continue;
    }
    // Ya entregada: la guía queda en Shopify para el registro, sin correo ni WhatsApp al cliente.
    if (yaEntregada) {
      const linea = lineaPaso("guia", { guia: g.numero, aviso: "sin aviso al cliente: Servientrega ya la había entregado", nota: "sola, de la lectura de SISCORE" });
      await marcar(guia, { shopify_estado: "cargada", shopify_motivo: null, aviso_cliente: "sin_aviso_entregada" });
      await supabase.from("ven_ordenes").update({ guia: g.numero, transportista: g.empresa }).eq("id", fila.orden_id as string);
      await supabase.from("ven_orden_notas").insert({ orden_id: fila.orden_id as string, texto: linea, autor: AUTOR });
      auditoria.push({ accion: "atc_guia", entidad: "ven_ordenes", entidadId: fila.orden_id as string, detalle: `${nombre} ${orden.numero}: ${linea}`.slice(0, 500) });
      r.cargadas++;
      continue;
    }
    // Entró: el aviso al cliente (correo de Shopify o WhatsApp), la guía en el pedido y su línea en la cronología.
    const wa = carga.correo ? null : await guiaPorWhatsapp(supabase, { ordenId: fila.orden_id as string, numero: orden.numero, tienda: nombre, tiendaId, codigoPais, persona }, g);
    const linea = lineaPaso("guia", { guia: g.numero, aviso: wa?.linea ?? null, nota: "sola, de la lectura de SISCORE" });
    await marcar(guia, {
      shopify_estado: "cargada",
      // Si el WhatsApp no salió, la guía sigue en «Guía sin cargar» para que la asesora se la mande a mano.
      shopify_motivo: wa && !wa.enviado ? (wa.aviso ?? "mandarle la guía al cliente a mano").slice(0, 300) : null,
      aviso_cliente: carga.correo ? "correo" : wa?.enviado ? "whatsapp" : "a_mano",
    });
    await supabase.from("ven_ordenes").update({ guia: g.numero, transportista: g.empresa }).eq("id", fila.orden_id as string);
    await supabase.from("ven_orden_notas").insert({ orden_id: fila.orden_id as string, texto: linea, autor: AUTOR });
    auditoria.push({ accion: "atc_guia", entidad: "ven_ordenes", entidadId: fila.orden_id as string, detalle: `${nombre} ${orden.numero}: ${linea}`.slice(0, 500) });
    r.cargadas++;
  }
  await registrarAuditoriaLote(auditoria).catch(() => null);
  return r;
}

/**
 * Los avisos de la guía que iComfly frenó por ir muy rápido (24 nov 2026: 3 de Oferfy): la guía ya está en Shopify, solo se vuelve a mandar el WhatsApp.
 * Si sale, el pedido sale de «Guía sin cargar».
 */
async function reintentarAvisosFrenados(
  supabase: Supabase,
  t: { tiendaId: string; nombre: string; codigoPais: string; persona: { id: string | null; nombre: string }; desde: string; hasta: number },
): Promise<number> {
  const { data } = await supabase
    .from("tienda_guias")
    .select("guia, orden_id, shopify_motivo")
    .eq("tienda_id", t.tiendaId)
    .eq("aviso_cliente", "a_mano")
    .gte("fecha_emision", t.desde)
    .not("orden_id", "is", null)
    .limit(50);
  let n = 0;
  for (const fila of (data ?? []).filter((x) => esperaDeIcomfly(x.shopify_motivo as string | null) !== null)) {
    if (Date.now() > t.hasta) break;
    const g = leerGuia({ numero: fila.guia });
    if ("error" in g) continue;
    const { data: o } = await supabase.from("ven_ordenes").select("numero").eq("id", fila.orden_id as string).maybeSingle();
    if (!o?.numero) continue;
    const wa = await guiaPorWhatsapp(supabase, { ordenId: fila.orden_id as string, numero: String(o.numero), tienda: t.nombre, tiendaId: t.tiendaId, codigoPais: t.codigoPais, persona: t.persona }, g);
    if (!wa.enviado) {
      await supabase.from("tienda_guias").update({ shopify_motivo: (wa.aviso ?? "mandarle la guía al cliente a mano").slice(0, 300), shopify_en: new Date().toISOString() }).eq("guia", g.numero);
      continue;
    }
    await supabase.from("tienda_guias").update({ aviso_cliente: "whatsapp", shopify_motivo: null, shopify_en: new Date().toISOString() }).eq("guia", g.numero);
    await supabase.from("ven_orden_notas").insert({ orden_id: fila.orden_id as string, texto: `Guía ${g.numero}: ${wa.linea} (reintento, iComfly lo había frenado por ir muy rápido)`, autor: AUTOR });
    n++;
  }
  return n;
}

/**
 * Revisa los WhatsApp de guía de los últimos días (10 dic 2026, pedido de Hernán: #148860 de Oferfy, el texto quedó «no salió» por pasar de 24 h): si iComfly marcó fallido el mensaje con la guía, se manda la plantilla
 * aprobada de la guía. Lo que se ve entregado queda como `whatsapp_ok` y no se vuelve a mirar; lo que no se ve en el chat se vuelve a mirar hasta que pasen `DIAS_VERIFICAR` días. Hasta 30 por pasada.
 */
// 14 días (10 dic 2026, pedido de Hernán): las guías del 29 y 30 de nov se mandaron como texto normal y quedaron fuera de los 7 días; solo se reenvían las que el chat muestra fallidas.
const DIAS_VERIFICAR = 14;
async function repararAvisosFallidos(
  supabase: Supabase,
  t: { tiendaId: string; nombre: string; codigoPais: string; persona: { id: string | null; nombre: string }; hasta: number },
): Promise<number> {
  const desde = new Date(Date.now() - DIAS_VERIFICAR * 86_400_000).toLocaleDateString("en-CA", { timeZone: "America/Panama" });
  const { data } = await supabase.from("tienda_guias").select("guia, orden_id").eq("tienda_id", t.tiendaId).eq("aviso_cliente", "whatsapp").gte("fecha_emision", desde).not("orden_id", "is", null).order("fecha_emision", { ascending: false }).limit(30);
  let n = 0;
  for (const fila of data ?? []) {
    if (Date.now() > t.hasta) break;
    const [{ data: o }, { data: cli }] = await Promise.all([
      supabase.from("ven_ordenes").select("numero, estado_entrega").eq("id", fila.orden_id as string).maybeSingle(),
      supabase.from("ven_ordenes_clientes").select("nombre, telefono").eq("orden_id", fila.orden_id as string).maybeSingle(),
    ]);
    const telefono = telefonoParaIcomfly((cli?.telefono as string | null) ?? null, t.codigoPais);
    const g = leerGuia({ numero: fila.guia });
    if (!o?.numero || !telefono || "error" in g) continue;
    // Un pedido que ya se entregó, se devolvió o se canceló no necesita que le lleguen la guía ni su seguimiento.
    if (["entregada", "devuelta", "cancelada"].includes(String(o.estado_entrega))) {
      await supabase.from("tienda_guias").update({ aviso_cliente: "sin_aviso_entregada" }).eq("guia", g.numero);
      continue;
    }
    const chat = await leerChat(supabase, t.tiendaId, telefono);
    if ("error" in chat) continue;
    const estado = avisoDeGuia(chat.mensajes, g.numero);
    if (estado === "sin_mensaje") continue;
    if (estado === "ok") {
      await supabase.from("tienda_guias").update({ aviso_cliente: "whatsapp_ok" }).eq("guia", g.numero);
      continue;
    }
    const pl = await guiaConPlantilla(supabase, { ordenId: fila.orden_id as string, numero: String(o.numero), tienda: t.nombre, tiendaId: t.tiendaId, codigoPais: t.codigoPais, persona: t.persona }, g, (cli?.nombre as string | null) ?? null, telefono);
    if ("error" in pl) {
      await supabase.from("tienda_guias").update({ aviso_cliente: "a_mano", shopify_motivo: `el WhatsApp de la guía no salió (pasaron más de 24 h) y la plantilla tampoco (${pl.error}): mandarla a mano`.slice(0, 300), shopify_en: new Date().toISOString() }).eq("guia", g.numero);
      continue;
    }
    await supabase.from("tienda_guias").update({ aviso_cliente: "whatsapp_ok" }).eq("guia", g.numero);
    await supabase.from("ven_orden_notas").insert({ orden_id: fila.orden_id as string, texto: `Guía ${g.numero}: el WhatsApp normal no salió (pasaron más de 24 h); se mandó con la plantilla «${pl.nombre}»`, autor: AUTOR });
    n++;
  }
  return n;
}

/** El motivo de «Guía sin cargar» de cada pedido de esas tiendas: las que no entraron y las que entraron pero el aviso al cliente no salió. */
export async function guiasSinCargar(supabase: Supabase, tiendaIds: string[]): Promise<Map<string, string>> {
  const mapa = new Map<string, string>();
  if (!tiendaIds.length) return mapa;
  const { data, error } = await supabase
    .from("tienda_guias")
    .select("orden_id, guia, shopify_estado, shopify_motivo")
    .in("tienda_id", tiendaIds)
    .or("shopify_estado.eq.pendiente,aviso_cliente.eq.a_mano")
    .not("orden_id", "is", null)
    .limit(2000);
  if (error) return mapa;
  for (const g of data ?? []) {
    const motivo = g.shopify_estado === "pendiente" ? `Guía ${g.guia}: ${g.shopify_motivo ?? "no entró en Shopify"}` : `Guía ${g.guia} en Shopify; ${g.shopify_motivo ?? "mandarle la guía al cliente a mano"}`;
    mapa.set(g.orden_id as string, motivo);
  }
  return mapa;
}
