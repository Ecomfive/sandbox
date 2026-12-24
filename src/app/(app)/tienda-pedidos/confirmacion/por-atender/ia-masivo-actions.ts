"use server";

import { registrarAuditoria } from "@/lib/auditoria";
import { requireAlgunModulo } from "@/lib/auth";
import { getPaisActual } from "@/lib/pais";
import { esAdministrador } from "@/lib/permisos/acceso";
import { createServiceClient } from "@/lib/supabase/server";
import { limiteDeIcomfly } from "@/lib/tienda/chat-tienda";
import { leerChat, pausarBot } from "@/lib/tienda/chat-tienda-datos";
import { cargarTiendas } from "@/lib/tienda/datos";
import { fuenteFinanzas } from "@/lib/tienda/datos-finanzas";
import { confirmadoAtc } from "@/lib/tienda/gestion-atc";
import { decidirPrenderIA } from "@/lib/tienda/ia-masivo";
import { estadoDesdeFinanzas, etiquetasDe } from "@/lib/tienda/ordenes-finanzas";
import { soloCortesiaAlFinal } from "@/lib/tienda/por-atender";
import { normalizarTelefono, type PaisOp } from "@/lib/ventas/operacion";

/** Cuántos chats se revisan por llamada (la página tiene 60 s; cada chat es una lectura a iComfly). */
const LOTE = 12;
const A_LA_VEZ = 4;

export interface ResumenPrenderIA {
  /** Cuántos chats con la IA apagada por el sistema hay en total. */
  total: number;
  revisados: number;
  yaActivos: number;
  conMensajePorResponder: number;
  conversacionEnCurso: number;
  sinPedido: number;
  pedidoNoConfirmado: number;
  /** De los que cumplen, cuántos tienen el último pedido cancelado. */
  conPedidoCancelado: number;
  /** Los que cumplen: pedido confirmado y sin mensaje por responder. */
  candidatos: number;
  prendidos: number;
  errores: number;
  primerError: string | null;
  /** iComfly puso su límite de seguridad: se paró. */
  detenido: boolean;
  /** Desde dónde seguir, o null si ya no queda nada. */
  siguiente: number | null;
}

/**
 * Prender la IA en los chats confirmados que quedaron apagados (23 dic 2026, pedido de Jhokser: antes, al escribirle a un cliente desde el sistema la IA se apagaba sola). Solo un administrador.
 * De los chats que el sistema tiene con la IA apagada (`tienda_chat_conversaciones.bot_pausado`) se prende la de los que cumplen las tres cosas: la IA sigue apagada en iComfly (se vuelve a leer), su
 * último pedido está confirmado (`confirmadoAtc`, sin novedad ni «por confirmar datos») y no tienen mensaje del cliente por responder ni una conversación en curso (algo nuestro en la última hora).
 * `soloVer` solo cuenta. Va por tandas de `LOTE`: devuelve desde dónde seguir.
 */
