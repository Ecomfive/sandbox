"use server";

import { claveLimite, DEMASIADAS_ACCIONES, limitar, LIMITES } from "@/lib/seguridad/limite";
import { after } from "next/server";
import { sinAccesoATiendas } from "@/lib/tienda/acceso";
import { registrarAuditoria } from "@/lib/auditoria";
import { requireAlgunModulo } from "@/lib/auth";
import { conTtl } from "@/lib/cache-ttl";
import { compartida } from "@/lib/compartir-lectura";
import { guardarEnLaBase, leerDeLaBase } from "@/lib/compartir-lectura-base";
import { getPaisActual } from "@/lib/pais";
import { nombreArchivoSeguro, rutaEnCarpeta } from "@/lib/seguridad/ruta-almacen";
import { createServiceClient } from "@/lib/supabase/server";
import { detectarArchivoWhatsapp, MAX_BYTES_ENVIO } from "@/lib/whatsapp/archivos";
import {
  esErrorDeVentana,
  esFallaPasajeraDeIcomfly,
  limiteDeIcomfly,
  mensajeDeVentanaCerrada,
  mensajesDeIcomfly,
  rellenarPlantilla,
  telefonoParaIcomfly,
  ventanaAbiertaPorHora,
  ventanaPorHora,
  yaSalioElMensaje,
  type MensajeChat,
} from "@/lib/tienda/chat-tienda";
import {
  enviarMedia,
  enviarPlantilla,
  enviarTexto,
  leerChat,
  marcarLeido,
  quitarRequerimientoHumano,
  alResponderEnIcomfly,
  notaInterna,
  pausarBot,
  pausarFlujos,
  plantillasAprobadas,
  puedePausarFlujos,
  SIN_MIGRACION_CHATS,
  type PlantillaChat,
} from "@/lib/tienda/chat-tienda-datos";
import { conexionesIcomfly, herramientaIcomfly } from "@/lib/tienda/icomfly";
import { pedidoParaChat } from "@/lib/tienda/orden-detalle";
import { decidirReintentoDelServidor, esErrorIncierto, type SalidaPendienteVista } from "@/lib/tienda/salida-servidor";
import { esOrigenDeMarca, textoDeOrigen, type OrigenDeMarca } from "@/lib/tienda/origen-marca";
import { adelantarSalida, cerrarSalida, guardarSalida, reintentarDebidas, salidasAbiertas, tiendaDeSalida, type TipoDeSalida } from "@/lib/tienda/salida-servidor-datos";
import { decidirMarcarLeido, llaveDeChat, telefonoCompleto, type ChatPorAtender } from "@/lib/tienda/por-atender";
import { pedidosDeLosChats } from "@/lib/tienda/chats-pedidos";
import { cargarTiendas } from "@/lib/tienda/datos";
import { fuenteFinanzas } from "@/lib/tienda/datos-finanzas";
import { cargarPorAtender } from "@/lib/tienda/por-atender-datos";
import { chatsQueNombran, descartarChats, restaurarChats } from "@/lib/tienda/chats-pedido";
import { estadoDeOtroChat, sinRepetirNumeros, type MarcaDeLectura } from "@/lib/tienda/otros-chats";

// Chat de WhatsApp del cliente con iComfly (13 nov 2026, prototipo aprobado): va en la ficha del pedido de tienda, sin apartado propio (pedido de Hernán).
// Leer pide el módulo Pedidos de tienda; escribir, poder modificarlo. El teléfono del cliente nunca llega del navegador: sale del pedido.
// Desde «Por atender» y «WhatsApp sin responder» se abre por la conversación de iComfly: pide Confirmación o Pedidos de tienda, la tienda tiene que ser de la persona y el teléfono sale de lo guardado o del propio conector.

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const MODULO = "tienda-pedidos";

/** A quién se le habla: el cliente de un pedido (su tienda y su teléfono) o una conversación de una tienda (desde «Por atender»). */
export type DestinoChat = { pedido: string } | { tienda: string; conversacion: number };

type Resuelto = { tiendaId: string; tiendaNombre: string; telefono: string | null; conversacion: number | null };

const esConversacion = (d: DestinoChat | null | undefined): d is { tienda: string; conversacion: number } => !!d && "conversacion" in d;
/** Cuánto se reutiliza la lista de chats sin responder de unas tiendas entre quienes la piden (segundos de diferencia como mucho con lo que dice iComfly). */
const VIGENCIA_PENDIENTES_MS = 4_000;
const MODULOS_DE_LISTAS = ["tienda-pedidos", "tienda-confirmacion"];
const modulosDe = (d: DestinoChat) => (esConversacion(d) ? MODULOS_DE_LISTAS : [MODULO]);
const deDonde = (d: DestinoChat) => (esConversacion(d) ? "desde la lista de chats" : "desde la ficha del pedido");

type ClienteBase = ReturnType<typeof createServiceClient>;

/**
 * Las tiendas de un país (id y nombre): casi nunca cambian, así que se guardan unos segundos. Antes, buscar la tienda era un viaje a la base en cada envío (23 dic 2026, pedido de Jhokser:
 * que el envío salga lo más rápido posible; medido en producción, ubicar el chat tardaba unos 650 ms).
 */
const tiendasDelPais = conTtl(60_000, (paisId: string) => paisId, async (paisId: string, supabase: ClienteBase) => {
  const { data, error } = await supabase.from("tiendas").select("id, nombre").eq("pais_id", paisId);
  if (error) throw new Error("No se pudieron leer las tiendas.");
  return (data ?? []).map((t) => ({ id: t.id as string, nombre: t.nombre as string }));
});

/** Si la tienda tiene iComfly conectado. Solo se guarda el «sí» (15 s): una tienda recién conectada se ve al instante y, si se desconecta, el envío falla igual en iComfly. */
const tiendaConectada = conTtl(
  15_000,
  (tiendaId: string) => tiendaId,
  async (tiendaId: string, supabase: ClienteBase) => !!(await conexionesIcomfly(supabase, [tiendaId]))?.get(tiendaId)?.conectado,
  { esValido: (conectada) => conectada },
);

async function resolver(
  destino: DestinoChat,
): Promise<
  | Resuelto
  | {
      estado: "sin_conexion" | "sin_telefono" | "no_existe";
      tiendaNombre?: string;
    }
> {
  const supabase = createServiceClient();
  const pais = await getPaisActual(supabase);
  if (esConversacion(destino)) {
    const conversacion = Number(destino.conversacion);
    if (!UUID.test(String(destino.tienda)) || !Number.isSafeInteger(conversacion) || conversacion <= 0) return { estado: "no_existe" };
    const t = (await tiendasDelPais(pais.id, supabase)).find((x) => x.id === destino.tienda);
    if (!t) return { estado: "no_existe" };
    // El acceso, la conexión y el teléfono guardado no dependen uno de otro: se piden a la vez.
    const [sinAcceso, conectada, { data: guardado }] = await Promise.all([
      sinAccesoATiendas(supabase, [t.id]),
      tiendaConectada(t.id, supabase),
      supabase.from("tienda_chat_conversaciones").select("telefono").eq("tienda_id", t.id).eq("conversacion_id", conversacion).maybeSingle(),
    ]);
    if (sinAcceso) return { estado: "no_existe" };
    if (!conectada) return { estado: "sin_conexion", tiendaNombre: t.nombre };
    return { tiendaId: t.id, tiendaNombre: t.nombre, telefono: telefonoCompleto((guardado?.telefono as string | null) ?? null, pais.codigo), conversacion };
  }
  if (!UUID.test(String(destino?.pedido))) return { estado: "no_existe" };
  // Solo la tienda y el teléfono, no la ficha entera (3 dic 2026: el chat se sentía lento).
  const [orden, tiendas] = await Promise.all([pedidoParaChat(supabase, destino.pedido, pais.id), tiendasDelPais(pais.id, supabase)]);
  if (!orden) return { estado: "no_existe" };
  const buscada = orden.tienda.toLowerCase();
  const t = tiendas.find((x) => x.nombre.toLowerCase() === buscada);
  if (!t) return { estado: "sin_conexion", tiendaNombre: orden.tienda };
  if (!(await tiendaConectada(t.id, supabase))) return { estado: "sin_conexion", tiendaNombre: t.nombre };
  const telefono = telefonoParaIcomfly(
    orden.telefono,
    pais.codigo,
  );
  if (!telefono)
    return { estado: "sin_telefono", tiendaNombre: t.nombre as string };
  return {
    tiendaId: t.id as string,
    tiendaNombre: t.nombre as string,
    telefono,
    conversacion: null,
  };
}

/** A quién preguntar por el chat: la conversación si se abrió por ella; si no, el teléfono del pedido. */
const quienDe = (r: Resuelto) => (r.conversacion !== null ? { conversacion: r.conversacion } : (r.telefono as string));

/** El teléfono para escribir: el que ya se sabe o, en una conversación, el que dé el conector (si no viene oculto). */
async function telefonoPara(supabase: ReturnType<typeof createServiceClient>, r: Resuelto): Promise<string | null> {
  if (r.telefono || r.conversacion === null) return r.telefono;
  const c = await leerChat(supabase, r.tiendaId, { conversacion: r.conversacion });
  return "error" in c ? null : telefonoCompleto(c.telefonoContacto, (await getPaisActual(supabase)).codigo);
}