export async function prenderIAConfirmados(tiendaId: string | null, soloVer: boolean, desde: number): Promise<ResumenPrenderIA | { error: string }> {
  const usuario = await requireAlgunModulo(["tienda-confirmacion", "tienda-pedidos"], true);
  if (!esAdministrador(usuario)) return { error: "Solo un administrador puede prender la IA de varios chats." };
  const supabase = createServiceClient();
  const pais = await getPaisActual(supabase);
  const cargadas = await cargarTiendas(supabase, pais.id, tiendaId ?? undefined);
  const tiendas = cargadas.tiendas.filter((t) => !tiendaId || t.id === tiendaId);
  if (!tiendas.length) return { error: "No se encontró la tienda." };
  const fuente = await fuenteFinanzas(supabase, tiendas, pais.codigo);
  const paisOp = (["PA", "CR", "MX"].includes(pais.codigo) ? pais.codigo : "PA") as PaisOp;

  const { data: filas, error } = await supabase
    .from("tienda_chat_conversaciones")
    .select("tienda_id, conversacion_id, telefono")
    .in("tienda_id", tiendas.map((t) => t.id))
    .eq("bot_pausado", true)
    .order("pausado_en", { ascending: true })
    .order("conversacion_id", { ascending: true })
    .limit(1000);
  if (error) return { error: "No se pudo leer cuáles chats tienen la IA apagada." };
  const todas = (filas ?? []) as { tienda_id: string; conversacion_id: number; telefono: string | null }[];
  const lote = todas.slice(desde, desde + LOTE);
  const r: ResumenPrenderIA = { total: todas.length, revisados: 0, yaActivos: 0, conMensajePorResponder: 0, conversacionEnCurso: 0, sinPedido: 0, pedidoNoConfirmado: 0, conPedidoCancelado: 0, candidatos: 0, prendidos: 0, errores: 0, primerError: null, detenido: false, siguiente: desde + LOTE < todas.length ? desde + LOTE : null };
  const nombre = usuario.nombre || usuario.email;

  /** El pedido más reciente del cliente en esa tienda, por su teléfono: `null` si no se encontró ninguno. */
  type Pedido = { etiquetas: string[]; estadoEntrega: string | null };
  type Orden = { fecha: string; etiquetas: string | null; estado_entrega: string | null };
  const ultimoPedidoDe = async (tiendaDelChat: string, telefono: string | null): Promise<Pedido | null> => {
    const tel = normalizarTelefono(paisOp, telefono);
    const unidad = fuente.unidadDe.get(tiendaDelChat);
    if (!tel.valido || !unidad) return null;
    const { data } = await supabase
      .from("ven_ordenes_clientes")
      .select("ven_ordenes!inner(unidad_id, fecha, etiquetas, estado_entrega)")
      .eq("telefono_clave", tel.clave)
      .eq("ven_ordenes.unidad_id", unidad)
      .limit(20);
    // `etiquetas` es un texto: se separa con `etiquetasDe` (leerlo como lista daba «a.some is not a function»).
    const ordenes = ((data ?? []) as unknown as { ven_ordenes: Orden | Orden[] }[]).flatMap((x) => (Array.isArray(x.ven_ordenes) ? x.ven_ordenes : [x.ven_ordenes]));
    const mas = ordenes.sort((a, b) => String(b.fecha).localeCompare(String(a.fecha)))[0];
    return mas ? { etiquetas: etiquetasDe(mas.etiquetas), estadoEntrega: mas.estado_entrega } : null;
  };
  const cancelado = (p: Pedido) => estadoDesdeFinanzas(p.estadoEntrega, p.etiquetas.join(",")) === "cancelado";
  const confirmado = (p: Pedido | null) => (p ? confirmadoAtc(p.etiquetas) && !cancelado(p) : null);

  const revisar = async (f: (typeof todas)[number]) => {
    const conv = Number(f.conversacion_id);
    r.revisados++;
    // Primero el pedido, que es solo la base: lo que no tiene pedido confirmado no hace gastar una lectura a iComfly.
    let telefono = f.telefono;
    let chat: Awaited<ReturnType<typeof leerChat>> | null = null;
    if (!normalizarTelefono(paisOp, telefono).valido) {
      chat = await leerChat(supabase, f.tienda_id, { conversacion: conv });
      if (!("error" in chat)) telefono = chat.telefonoContacto ?? null;
    }
    const pedido = await ultimoPedidoDe(f.tienda_id, telefono);
    const ok = confirmado(pedido);
    if (ok === null || !pedido) return void r.sinPedido++;
    const eraCancelado = cancelado(pedido);
    if (!ok && !eraCancelado) return void r.pedidoNoConfirmado++;
    // Con el pedido confirmado, se lee el chat en iComfly: cómo está la IA allá y qué falta por responder.
    chat ??= await leerChat(supabase, f.tienda_id, { conversacion: conv });
    if ("error" in chat) {
      r.revisados--;
      r.errores++;
      r.primerError ??= chat.error;
      return;
    }
    if (!chat.botPausado) {
      // La IA ya está activa en iComfly (alguien la prendió allá): se corrige lo que el sistema tenía anotado.
      r.yaActivos++;
      if (!soloVer) await supabase.from("tienda_chat_conversaciones").update({ bot_pausado: false, pausado_por: null, pausado_en: null }).eq("tienda_id", f.tienda_id).eq("conversacion_id", conv);
      return;
    }
    const ultimo = chat.mensajes.at(-1);
    const hace = ultimo?.vistoEn && !ultimo.aprox ? Date.now() - Date.parse(ultimo.vistoEn) : null;
    const d = decidirPrenderIA({
      pedidoConfirmado: ok,
      pedidoCancelado: eraCancelado,
      ultimoEsDelCliente: ultimo?.de === "cliente",
      // Todos los mensajes seguidos del cliente al final, no solo el último (una pregunta entre dos «gracias» sí pide respuesta).
      soloCortesia: ultimo?.de === "cliente" && soloCortesiaAlFinal(chat.mensajes),
      nuestroHaceMs: ultimo && ultimo.de !== "cliente" ? hace : null,
    });
    if (d === "mensaje_por_responder") r.conMensajePorResponder++;
    else if (d === "en_curso") r.conversacionEnCurso++;
    else if (d === "prender") {
      r.candidatos++;
      if (eraCancelado) r.conPedidoCancelado++;
      if (soloVer || r.detenido) return;
      const p = await pausarBot(supabase, f.tienda_id, null, conv, false, nombre);
      if (p.error) {
        r.errores++;
        r.primerError ??= p.error;
        if (limiteDeIcomfly(p.error)) r.detenido = true;
      } else r.prendidos++;
    }
  };
  for (let i = 0; i < lote.length && !r.detenido; i += A_LA_VEZ) await Promise.all(lote.slice(i, i + A_LA_VEZ).map((f) => revisar(f).catch((e) => void (r.errores++, (r.primerError ??= e instanceof Error ? e.message : "falló")))));
  if (r.detenido) r.siguiente = null;
  if (!soloVer && r.prendidos)
    await registrarAuditoria({ accion: "prender_ia_confirmados", entidad: "tiendas", entidadId: tiendaId ?? tiendas[0].id, detalle: `${r.prendidos} chats con pedido confirmado y sin mensaje por responder (lote desde ${desde})` });
  return r;
}