export interface EstadoChat {
  estado: "ok" | "sin_conexion" | "sin_telefono" | "no_existe" | "error";
  tiendaNombre: string | null;
  conversacionId: number | null;
  mensajes: MensajeChat[];
  botPausado: boolean;
  pausadoPor: string | null;
  /** Los flujos (mensajes programados y plantillas automáticas) de este chat están en pausa. */
  flujosPausados: boolean;
  /** El conector de la tienda deja pausar los flujos de un chat. */
  flujosDisponibles: boolean;
  /** Se puede escribir (hay teléfono a quién mandar). */
  puedeEnviar: boolean;
  /** El cliente escribió de último y nadie lo ha marcado como leído. */
  porResponder?: boolean;
  /** Alguien lo dejó a propósito como «no leído»: no se vuelve a marcar leído solo (16 dic 2026). */
  dejadoNoLeido?: boolean;
  error?: string;
}

const vacio = (
  estado: EstadoChat["estado"],
  tiendaNombre: string | null = null,
  error?: string,
): EstadoChat => ({
  estado,
  tiendaNombre,
  conversacionId: null,
  mensajes: [],
  botPausado: false,
  pausadoPor: null,
  flujosPausados: false,
  flujosDisponibles: false,
  puedeEnviar: false,
  ...(error ? { error } : {}),
});

/**
 * El chat (se pide al abrir y cada pocos segundos mientras está abierto). Abrirlo no lo da por leído (3 dic 2026): sigue contando como sin responder hasta
 * que se le conteste o alguien pulse «Marcar como leído».
 */
export async function leerChatTienda(destino: DestinoChat): Promise<EstadoChat> {
  await requireAlgunModulo(modulosDe(destino));
  const r = await resolver(destino);
  if ("estado" in r) return vacio(r.estado, r.tiendaNombre ?? null);
  const supabase = createServiceClient();
  // Lo que se puede hacer con los flujos se pregunta a la vez que la conversación (7 dic 2026: iba después y alargaba la apertura del chat).
  const [c, flujosDisponibles] = await Promise.all([leerChat(supabase, r.tiendaId, quienDe(r)), puedePausarFlujos(supabase, r.tiendaId).catch(() => false)]);
  if ("error" in c)
    return vacio(
      "error",
      r.tiendaNombre,
      /tienda_chat|schema cache/i.test(c.error) ? SIN_MIGRACION_CHATS : c.error,
    );
  // ¿El último mensaje es del cliente y nadie lo marcó leído, o alguien lo dejó como no leído? (sin las migraciones 0385 y 0386, nadie ha marcado nada).
  const conversacion = c.mensajes.filter((m) => !/note|nota/i.test(m.tipo));
  const ultimo = conversacion.at(-1);
  let porResponder = ultimo?.de === "cliente";
  let noLeidoPor: string | null = null;
  if (c.conversacionId !== null) {
    // Una sola consulta para las dos marcas (5 dic 2026: antes eran dos, una tras otra).
    const { data } = await supabase.from("tienda_chat_conversaciones").select("atendido_mensaje, atendido_en, no_leido_en, no_leido_por").eq("tienda_id", r.tiendaId).eq("conversacion_id", c.conversacionId).maybeSingle();
    // Marcado leído desde la lista: mientras no se sabe cuál era el último mensaje (se completa por detrás), cuenta como atendido.
    if (porResponder) porResponder = data?.atendido_mensaje != null ? Number(data.atendido_mensaje) < ultimo!.id : !data?.atendido_en;
    if (data?.no_leido_en) noLeidoPor = (data.no_leido_por as string | null) ?? "Alguien";
  }
  return {
    estado: "ok",
    tiendaNombre: r.tiendaNombre,
    conversacionId: c.conversacionId,
    mensajes: c.mensajes,
    botPausado: c.botPausado,
    pausadoPor: c.pausadoPor,
    flujosPausados: c.flujosPausados,
    flujosDisponibles,
    puedeEnviar: !!(r.telefono ?? (r.conversacion !== null ? telefonoCompleto(c.telefonoContacto, (await getPaisActual(supabase)).codigo) : null)),
    porResponder: porResponder || noLeidoPor !== null,
    dejadoNoLeido: noLeidoPor !== null,
  };
}

/**
 * «Marcar como leído» y «Marcar como no leído», desde el chat o desde las listas. Leído: sale de «sin responder» hasta que el cliente vuelva a escribir. No
 * leído: vuelve a la lista aunque ya se le haya contestado, hasta que se marque leído o se le escriba. Queda a nombre de quien lo pulsó.
 */
/**
 * Marca el chat como leído o no leído. Desde el 5 dic 2026 (las asesoras: «cuando le doy que ya lo leí, dura mucho») no le vuelve a pedir la
 * conversación entera a iComfly para eso: la conversación ya se sabe (la lista la trae, o se busca guardada por el teléfono) y el último mensaje lo
 * manda el chat abierto (`ultimoId`). Lo que falta (el último mensaje cuando se marca desde la lista, el aviso a iComfly) se hace por detrás.
 */
export async function marcarChatTienda(destino: DestinoChat, leido: boolean, nombreContacto?: string | null, ultimoId?: number | null, desde?: OrigenDeMarca): Promise<{ error?: string }> {
  const usuario = await requireAlgunModulo(MODULOS_DE_LISTAS, true);
  const d = await resolver(destino);
  if ("estado" in d) return { error: d.estado === "sin_telefono" ? "El pedido no tiene un teléfono válido." : "La tienda no está conectada a iComfly." };
  const supabase = createServiceClient();
  // La conversación: la de la lista o, desde un pedido, la guardada para su teléfono. Solo si no se sabe, se le pregunta a iComfly.
  let conversacionId: number | null = d.conversacion;
  if (conversacionId === null && d.telefono) {
    const { data: g } = await supabase.from("tienda_chat_conversaciones").select("conversacion_id").eq("tienda_id", d.tiendaId).eq("telefono", d.telefono).order("actualizado_en", { ascending: false }).limit(1).maybeSingle();
    if (g?.conversacion_id) conversacionId = Number(g.conversacion_id);
  }
  let ultimoConocido = typeof ultimoId === "number" && Number.isSafeInteger(ultimoId) && ultimoId > 0 ? ultimoId : null;
  if (conversacionId === null) {
    const leidoAhora = await leerChat(supabase, d.tiendaId, quienDe(d));
    if ("error" in leidoAhora) return { error: leidoAhora.error };
    conversacionId = leidoAhora.conversacionId;
    ultimoConocido = ultimoConocido ?? leidoAhora.mensajes.at(-1)?.id ?? null;
  }
  if (conversacionId === null) return { error: "El cliente todavía no tiene conversación." };
  const c = { conversacionId };
  const quien = usuario.nombre || usuario.email;
  const ahora = new Date().toISOString();
  const { error } = await supabase.from("tienda_chat_conversaciones").upsert(
    {
      tienda_id: d.tiendaId,
      conversacion_id: c.conversacionId,
      atendido_en: leido ? ahora : null,
      atendido_por: leido ? quien : null,
      atendido_mensaje: leido ? ultimoConocido : null,
      ...(d.telefono ? { telefono: d.telefono } : {}),
    },
    { onConflict: "tienda_id,conversacion_id" },
  );
  if (error) return { error: /atendido|schema cache/i.test(error.message) ? "Falta correr la migración 0385 (marcar como leído) en Supabase." : "No se pudo guardar." };
  // Aparte: sin la migración 0386, marcar como leído sigue funcionando.
  const nombre = String(nombreContacto ?? "").trim().slice(0, 80);
  const { error: eN } = await supabase
    .from("tienda_chat_conversaciones")
    .update({ no_leido_en: leido === true ? null : ahora, no_leido_por: leido ? null : quien, ...(nombre ? { no_leido_nombre: nombre } : {}) })
    .eq("tienda_id", d.tiendaId)
    .eq("conversacion_id", c.conversacionId);
  if (eN && !leido) return { error: /no_leido|schema cache/i.test(eN.message) ? "Falta correr la migración 0386 (marcar como no leído) en Supabase." : "No se pudo guardar." };
  // Desde dónde se marcó (31 dic 2026): aparte, para que sin la migración 1269 marcar siga funcionando igual.
  const origen = esOrigenDeMarca(desde) ? desde : null;
  if (origen) {
    await supabase
      .from("tienda_chat_conversaciones")
      .update(leido ? { atendido_desde: origen, no_leido_desde: null } : { no_leido_desde: origen, atendido_desde: null })
      .eq("tienda_id", d.tiendaId)
      .eq("conversacion_id", c.conversacionId)
      .then(undefined, () => undefined);
  }
  await registrarAuditoria({
    accion: leido ? "chat_tienda_leido" : "chat_tienda_no_leido",
    entidad: "tiendas",
    entidadId: d.tiendaId,
    detalle: `${d.tiendaNombre}: marcó como ${leido ? "leído" : "no leído"} un chat de WhatsApp ${deDonde(destino)}${origen ? ` · ${textoDeOrigen(origen)}` : ""}`,
  });
  // Por detrás, sin hacer esperar a la asesora: el aviso a iComfly y, si se marcó desde la lista, cuál era el último mensaje (para que un mensaje nuevo
  // del cliente lo vuelva a poner «sin responder»).
  const tiendaId = d.tiendaId;
  const conv = c.conversacionId;
  after(async () => {
    const sb = createServiceClient();
    await marcarLeido(sb, tiendaId, conv, leido).catch(() => undefined);
    // Revisado en el sistema = ya no pide a una persona en iComfly (26 dic 2026).
    if (leido) await quitarRequerimientoHumano(sb, tiendaId, conv);
    if (leido && ultimoConocido === null) {
      const leidoDespues = await leerChat(sb, tiendaId, { conversacion: conv }).catch(() => null);
      const ultimo = leidoDespues && !("error" in leidoDespues) ? (leidoDespues.mensajes.at(-1)?.id ?? null) : null;
      if (ultimo !== null) await sb.from("tienda_chat_conversaciones").update({ atendido_mensaje: ultimo }).eq("tienda_id", tiendaId).eq("conversacion_id", conv).is("atendido_mensaje", null).not("atendido_en", "is", null);
    }
  });
  return {};
}

export interface ResultadoMarcarLeidos {
  marcados: number;
  /** Tienen un mensaje del cliente que merece respuesta (o una respuesta nuestra que no llegó): se dejan a una persona. */
  piden_persona: number;
  /** Los atendió solo el bot: se dejan sin leer para que alguien compruebe lo que el bot dijo (28 dic 2026). */
  solo_bot: number;
  errores: number;
  primerError: string | null;
  /** iComfly puso su límite de seguridad: se detuvo y lo que falte se hace después. */
  detenido: boolean;
}

/** Cuántos chats se revisan por llamada (cada uno es una lectura a iComfly) y cuántos a la vez. */
const MAX_MARCAR_LOTE = 10;
const MARCAR_A_LA_VEZ = 3;

/**
 * Marca como leídos de una vez los chats de la lista que ya no esperan a una persona (28 dic 2026, pedido de Jhokser: en Kenku había decenas «sin responder» que eran un «Ok» o un «Gracias»).
 * De cada chat se vuelve a leer la conversación en iComfly y solo se marca el que `decidirMarcarLeido` da por atendido **por una persona**: su último mensaje es de una persona del equipo y llegó, o lo
 * último del cliente es cortesía y antes le respondió una persona. Lo que solo atendió el bot queda sin leer (28 dic 2026: a veces el bot dice que una modificación ya quedó lista y no lo está). Lo que tenga una
 * pregunta, un dato, una foto, un audio o una respuesta que no llegó también se deja como está. Cada chat pasa por `marcarChatTienda`, que revisa tienda y permisos.
 */
export async function marcarLeidosYaAtendidos(destinos: { tienda: string; conversacion: number }[]): Promise<ResultadoMarcarLeidos | { error: string }> {
  await requireAlgunModulo(MODULOS_DE_LISTAS, true);
  if (!Array.isArray(destinos) || destinos.length === 0 || destinos.length > MAX_MARCAR_LOTE) return { error: `Se marcan hasta ${MAX_MARCAR_LOTE} chats por vez.` };
  const validos = destinos.filter((d) => d && UUID.test(String(d.tienda)) && Number.isSafeInteger(Number(d.conversacion)) && Number(d.conversacion) > 0).map((d) => ({ tienda: String(d.tienda), conversacion: Number(d.conversacion) }));
  const supabase = createServiceClient();
  const r: ResultadoMarcarLeidos = { marcados: 0, piden_persona: 0, solo_bot: 0, errores: 0, primerError: null, detenido: false };
  const uno = async (d: (typeof validos)[number]) => {
    const chat = await leerChat(supabase, d.tienda, { conversacion: d.conversacion });
    if ("error" in chat) {
      r.errores++;
      r.primerError ??= chat.error;
      if (limiteDeIcomfly(chat.error)) r.detenido = true;
      return;
    }
    const decision = decidirMarcarLeido(chat.mensajes);
    if (decision === "pide_persona") return void r.piden_persona++;
    if (decision === "solo_bot") return void r.solo_bot++;
    if (decision === "sin_mensajes") return;
    const m = await marcarChatTienda({ tienda: d.tienda, conversacion: d.conversacion }, true, null, chat.mensajes.at(-1)?.id ?? null, "masivo");
    if (m.error) {
      r.errores++;
      r.primerError ??= m.error;
    } else r.marcados++;
  };
  for (let i = 0; i < validos.length && !r.detenido; i += MARCAR_A_LA_VEZ) await Promise.all(validos.slice(i, i + MARCAR_A_LA_VEZ).map((d) => uno(d).catch((e) => void (r.errores++, (r.primerError ??= e instanceof Error ? e.message : "falló")))));
  return r;
}

/** Al escribirle desde el sistema, el chat deja de estar como no leído (sin la migración 0386 no hay nada que quitar). */
async function yaNoEstaSinLeer(supabase: ReturnType<typeof createServiceClient>, d: Resuelto & { telefono: string }) {
  const base = supabase.from("tienda_chat_conversaciones").update({ no_leido_en: null, no_leido_por: null }).eq("tienda_id", d.tiendaId);
  await (d.conversacion !== null ? base.eq("conversacion_id", d.conversacion) : base.eq("telefono", d.telefono));
}

/** La conversación de iComfly a la que se acaba de escribir: la del destino o, si no se sabe, la guardada para ese teléfono. */
async function conversacionDeEnvio(supabase: ReturnType<typeof createServiceClient>, d: Resuelto & { telefono: string }): Promise<number | null> {
  if (d.conversacion !== null) return d.conversacion;
  const { data } = await supabase.from("tienda_chat_conversaciones").select("conversacion_id").eq("tienda_id", d.tiendaId).eq("telefono", d.telefono).order("actualizado_en", { ascending: false }).limit(1).maybeSingle();
  return data?.conversacion_id ? Number(data.conversacion_id) : null;
}

/** Resuelve el destino para escribirle: hace falta su teléfono. */
async function paraEscribir(
  destino: DestinoChat,
): Promise<(Resuelto & { telefono: string }) | { error: string }> {
  const r = await resolver(destino);
  if ("estado" in r)
    return {
      error:
        r.estado === "sin_conexion"
          ? "La tienda no está conectada a iComfly."
          : r.estado === "sin_telefono"
            ? "El pedido no tiene un teléfono válido."
            : "No se encontró.",
    };
  const telefono = await telefonoPara(createServiceClient(), r);
  if (!telefono) return { error: "iComfly no entrega el número de este chat: respóndelo en iComfly." };
  return { ...r, telefono };
}

const dormir = (ms: number) => new Promise<void>((seguir) => setTimeout(seguir, ms));

/**
 * Manda con los reintentos que no arriesgan mandar dos veces (23 dic 2026, aviso de Jhokser: «lo que más tarda es el envío de los mensajes»). Dos casos:
 *  - iComfly dice que pasaron 24 h pero el cliente escribió hace menos (hora exacta): el rechazo es pasajero, se reintenta hasta dos veces (1,5 y 3 s).
 *  - iComfly falla por lento o caído (502 a 504, sin respuesta): antes de reintentar se lee la conversación; si el texto ya salió, no se manda otra vez. Solo para texto (`texto`): de un archivo
 *    no se puede comprobar que salió.
 * Un límite de seguridad de iComfly no se reintenta a ciegas. `abierta` dice que la ventana estaba abierta por la hora del cliente.
 */
async function enviarConReintentos(
  supabase: ReturnType<typeof createServiceClient>,
  d: Resuelto & { telefono: string },
  mandar: () => Promise<{ error?: string }>,
  texto?: string,
): Promise<{ r: { error?: string }; abierta: boolean; ventana: "abierta" | "cerrada" | "sin_hora" }> {
  const inicio = Date.now();
  let r = await mandar();
  let abierta = false;
  let ventana: "abierta" | "cerrada" | "sin_hora" = "sin_hora";
  if (r.error && esErrorDeVentana(r.error) && !limiteDeIcomfly(r.error)) {
    const chat = await leerChat(supabase, d.tiendaId, d.telefono);
    abierta = !("error" in chat) && ventanaAbiertaPorHora(chat.mensajes, Date.now());
    ventana = "error" in chat ? "sin_hora" : ventanaPorHora(chat.mensajes, Date.now());
    for (const pausa of abierta ? [1500, 3000] : []) {
      await dormir(pausa);
      r = await mandar();
      if (!r.error || !esErrorDeVentana(r.error) || limiteDeIcomfly(r.error)) break;
    }
  } else if (r.error && texto && esFallaPasajeraDeIcomfly(r.error)) {
    const chat = await leerChat(supabase, d.tiendaId, d.telefono);
    if (!("error" in chat) && yaSalioElMensaje(chat.mensajes, texto, inicio - 5_000)) return { r: {}, abierta, ventana };
    // Con tiempo de sobra (una falla rápida, no una espera de 25 s) se vuelve a mandar una vez.
    if (Date.now() - inicio < 40_000) {
      await dormir(1500);
      r = await mandar();
    }
  }
  return { r, abierta, ventana };
}

/** La clave que manda el navegador para reconocer un envío (un uuid): solo letras, números, guiones. */
const claveDeEnvioValida = (c: unknown): string | null => (typeof c === "string" && /^[A-Za-z0-9_-]{8,80}$/.test(c) ? c : null);

/**
 * Un envío que no salió queda guardado para que el servidor lo siga reintentando solo, aunque la persona cierre la página (31 dic 2026, pedido de Jhokser). Corre después de responder y nunca
 * hace fallar el envío: sin la migración 1268 simplemente no se guarda.
 */
function guardarParaReintento(
  supabase: ReturnType<typeof createServiceClient>,
  d: Resuelto & { telefono: string },
  destino: DestinoChat,
  usuario: { id: string; nombre: string | null; email: string },
  texto: string,
  clave: string,
  error: string,
  deVentana: boolean,
): void {
  const ahora = Date.now();
  const dec = decidirReintentoDelServidor(error, deVentana, 0, ahora, ahora);
  const guardar = () =>
    guardarSalida(supabase, {
      clave,
      tiendaId: d.tiendaId,
      pedidoId: "pedido" in destino ? destino.pedido : null,
      conversacion: esConversacion(destino) ? destino.conversacion : null,
      telefono: d.telefono,
      texto,
      cliente: null,
      usuarioId: usuario.id,
      usuarioNombre: usuario.nombre || usuario.email,
      estado: dec.accion === "fallar" ? "fallido" : "pendiente",
      error: dec.accion === "fallar" ? dec.motivo : error,
      enSegundos: dec.accion === "reintentar" ? dec.enSegundos : 0,
    });
  try {
    after(() => void guardar().catch(() => undefined));
  } catch {
    void guardar().catch(() => undefined);
  }
}

/**
 * Guarda un archivo o una plantilla que no salió para que el servidor lo siga reintentando (31 dic 2026, pedido de Jhokser). A diferencia del texto, se espera a que quede guardado: un
 * archivo guardado se queda en el almacén y uno que no se pudo guardar se borra. Devuelve si quedó guardado; nunca lanza.
 */
async function guardarOtroParaReintento(
  supabase: ReturnType<typeof createServiceClient>,
  d: Resuelto & { telefono: string },
  destino: DestinoChat,
  usuario: { id: string; nombre: string | null; email: string },
  e: { clave: string; tipo: Exclude<TipoDeSalida, "texto">; texto: string; error: string; deVentana: boolean; ruta?: string; nombreArchivo?: string; plantilla?: { nombre: string; idioma: string; valores: string[] } },
): Promise<boolean> {
  const ahora = Date.now();
  const dec = decidirReintentoDelServidor(e.error, e.deVentana, 0, ahora, ahora);
  return guardarSalida(supabase, {
    clave: e.clave,
    tiendaId: d.tiendaId,
    pedidoId: "pedido" in destino ? destino.pedido : null,
    conversacion: esConversacion(destino) ? destino.conversacion : null,
    telefono: d.telefono,
    texto: e.texto.slice(0, 4000),
    cliente: null,
    usuarioId: usuario.id,
    usuarioNombre: usuario.nombre || usuario.email,
    estado: dec.accion === "fallar" ? "fallido" : "pendiente",
    error: dec.accion === "fallar" ? dec.motivo : e.error,
    enSegundos: dec.accion === "reintentar" ? dec.enSegundos : 0,
    tipo: e.tipo,
    ruta: e.ruta ?? null,
    nombreArchivo: e.nombreArchivo ?? null,
    plantilla: e.plantilla ?? null,
    incierto: esErrorIncierto(e.error),
  }).catch(() => false);
}

export async function enviarTextoChat(
  destino: DestinoChat,
  texto: string,
  claveDeEnvio?: string,
): Promise<{ error?: string; necesitaPlantilla?: boolean; detalle?: string; tiempos?: TiemposEnvio }> {
  const t0 = Date.now();
  // El permiso y ubicar el chat no dependen uno del otro: se piden a la vez (23 dic 2026). Si no hay permiso, lanza antes de usar nada de lo ubicado.
  let permisoMs = 0;
  let destinoMs = 0;
  const [usuario, d] = await Promise.all([
    requireAlgunModulo(modulosDe(destino), true).then((u) => {
      permisoMs = Date.now() - t0;
      return u;
    }),
    paraEscribir(destino).then((x) => {
      destinoMs = Date.now() - t0;
      return x;
    }),
  ]);
  const limpio = String(texto ?? "").trim();
  if (!limpio) return { error: "Escribe el mensaje." };
  if (limpio.length > 4000)
    return {
      error: "El mensaje es demasiado largo (máximo 4,000 caracteres).",
    };
  if ("error" in d) return d;
  const tResuelto = Date.now();
  const nombre = usuario.nombre || usuario.email;
  const supabase = createServiceClient();
  const mandar = () => enviarTexto(supabase, d.tiendaId, d.telefono, limpio, { id: usuario.id, nombre });
  const { r, abierta, ventana } = await enviarConReintentos(supabase, d, mandar, limpio);
  const tiempos: TiemposEnvio = { permisoMs, destinoMs, envioMs: Date.now() - tResuelto, totalMs: Date.now() - t0 };
  const envio = claveDeEnvioValida(claveDeEnvio);
  if (r.error) {
    const deVentana = esErrorDeVentana(r.error);
    if (envio) guardarParaReintento(supabase, d, destino, usuario, limpio, envio, r.error, deVentana);
    // Si tras el reintento iComfly sigue lento o caído, el aviso lo dice sin prometer que se vuelve a intentar solo (ya se intentó).
    if (esFallaPasajeraDeIcomfly(r.error))
      return { error: "iComfly no respondió a tiempo: el mensaje no salió. Vuelve a intentarlo en un momento.", detalle: r.error };
    // Con la ventana abierta no es verdad que hayan pasado 24 horas: se dice que iComfly lo rechazó y se deja lo que respondió.
    if (deVentana && abierta)
      return {
        error: "iComfly no dejó enviar el mensaje aunque la ventana de 24 h está abierta. Vuelve a intentarlo en un momento.",
        detalle: r.error,
        tiempos,
      };
    return {
      error: deVentana ? mensajeDeVentanaCerrada(ventana) : r.error,
      necesitaPlantilla: deVentana,
      ...(deVentana ? { detalle: r.error } : {}),
    };
  }
  // Lo que sigue (quitar el «no leído» y la auditoría) no hace esperar a la asesora (23 dic 2026): corre cuando la respuesta ya salió.
  after(async () => {
    await Promise.all([
      yaNoEstaSinLeer(supabase, d).catch(() => undefined),
      // Si antes había quedado guardado para reintentarse (un intento anterior falló), ya salió.
      envio ? cerrarSalida(supabase, envio, "enviado").catch(() => undefined) : undefined,
      conversacionDeEnvio(supabase, d).then((c) => alResponderEnIcomfly(supabase, d.tiendaId, c)).catch(() => undefined),
      registrarAuditoria({ accion: "chat_tienda_mensaje", entidad: "tiendas", entidadId: d.tiendaId, detalle: `${d.tiendaNombre}: mensaje por WhatsApp (iComfly) ${deDonde(destino)}` }).catch(() => undefined),
    ]);
  });
  console.info(`[envio] texto ${d.tiendaNombre}: total ${tiempos.totalMs} ms (permiso ${tiempos.permisoMs}, destino ${tiempos.destinoMs}, envío ${tiempos.envioMs})`);
  return { tiempos };
}

/** Cuánto tardó cada parte de un envío, en milisegundos (23 dic 2026: para ver dónde se va el tiempo). */
export interface TiemposEnvio {
  permisoMs: number;
  destinoMs: number;
  envioMs: number;
  totalMs: number;
}

const BUCKET_ADJUNTOS = "whatsapp-importados";
const MAX_PIE_MEDIA = 1024;
const SEGUNDOS_URL_MEDIA = 3600;

/**
 * Primer paso para mandar una imagen, video, audio o documento en el chat de tienda:
 * entrega una URL firmada de subida directa a Storage (evita el límite de cuerpo de las Server Actions).
 */
export async function prepararAdjuntoChat(
  destino: DestinoChat,
  nombre: string,
  tamano: number,
): Promise<{ ruta: string; token: string } | { error: string }> {
  await requireAlgunModulo(modulosDe(destino), true);
  if (!Number.isFinite(tamano) || tamano <= 0) return { error: "El archivo está vacío." };
  if (tamano > MAX_BYTES_ENVIO) {
    return { error: `El archivo pesa más de ${MAX_BYTES_ENVIO / 1024 / 1024} MB.` };
  }
  const d = await paraEscribir(destino);
  if ("error" in d) return d;
  const supabase = createServiceClient();
  const ruta = `tienda-chat/${d.tiendaId}/${crypto.randomUUID()}-${nombreArchivoSeguro(nombre)}`;
  const pedir = () => supabase.storage.from(BUCKET_ADJUNTOS).createSignedUploadUrl(ruta);
  let { data, error } = await pedir();
  if (error) {
    await supabase.storage.createBucket(BUCKET_ADJUNTOS, {
      public: false,
      fileSizeLimit: 25 * 1024 * 1024,
    });
    ({ data, error } = await pedir());
  }
  if (error || !data) {
    return { error: "No se pudo preparar la subida del archivo." };
  }
  return { ruta, token: data.token };
}

/**
 * Segundo paso: valida el contenido real del archivo subido, genera un enlace firmado temporal
 * para que iComfly lo descargue y lo envía por WhatsApp al cliente.
 */
export async function enviarAdjuntoChat(
  destino: DestinoChat,
  ruta: string,
  nombre: string,
  pie: string,
  claveDeEnvio?: string,
): Promise<{ error?: string; necesitaPlantilla?: boolean; detalle?: string }> {
  const [usuario, d] = await Promise.all([requireAlgunModulo(modulosDe(destino), true), paraEscribir(destino)]);
  if ("error" in d) return d;
  const carpeta = `tienda-chat/${d.tiendaId}/`;
  if (!rutaEnCarpeta(ruta, carpeta)) return { error: "Archivo no válido." };
  const supabase = createServiceClient();
  const quitar = () => supabase.storage.from(BUCKET_ADJUNTOS).remove([ruta]).catch(() => undefined);

  const { data: archivo, error: errorBajada } = await supabase.storage
    .from(BUCKET_ADJUNTOS)
    .download(ruta);
  if (errorBajada || !archivo) return { error: "El archivo no llegó. Inténtalo de nuevo." };
  if (archivo.size > MAX_BYTES_ENVIO) {
    await quitar();
    return { error: `El archivo pesa más de ${MAX_BYTES_ENVIO / 1024 / 1024} MB.` };
  }
  const bytes = new Uint8Array(await archivo.arrayBuffer());
  const nombreMostrado =
    String(nombre ?? "")
      .replace(/[\\/\u0000-\u001f]/g, "")
      .trim()
      .slice(-120) || "archivo";
  const clase = detectarArchivoWhatsapp(bytes, nombreMostrado);
  if ("error" in clase) {
    await quitar();
    return { error: clase.error };
  }
  const { data: firmada, error: errorUrl } = await supabase.storage
    .from(BUCKET_ADJUNTOS)
    .createSignedUrl(ruta, SEGUNDOS_URL_MEDIA);
  if (errorUrl || !firmada?.signedUrl) {
    await quitar();
    return { error: "No se pudo generar el enlace temporal para enviar el archivo." };
  }

  const textoPie = String(pie ?? "").trim().slice(0, MAX_PIE_MEDIA);
  const autor = usuario.nombre || usuario.email;
  // Igual que el texto (23 dic 2026): con la ventana abierta, un rechazo de ventana se reintenta. El archivo se borra del almacén solo al final.
  const { r, abierta, ventana } = await enviarConReintentos(supabase, d, () =>
    enviarMedia(
      supabase,
      d.tiendaId,
      d.telefono,
      {
        url: firmada.signedUrl,
        tipo: clase.tipo,
        mime: clase.mime,
        nombre: nombreMostrado,
        pie: textoPie,
      },
      { id: usuario.id, nombre: autor },
    ),
  );
  const envio = claveDeEnvioValida(claveDeEnvio);
  if (r.error) {
    const deVentana = esErrorDeVentana(r.error);
    // Con una clave, el servidor se queda con el archivo y lo sigue reintentando; si no se pudo guardar (o ya estaba guardado de un intento anterior), este se borra como siempre.
    const guardado = envio ? await guardarOtroParaReintento(supabase, d, destino, usuario, { clave: envio, tipo: "archivo", texto: textoPie, error: r.error, deVentana, ruta, nombreArchivo: nombreMostrado }) : false;
    if (!guardado) await quitar();
    if (deVentana && abierta)
      return { error: "iComfly no dejó enviar el archivo aunque la ventana de 24 h está abierta. Vuelve a intentarlo en un momento.", detalle: r.error };
    return {
      error: deVentana ? mensajeDeVentanaCerrada(ventana) : r.error,
      necesitaPlantilla: deVentana,
      ...(deVentana ? { detalle: r.error } : {}),
    };
  }
  // Quitar el «no leído» y la auditoría no hacen esperar a la asesora (23 dic 2026): corren cuando la respuesta ya salió.
  after(async () => {
    await Promise.all([
      yaNoEstaSinLeer(supabase, d).catch(() => undefined),
      conversacionDeEnvio(supabase, d).then((c) => alResponderEnIcomfly(supabase, d.tiendaId, c)).catch(() => undefined),
      envio ? cerrarSalida(supabase, envio, "enviado").catch(() => undefined) : undefined,
      registrarAuditoria({ accion: "chat_tienda_media", entidad: "tiendas", entidadId: d.tiendaId, detalle: `${d.tiendaNombre}: envió ${clase.tipo} por WhatsApp (iComfly) ${deDonde(destino)}` }).catch(() => undefined),
    ]);
  });
  return {};
}

export async function plantillasChat(
  destino: DestinoChat,
  forzar = false,
): Promise<{ plantillas: PlantillaChat[] } | { error: string }> {
  await requireAlgunModulo(modulosDe(destino));
  const r = await resolver(destino);
  if ("estado" in r) return { error: "La tienda no está conectada a iComfly." };
  const p = await plantillasAprobadas(createServiceClient(), r.tiendaId, forzar);
  return Array.isArray(p) ? { plantillas: p } : p;
}

async function validarYEnviarPlantilla(
  supabase: ReturnType<typeof createServiceClient>,
  tiendaId: string,
  telefono: string,
  plantilla: { nombre: string; idioma: string; valores: string[] },
  persona: { id: string; nombre: string },
): Promise<{ nombre: string } | { error: string; deIcomfly?: { texto: string; valores: string[] } }> {
  const lista = await plantillasAprobadas(supabase, tiendaId);
  if (!Array.isArray(lista)) return lista;
  const p = lista.find(
    (x) => x.nombre === plantilla.nombre && x.idioma === plantilla.idioma,
  );
  if (!p) return { error: "Esa plantilla no está aprobada en la tienda." };
  const valores = (Array.isArray(plantilla.valores) ? plantilla.valores : [])
    .slice(0, p.variables.length)
    .map((v) =>
      String(v ?? "")
        .trim()
        .slice(0, 1000),
    );
  if (valores.length < p.variables.length || valores.some((v) => !v))
    return { error: "Completa todas las variables de la plantilla." };
  const r = await enviarPlantilla(
    supabase,
    tiendaId,
    telefono,
    { nombre: p.nombre, idioma: p.idioma, valores, cuerpo: p.cuerpo },
    persona,
  );
  // Solo un fallo al mandarla a iComfly se puede reintentar; una plantilla mal armada no.
  if (r.error) return { error: r.error, deIcomfly: { texto: rellenarPlantilla(p.cuerpo, valores), valores } };
  return { nombre: p.nombre };
}

export async function enviarPlantillaChat(
  destino: DestinoChat,
  plantilla: { nombre: string; idioma: string; valores: string[] },
  claveDeEnvio?: string,
): Promise<{ error?: string }> {
  const [usuario, d] = await Promise.all([requireAlgunModulo(modulosDe(destino), true), paraEscribir(destino)]);
  if ("error" in d) return d;
  const supabase = createServiceClient();
  const res = await validarYEnviarPlantilla(supabase, d.tiendaId, d.telefono, plantilla, {
    id: usuario.id,
    nombre: usuario.nombre || usuario.email,
  });
  const envio = claveDeEnvioValida(claveDeEnvio);
  if ("error" in res) {
    if (envio && res.deIcomfly) await guardarOtroParaReintento(supabase, d, destino, usuario, { clave: envio, tipo: "plantilla", texto: res.deIcomfly.texto, error: res.error, deVentana: esErrorDeVentana(res.error), plantilla: { nombre: plantilla.nombre, idioma: plantilla.idioma, valores: res.deIcomfly.valores } });
    return { error: res.error };
  }
  after(async () => {
    await Promise.all([
      envio ? cerrarSalida(supabase, envio, "enviado").catch(() => undefined) : undefined,
      yaNoEstaSinLeer(supabase, d).catch(() => undefined),
      conversacionDeEnvio(supabase, d).then((c) => alResponderEnIcomfly(supabase, d.tiendaId, c)).catch(() => undefined),
      registrarAuditoria({ accion: "chat_tienda_plantilla", entidad: "tiendas", entidadId: d.tiendaId, detalle: `${d.tiendaNombre}: plantilla «${res.nombre}» por WhatsApp (iComfly)` }).catch(() => undefined),
    ]);
  });
  return {};
}

/** Carga las plantillas aprobadas de una tienda para iniciar una conversación nueva. */
export async function plantillasDeTiendaChat(
  tiendaId: string,
  forzar = false,
): Promise<{ plantillas: PlantillaChat[] } | { error: string }> {
  await requireAlgunModulo(MODULOS_DE_LISTAS);
  if (!UUID.test(String(tiendaId))) return { error: "Tienda no válida." };
  const supabase = createServiceClient();
  const pais = await getPaisActual(supabase);
  const { data: t } = await supabase
    .from("tiendas")
    .select("id")
    .eq("id", tiendaId)
    .eq("pais_id", pais.id)
    .maybeSingle();
  if (!t || (await sinAccesoATiendas(supabase, [t.id as string]))) {
    return { error: "No tienes acceso a esa tienda." };
  }
  const con = await conexionesIcomfly(supabase, [t.id as string]);
  if (!con?.get(t.id as string)?.conectado) {
    return { error: "La tienda no está conectada a iComfly." };
  }
  const p = await plantillasAprobadas(supabase, t.id as string, forzar);
  return Array.isArray(p) ? { plantillas: p } : p;
}

/** Inicia una conversación nueva de WhatsApp desde cero en iComfly enviando una plantilla aprobada. */
export async function iniciarConversacionChat(datos: {
  tiendaId: string;
  telefono: string;
  nombre?: string;
  plantilla: { nombre: string; idioma: string; valores: string[] };
}): Promise<{ ok: true; telefono: string } | { error: string }> {
  const usuario = await requireAlgunModulo(MODULOS_DE_LISTAS, true);
  if (!UUID.test(String(datos?.tiendaId))) return { error: "Tienda no válida." };
  const supabase = createServiceClient();
  const pais = await getPaisActual(supabase);
  const { data: t } = await supabase
    .from("tiendas")
    .select("id, nombre")
    .eq("id", datos.tiendaId)
    .eq("pais_id", pais.id)
    .maybeSingle();
  if (!t || (await sinAccesoATiendas(supabase, [t.id as string]))) {
    return { error: "No tienes acceso a esa tienda." };
  }
  const con = await conexionesIcomfly(supabase, [t.id as string]);
  if (!con?.get(t.id as string)?.conectado) {
    return { error: "La tienda no está conectada a iComfly." };
  }
  const telefono = telefonoParaIcomfly(datos.telefono, pais.codigo);
  if (!telefono) {
    return { error: "Escribe un número de WhatsApp válido (con código de país o número local)." };
  }
  if (!(await limitar(claveLimite("iniciar-chat-hora", usuario.id), LIMITES.iniciarChatHora))) return { error: DEMASIADAS_ACCIONES };
  if (!(await limitar(claveLimite("iniciar-chat-dia", usuario.id), LIMITES.iniciarChatDia))) return { error: DEMASIADAS_ACCIONES };
  const res = await validarYEnviarPlantilla(supabase, t.id as string, telefono, datos.plantilla, {
    id: usuario.id,
    nombre: usuario.nombre || usuario.email,
  });
  if ("error" in res) return { error: res.error };
  await registrarAuditoria({
    accion: "chat_tienda_iniciar",
    entidad: "tiendas",
    entidadId: t.id as string,
    detalle: `${t.nombre}: inició conversación por WhatsApp (iComfly) con plantilla «${res.nombre}»`,
  });
  return { ok: true, telefono };
}

/**
 * La conversación del chat, sin leerlo entero en iComfly (21 dic 2026, velocidad): la que ya trae el destino o la que el sistema tiene guardada para ese teléfono
 * en esa tienda. Solo si no se sabe todavía se lee el chat.
 */
async function conversacionDe(supabase: ReturnType<typeof createServiceClient>, d: Resuelto): Promise<number | null> {
  if (d.conversacion !== null) return d.conversacion;
  if (d.telefono) {
    const { data } = await supabase
      .from("tienda_chat_conversaciones")
      .select("conversacion_id")
      .eq("tienda_id", d.tiendaId)
      .eq("telefono", d.telefono)
      .order("actualizado_en", { ascending: false })
      .limit(1)
      .maybeSingle();
    if (data?.conversacion_id != null) return Number(data.conversacion_id);
  }
  const c = await leerChat(supabase, d.tiendaId, quienDe(d));
  return "error" in c ? null : c.conversacionId;
}

export async function pausarBotChat(
  destino: DestinoChat,
  pausar: boolean,
): Promise<{ error?: string }> {
  const usuario = await requireAlgunModulo(modulosDe(destino), true);
  const d = await resolver(destino);
  if ("estado" in d) return { error: "La tienda no está conectada a iComfly." };
  const supabase = createServiceClient();
  const conversacionId = await conversacionDe(supabase, d);
  const r = await pausarBot(
    supabase,
    d.tiendaId,
    d.telefono,
    conversacionId,
    pausar === true,
    usuario.nombre || usuario.email,
  );
  if (!r.error)
    await registrarAuditoria({
      accion: pausar ? "chat_tienda_pausar_bot" : "chat_tienda_reanudar_bot",
      entidad: "tiendas",
      entidadId: d.tiendaId,
      detalle: `${d.tiendaNombre}: ${pausar ? "pausó" : "reanudó"} el bot de iComfly en un chat`,
    });
  return r;
}

/** Pausa o reanuda los flujos (mensajes programados y plantillas automáticas) de iComfly en el chat de un pedido. */
export async function pausarFlujosChat(
  destino: DestinoChat,
  pausar: boolean,
): Promise<{ error?: string }> {
  const usuario = await requireAlgunModulo(modulosDe(destino), true);
  const d = await resolver(destino);
  if ("estado" in d) return { error: "La tienda no está conectada a iComfly." };
  const supabase = createServiceClient();
  const conversacionId = await conversacionDe(supabase, d);
  const r = await pausarFlujos(
    supabase,
    d.tiendaId,
    d.telefono,
    conversacionId,
    pausar === true,
    usuario.nombre || usuario.email,
  );
  if (!r.error)
    await registrarAuditoria({
      accion: pausar ? "chat_tienda_pausar_flujos" : "chat_tienda_reanudar_flujos",
      entidad: "tiendas",
      entidadId: d.tiendaId,
      detalle: `${d.tiendaNombre}: ${pausar ? "pausó" : "reanudó"} los flujos de iComfly en un chat`,
    });
  return r;
}

export async function notaChat(
  destino: DestinoChat,
  texto: string,
): Promise<{ error?: string }> {
  const usuario = await requireAlgunModulo(modulosDe(destino), true);
  const limpio = String(texto ?? "")
    .trim()
    .slice(0, 1000);
  if (!limpio) return { error: "Escribe la nota." };
  const d = await resolver(destino);
  if ("estado" in d) return { error: "La tienda no está conectada a iComfly." };
  const supabase = createServiceClient();
  const conversacionId = await conversacionDe(supabase, d);
  if (conversacionId === null)
    return { error: "El cliente todavía no tiene conversación." };
  return notaInterna(
    supabase,
    d.tiendaId,
    conversacionId,
    limpio,
    usuario.nombre || usuario.email,
  );
}

/**
 * Las conversaciones de WhatsApp sin responder de esas tiendas, para el numerito y el filtro de Pedidos y de Confirmación. Solo de las tiendas del país y de
 * la persona.
 */
type ResultadoPendientes = { chats: ChatPorAtender[]; leidos: ChatPorAtender[]; avisos: string[]; faltan: boolean };

export async function pendientesWhatsapp(tiendaIds: string[], fresco?: boolean): Promise<{ chats: ChatPorAtender[]; leidos: ChatPorAtender[]; avisos: string[]; puedeEscribir: boolean; faltan: boolean }> {
  const usuario = await requireAlgunModulo(MODULOS_DE_LISTAS);
  const puedeEscribir = MODULOS_DE_LISTAS.some((m) => usuario.modulos.includes(m) && !usuario.modulosSoloLectura.includes(m));
  const nada = { chats: [], leidos: [], avisos: [], puedeEscribir, faltan: false };
  const ids = (Array.isArray(tiendaIds) ? tiendaIds : []).filter((x) => UUID.test(String(x))).slice(0, 10);
  if (!ids.length) return nada;
  const supabase = createServiceClient();
  const pais = await getPaisActual(supabase);
  const { data } = await supabase.from("tiendas").select("id, nombre").in("id", ids).eq("pais_id", pais.id);
  // Solo de las tiendas de la persona.
  const conAcceso = await Promise.all((data ?? []).map(async (t) => ((await sinAccesoATiendas(supabase, [t.id as string])) ? null : { id: t.id as string, nombre: t.nombre as string })));
  const tiendas = conAcceso.filter((t) => t !== null);
  if (!tiendas.length) return nada;
  // Lo mismo para todos los que tienen abiertas esas tiendas (17 dic 2026): se calcula una vez —una sola consulta a iComfly— y se comparte; no depende de cuántas personas estén conectadas.
  // La clave es el conjunto de tiendas que esta persona puede ver, así nadie recibe chats de una tienda que no es suya. `fresco`: justo después de cambiar algo, sin usar lo guardado.
  const clave = `pendientes-whatsapp|${pais.codigo}|${tiendas.map((t) => t.id).sort().join(",")}`;
  const r = await compartida(
    clave,
    VIGENCIA_PENDIENTES_MS,
    async () => {
      // Entre copias del servidor: si otra la calculó hace menos de 5 s, se usa esa (una consulta corta en vez de 2 a 3 s y las llamadas a iComfly). `fresco` la salta.
      if (fresco !== true) {
        const guardada = await leerDeLaBase<ResultadoPendientes>(supabase, clave);
        if (guardada) return guardada;
      }
      const [r, fuente] = await Promise.all([
        cargarPorAtender(supabase, tiendas, Date.now(), pais.codigo),
        cargarTiendas(supabase, pais.id, true).then((c) => fuenteFinanzas(supabase, c.tiendas.filter((t) => tiendas.some((x) => x.id === t.id)), pais.codigo)),
      ]);
      // Los pedidos de cada cliente (por su número), para el número rojo de la lista: al navegador van los pedidos, no el teléfono.
      const { deChat } = await pedidosDeLosChats(supabase, r.sinResponder, fuente.unidadDe, pais.codigo);
      // Sin conectar a iComfly no es un aviso de esta lista: esas tiendas simplemente no tienen chats.
      const resultado: ResultadoPendientes = { chats: r.sinResponder.map((c) => ({ ...c, pedidoIds: deChat.get(llaveDeChat(c))?.slice(0, 20) })), leidos: r.leidos, avisos: r.avisos.filter((a) => !a.startsWith("Sin conectar")), faltan: r.faltan };
      // Se deja para las demás copias del servidor; si la petición ya terminó, se guarda después de responder.
      const guardar = () => guardarEnLaBase(supabase, clave, resultado);
      try {
        after(guardar);
      } catch {
        void guardar();
      }
      return resultado;
    },
    { fresco: fresco === true },
  );
  return { ...r, puedeEscribir };
}

export interface OtroChatDelPedido {
  tiendaId: string;
  /** La conversación en iComfly; null si de ese número (un teléfono anterior del pedido) el sistema todavía no conoce ningún chat. */
  conversacion: number | null;
  /** Los 4 últimos dígitos de ese otro número. */
  cola: string | null;
  /** El número completo («+50764641958») si se sabe: se ve arriba del chat para que la asesora lo compruebe (17 dic 2026). */
  telefono: string | null;
  /** Por qué sale en el pedido: el cliente nombró el pedido escribiendo desde ese número, o fue el teléfono principal del pedido antes de cambiarlo. */
  motivo: "cita" | "anterior";
  /** Una asesora lo quitó de arriba del chat (22 dic 2026). */
  descartado: boolean;
  /** Cuántos mensajes del cliente esperan respuesta en ese chat. */
  pendientes: number;
  /** Sale como botón arriba del chat: los que nadie quitó y, de los quitados, los que tienen mensajes nuevos del cliente (o desde los que se abrió el pedido). */
  arriba: boolean;
}

/**
 * Todos los números por los que se escribió este pedido (22 dic 2026, pedido de Jhokser): las conversaciones de otro número donde el cliente nombra el pedido («hice el pedido #45054») y
 * los teléfonos que el pedido tuvo como principal. La ficha cambia entre el chat del teléfono del pedido y los que salen `arriba`, y lista todos en «Cliente y dirección». Un chat que una
 * asesora quitó no sale arriba, pero **vuelve a salir** si el cliente escribe de nuevo (con cuántos mensajes tiene por responder) o si se abre el pedido desde ese chat (`chatInicial`).
 * Solo de la tienda del pedido y de las que la persona puede ver.
 */
export async function chatsDelPedido(ordenId: string, chatInicial?: number | null): Promise<OtroChatDelPedido[]> {
  await requireAlgunModulo(MODULOS_DE_LISTAS);
  if (!UUID.test(String(ordenId))) return [];
  const supabase = createServiceClient();
  const pais = await getPaisActual(supabase);
  const pedido = await pedidoParaChat(supabase, ordenId, pais.id);
  if (!pedido) return [];
  const [{ data: t }, { data: o }, { data: cliente }] = await Promise.all([
    supabase.from("tiendas").select("id").eq("pais_id", pais.id).ilike("nombre", pedido.tienda).limit(1).maybeSingle(),
    supabase.from("ven_ordenes").select("numero").eq("id", ordenId).maybeSingle(),
    // Sin la migración 1076 no existe la columna: no hay teléfonos anteriores.
    supabase.from("ven_ordenes_clientes").select("telefonos_otros").eq("orden_id", ordenId).maybeSingle(),
  ]);
  const numero = String(o?.numero ?? "").replace(/^#/, "");
  if (!t || !/^\d{3,7}$/.test(numero) || (await sinAccesoATiendas(supabase, [t.id as string]))) return [];
  const tiendaId = t.id as string;
  const propio = telefonoParaIcomfly(pedido.telefono, pais.codigo);
  const esElMismo = (c: { telefono: string | null; cola: string | null }) => !!propio && (c.telefono ? c.telefono === propio : c.cola === propio.slice(-4));

  const citan = (await chatsQueNombran(supabase, tiendaId, numero, 8, { conDescartados: true })).filter((c) => !esElMismo(c));
  // Los teléfonos que el pedido tuvo antes: si el sistema conoce su chat, también sale como otro número.
  const anteriores = ((cliente?.telefonos_otros as string[] | null | undefined) ?? []).filter((x) => typeof x === "string");
  const deAntes: { telefono: string; conversacion: number | null; cola: string | null }[] = [];
  for (const x of anteriores) {
    const marcado = telefonoParaIcomfly(x, pais.codigo);
    if (!marcado || marcado === propio) continue;
    const { data: conocido } = await supabase.from("tienda_chat_conversaciones").select("conversacion_id, cola").eq("tienda_id", tiendaId).eq("telefono", marcado).limit(1).maybeSingle();
    deAntes.push({ telefono: x, conversacion: conocido ? Number(conocido.conversacion_id) : null, cola: (conocido?.cola as string | null | undefined) ?? marcado.slice(-4) });
  }
  const yaVistas = new Set(citan.map((c) => c.conversacion));
  const conversaciones = [...citan.map((c) => c.conversacion), ...deAntes.flatMap((a) => (a.conversacion !== null && !yaVistas.has(a.conversacion) ? [a.conversacion] : []))];

  // Lo que se marcó como leído o no leído de cada conversación (si falta alguna columna, se ve como sin marcas).
  const marcas = new Map<number, MarcaDeLectura>();
  if (conversaciones.length) {
    const { data } = await supabase.from("tienda_chat_conversaciones").select("conversacion_id, atendido_en, atendido_mensaje, no_leido_en").eq("tienda_id", tiendaId).in("conversacion_id", conversaciones);
    for (const f of (data ?? []) as { conversacion_id: number; atendido_en: string | null; atendido_mensaje: number | string | null; no_leido_en: string | null }[])
      marcas.set(Number(f.conversacion_id), { atendidoEn: f.atendido_en ?? null, atendidoMensaje: f.atendido_mensaje === null || f.atendido_mensaje === undefined ? null : Number(f.atendido_mensaje), noLeidoEn: f.no_leido_en ?? null });
  }
  // Cada chat se abre una vez: de ahí salen su número completo y los mensajes que esperan respuesta.
  const abrir = async (conversacion: number) => {
    const r = await herramientaIcomfly(supabase, tiendaId, "ver_conversacion_whatsapp", { conversation_id: conversacion, limite: 40 });
    if ("error" in r) return null;
    const contacto = (r.datos as { contacto?: { phone_number?: unknown } } | null)?.contacto?.phone_number;
    return { mensajes: mensajesDeIcomfly(r.datos), telefono: telefonoCompleto(typeof contacto === "string" ? contacto : null, pais.codigo) };
  };
  const SIN_MARCA: MarcaDeLectura = { atendidoEn: null, atendidoMensaje: null, noLeidoEn: null };
  const armar = async (c: { conversacion: number | null; cola: string | null; telefono: string | null; motivo: "cita" | "anterior"; descartado: boolean; descartadoEn: string | null }): Promise<OtroChatDelPedido> => {
    const leido = c.conversacion === null ? null : await abrir(c.conversacion).catch(() => null);
    const completo = telefonoCompleto(c.telefono, pais.codigo) ?? leido?.telefono ?? null;
    const estado = leido && c.conversacion !== null ? estadoDeOtroChat(leido.mensajes, marcas.get(c.conversacion) ?? SIN_MARCA, c) : { pendientes: 0, arriba: !c.descartado };
    const abiertoDesdeAqui = c.conversacion !== null && c.conversacion === (chatInicial ?? null);
    return {
      tiendaId,
      conversacion: c.conversacion,
      cola: c.cola ?? (completo ? completo.slice(-4) : null),
      telefono: completo ? `+${completo}` : c.telefono,
      motivo: c.motivo,
      descartado: c.descartado,
      pendientes: estado.pendientes,
      arriba: c.conversacion !== null && (estado.arriba || abiertoDesdeAqui),
    };
  };
  const filas = await Promise.all([
    ...citan.map((c) => armar({ conversacion: c.conversacion, cola: c.cola, telefono: c.telefono, motivo: "cita", descartado: c.descartado, descartadoEn: c.descartadoEn })),
    ...deAntes.map((a) => armar({ conversacion: a.conversacion !== null && yaVistas.has(a.conversacion) ? null : a.conversacion, cola: a.cola, telefono: a.telefono, motivo: "anterior", descartado: false, descartadoEn: null })),
  ]);
  // Un teléfono sale una sola vez; si hay dos entradas, la que tiene chat y mensajes por responder.
  return sinRepetirNumeros([...filas].sort((a, b) => Number(b.arriba) - Number(a.arriba) || b.pendientes - a.pendientes));
}

/**
 * «Este chat no es de este pedido» (17 dic 2026): lo saca de los «otros números» del pedido sin cambiar nada más (el cliente escribió desde un número que no es suyo, o se nombró
 * el pedido por error). Basta poder escribir en Pedidos o Confirmación y ver la tienda del pedido.
 */
export async function quitarChatDelPedido(ordenId: string, conversacion: number): Promise<{ ok: true } | { error: string }> {
  await requireAlgunModulo(MODULOS_DE_LISTAS, true);
  const c = Number(conversacion);
  if (!UUID.test(String(ordenId)) || !Number.isSafeInteger(c) || c <= 0) return { error: "Datos no válidos." };
  const supabase = createServiceClient();
  const pais = await getPaisActual(supabase);
  const pedido = await pedidoParaChat(supabase, ordenId, pais.id);
  if (!pedido) return { error: "No se encontró el pedido." };
  const [{ data: t }, { data: o }] = await Promise.all([
    supabase.from("tiendas").select("id").eq("pais_id", pais.id).ilike("nombre", pedido.tienda).limit(1).maybeSingle(),
    supabase.from("ven_ordenes").select("numero").eq("id", ordenId).maybeSingle(),
  ]);
  const numero = String(o?.numero ?? "").replace(/^#/, "");
  if (!t || !/^\d{3,7}$/.test(numero) || (await sinAccesoATiendas(supabase, [t.id as string]))) return { error: "No se encontró el pedido." };
  // Solo un chat que hoy nombra este pedido (uno quitado que volvió a salir porque el cliente escribió también se puede volver a quitar).
  const citan = await chatsQueNombran(supabase, t.id as string, numero, 8, { conDescartados: true });
  if (!citan.some((x) => x.conversacion === c)) return { error: "Ese chat ya no sale en este pedido." };
  if ((await descartarChats(supabase, t.id as string, numero, [c])) === 0) return { error: "No se pudo quitar el chat: falta correr la migración 1040 en Supabase." };
  await registrarAuditoria({ accion: "quitar_chat_pedido", entidad: "ven_ordenes", entidadId: ordenId, detalle: `Quitó un chat de otro número del pedido ${numero}` });
  return { ok: true };
}

/**
 * «Volver a ponerlo arriba» (22 dic 2026, pedido de Jhokser): un chat de otro número que una asesora había quitado vuelve a salir arriba del chat del pedido, aunque el cliente no
 * escriba de nuevo. Mismos permisos que «No es de este pedido».
 */
export async function volverAPonerChatDelPedido(ordenId: string, conversacion: number): Promise<{ ok: true } | { error: string }> {
  await requireAlgunModulo(MODULOS_DE_LISTAS, true);
  const c = Number(conversacion);
  if (!UUID.test(String(ordenId)) || !Number.isSafeInteger(c) || c <= 0) return { error: "Datos no válidos." };
  const supabase = createServiceClient();
  const pais = await getPaisActual(supabase);
  const pedido = await pedidoParaChat(supabase, ordenId, pais.id);
  if (!pedido) return { error: "No se encontró el pedido." };
  const [{ data: t }, { data: o }] = await Promise.all([
    supabase.from("tiendas").select("id").eq("pais_id", pais.id).ilike("nombre", pedido.tienda).limit(1).maybeSingle(),
    supabase.from("ven_ordenes").select("numero").eq("id", ordenId).maybeSingle(),
  ]);
  const numero = String(o?.numero ?? "").replace(/^#/, "");
  if (!t || !/^\d{3,7}$/.test(numero) || (await sinAccesoATiendas(supabase, [t.id as string]))) return { error: "No se encontró el pedido." };
  const citan = await chatsQueNombran(supabase, t.id as string, numero, 8, { conDescartados: true });
  const elegido = citan.find((x) => x.conversacion === c);
  if (!elegido) return { error: "Ese chat no nombra este pedido." };
  if (!elegido.descartado) return { ok: true };
  if ((await restaurarChats(supabase, t.id as string, numero, [c])) === 0) return { error: "No se pudo volver a poner el chat." };
  await registrarAuditoria({ accion: "restaurar_chat_pedido", entidad: "ven_ordenes", entidadId: ordenId, detalle: `Volvió a poner un chat de otro número en el pedido ${numero}` });
  return { ok: true };
}

/**
 * Los mensajes del chat que no salieron y el servidor sigue reintentando (o que una persona tiene que ver), de esas tiendas (31 dic 2026, pedido de Jhokser: que se vea en el pedido y en
 * las listas que hay un mensaje por enviar). Solo de las tiendas del país y de la persona. Mientras alguien tiene esto abierto, también se reintenta lo que ya le toca, sin esperar al
 * proceso programado.
 */
export async function salidasPendientes(tiendaIds: string[]): Promise<SalidaPendienteVista[]> {
  await requireAlgunModulo(MODULOS_DE_LISTAS);
  // Sin tiendas pedidas se miran todas las del país de la barra; en los dos casos, solo las que la persona puede ver.
  const ids = (Array.isArray(tiendaIds) ? tiendaIds : []).filter((x) => UUID.test(String(x))).slice(0, 10);
  const supabase = createServiceClient();
  const pais = await getPaisActual(supabase);
  const consulta = supabase.from("tiendas").select("id").eq("pais_id", pais.id);
  const { data } = await (ids.length ? consulta.in("id", ids) : consulta);
  const conAcceso = await Promise.all((data ?? []).map(async (t) => ((await sinAccesoATiendas(supabase, [t.id as string])) ? null : (t.id as string))));
  const permitidas = conAcceso.filter((t): t is string => t !== null);
  if (!permitidas.length) return [];
  const lista = await salidasAbiertas(supabase, permitidas);
  if (lista.some((s) => s.estado === "pendiente" && Date.parse(s.proximoIntento) <= Date.now())) {
    const reintentar = () => reintentarDebidas(supabase, { tiendaIds: permitidas, limite: 5, hastaMs: Date.now() + 40_000 }).then(() => undefined);
    try {
      after(reintentar);
    } catch {
      void reintentar();
    }
  }
  return lista;
}

/** Los pasos de una persona sobre un envío sin terminar: su tienda tiene que ser de ella. Devuelve el error, o null si puede. */
async function puedeTocarSalida(clave: unknown): Promise<{ error: string } | { clave: string; supabase: ReturnType<typeof createServiceClient> }> {
  await requireAlgunModulo(MODULOS_DE_LISTAS, true);
  const c = claveDeEnvioValida(clave);
  if (!c) return { error: "No se encontró ese mensaje." };
  const supabase = createServiceClient();
  const tiendaId = await tiendaDeSalida(supabase, c);
  if (!tiendaId || (await sinAccesoATiendas(supabase, [tiendaId]))) return { error: "No se encontró ese mensaje." };
  return { clave: c, supabase };
}

/** «Reintentar ahora» de un mensaje que quedó sin enviar: se intenta enseguida, por detrás. */
export async function reintentarSalidaPendiente(clave: string): Promise<{ error?: string }> {
  const p = await puedeTocarSalida(clave);
  if ("error" in p) return p;
  await adelantarSalida(p.supabase, p.clave);
  const tiendaId = await tiendaDeSalida(p.supabase, p.clave);
  const reintentar = () => reintentarDebidas(p.supabase, { tiendaIds: tiendaId ? [tiendaId] : undefined, limite: 3, hastaMs: Date.now() + 40_000 }).then(() => undefined);
  try {
    after(reintentar);
  } catch {
    void reintentar();
  }
  return {};
}

/** Quitar un mensaje sin enviar (la persona ya lo resolvió o no lo quiere mandar): el servidor deja de reintentarlo. */
export async function descartarSalidaPendiente(clave: string): Promise<{ error?: string }> {
  const p = await puedeTocarSalida(clave);
  if ("error" in p) return p;
  await cerrarSalida(p.supabase, p.clave, "descartado");
  await registrarAuditoria({ accion: "chat_tienda_descartar_pendiente", entidad: "tiendas", detalle: "Quitó un mensaje del chat que no se había podido enviar" }).catch(() => undefined);
  return {};
}

/**
 * Se cerró o se recargó la página con un texto sin enviar: el navegador lo manda aquí para que el servidor lo termine de enviar. Antes de mandarlo mira que no haya salido ya, así que
 * si el envío sí alcanzó a llegar no se duplica.
 */
export async function guardarSalidaAlCerrar(destino: DestinoChat, texto: string, claveDeEnvio: string, plantilla?: { nombre: string; idioma: string; valores: string[] }): Promise<{ error?: string }> {
  const usuario = await requireAlgunModulo(modulosDe(destino), true);
  const envio = claveDeEnvioValida(claveDeEnvio);
  const limpio = String(texto ?? "").trim();
  if (!envio || !limpio || limpio.length > 4000) return { error: "No es un mensaje válido." };
  // Una plantilla sin enviar también: se valida su forma (el servidor la vuelve a repasar al mandarla).
  const pl =
    plantilla && typeof plantilla.nombre === "string" && typeof plantilla.idioma === "string" && Array.isArray(plantilla.valores) && plantilla.valores.length <= 20
      ? { nombre: plantilla.nombre.slice(0, 120), idioma: plantilla.idioma.slice(0, 20), valores: plantilla.valores.map((v) => String(v ?? "").slice(0, 1000)) }
      : null;
  if (plantilla && !pl) return { error: "No es un mensaje válido." };
  const d = await paraEscribir(destino);
  if ("error" in d) return { error: d.error };
  const supabase = createServiceClient();
  const ok = await guardarSalida(supabase, {
    clave: envio,
    tiendaId: d.tiendaId,
    pedidoId: "pedido" in destino ? destino.pedido : null,
    conversacion: esConversacion(destino) ? destino.conversacion : null,
    telefono: d.telefono,
    texto: limpio,
    cliente: null,
    usuarioId: usuario.id,
    usuarioNombre: usuario.nombre || usuario.email,
    estado: "pendiente",
    error: "Se cerró la página antes de saber si salió.",
    enSegundos: 90,
    ...(pl ? { tipo: "plantilla" as const, plantilla: pl, incierto: true } : {}),
  });
  return ok ? {} : { error: "No se pudo guardar." };
}
