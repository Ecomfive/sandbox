"use server";

import { sinAccesoATiendas } from "@/lib/tienda/acceso";
import { registrarAuditoria } from "@/lib/auditoria";
import { requireModulo, requireModuloEscritura } from "@/lib/auth";
import { getPaisActual } from "@/lib/pais";
import { createServiceClient } from "@/lib/supabase/server";
import {
  esErrorDeVentana,
  telefonoParaIcomfly,
  type ChatPendiente,
  type MensajeChat,
} from "@/lib/tienda/chat-tienda";
import {
  chatsPendientes,
  enviarPlantilla,
  enviarTexto,
  leerChat,
  marcarLeido,
  notaInterna,
  pausarBot,
  pausarFlujos,
  plantillasAprobadas,
  puedePausarFlujos,
  SIN_MIGRACION_CHATS,
  type PlantillaChat,
} from "@/lib/tienda/chat-tienda-datos";
import { conexionesIcomfly } from "@/lib/tienda/icomfly";
import { cargarOrdenTienda } from "@/lib/tienda/orden-detalle";
import { telefonoCompleto } from "@/lib/tienda/por-atender";

// Chat de WhatsApp del cliente con iComfly (13 nov 2026, prototipo aprobado): va en la ficha del pedido de tienda, sin apartado propio (pedido de Hernán).
// Leer pide el módulo Pedidos de tienda; escribir, poder modificarlo. El teléfono del cliente nunca llega del navegador: sale del pedido.
// Desde «Confirmación › Por atender» (30 nov 2026) se abre por la conversación de iComfly: pide el módulo Confirmación, la tienda tiene que ser de la persona y el teléfono sale de lo guardado o del propio conector.

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const MODULO = "tienda-pedidos";

/** A quién se le habla: el cliente de un pedido (su tienda y su teléfono) o una conversación de una tienda (desde «Por atender»). */
export type DestinoChat = { pedido: string } | { tienda: string; conversacion: number };

type Resuelto = { tiendaId: string; tiendaNombre: string; telefono: string | null; conversacion: number | null };

const esConversacion = (d: DestinoChat | null | undefined): d is { tienda: string; conversacion: number } => !!d && "conversacion" in d;
const moduloDe = (d: DestinoChat) => (esConversacion(d) ? "tienda-confirmacion" : MODULO);
const deDonde = (d: DestinoChat) => (esConversacion(d) ? "desde Por atender" : "desde la ficha del pedido");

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
    const { data: t } = await supabase.from("tiendas").select("id, nombre").eq("id", destino.tienda).eq("pais_id", pais.id).maybeSingle();
    if (!t || (await sinAccesoATiendas(supabase, [t.id as string]))) return { estado: "no_existe" };
    const con = await conexionesIcomfly(supabase, [t.id as string]);
    if (!con?.get(t.id as string)?.conectado) return { estado: "sin_conexion", tiendaNombre: t.nombre as string };
    const { data: guardado } = await supabase.from("tienda_chat_conversaciones").select("telefono").eq("tienda_id", t.id).eq("conversacion_id", conversacion).maybeSingle();
    return { tiendaId: t.id as string, tiendaNombre: t.nombre as string, telefono: telefonoCompleto((guardado?.telefono as string | null) ?? null, pais.codigo), conversacion };
  }
  if (!UUID.test(String(destino?.pedido))) return { estado: "no_existe" };
  const orden = await cargarOrdenTienda(supabase, destino.pedido, pais.id);
  if (!orden) return { estado: "no_existe" };
  const { data: t } = await supabase
    .from("tiendas")
    .select("id, nombre")
    .eq("pais_id", pais.id)
    .ilike("nombre", orden.tienda)
    .limit(1)
    .maybeSingle();
  if (!t) return { estado: "sin_conexion", tiendaNombre: orden.tienda };
  const con = await conexionesIcomfly(supabase, [t.id as string]);
  if (!con?.get(t.id as string)?.conectado)
    return { estado: "sin_conexion", tiendaNombre: t.nombre as string };
  const telefono = telefonoParaIcomfly(
    orden.cliente?.telefono ?? null,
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
  /** El último mensaje con el que el chat quedó marcado leído en iComfly (lo devuelve el navegador en la siguiente lectura). */
  leidoHasta?: number | null;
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
 * El chat (se pide al abrir y cada pocos segundos mientras está abierto). Si hay un mensaje más nuevo que `leidoHasta` (el que el navegador ya marcó), lo marca
 * leído en iComfly: abrir el chat en el sistema borra el numerito de la lista. Solo quien puede escribir (marcar leído es un cambio en iComfly).
 */
export async function leerChatTienda(
  destino: DestinoChat,
  leidoHasta: number | null = null,
): Promise<EstadoChat> {
  const modulo = moduloDe(destino);
  const usuario = await requireModulo(modulo);
  const r = await resolver(destino);
  if ("estado" in r) return vacio(r.estado, r.tiendaNombre ?? null);
  const supabase = createServiceClient();
  const c = await leerChat(supabase, r.tiendaId, quienDe(r));
  if ("error" in c)
    return vacio(
      "error",
      r.tiendaNombre,
      /tienda_chat|schema cache/i.test(c.error) ? SIN_MIGRACION_CHATS : c.error,
    );
  const ultimo = c.mensajes.at(-1)?.id ?? null;
  let marcado = typeof leidoHasta === "number" ? leidoHasta : null;
  if (
    c.conversacionId !== null &&
    ultimo !== null &&
    ultimo !== marcado &&
    !usuario.modulosSoloLectura.includes(modulo)
  ) {
    await marcarLeido(supabase, r.tiendaId, c.conversacionId).catch(
      () => undefined,
    );
    marcado = ultimo;
  }
  return {
    estado: "ok",
    tiendaNombre: r.tiendaNombre,
    conversacionId: c.conversacionId,
    mensajes: c.mensajes,
    botPausado: c.botPausado,
    pausadoPor: c.pausadoPor,
    flujosPausados: c.flujosPausados,
    flujosDisponibles: await puedePausarFlujos(supabase, r.tiendaId).catch(() => false),
    puedeEnviar: !!(r.telefono ?? (r.conversacion !== null ? telefonoCompleto(c.telefonoContacto, (await getPaisActual(supabase)).codigo) : null)),
    leidoHasta: marcado,
  };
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

export async function enviarTextoChat(
  destino: DestinoChat,
  texto: string,
): Promise<{ error?: string; necesitaPlantilla?: boolean }> {
  const usuario = await requireModuloEscritura(moduloDe(destino));
  const limpio = String(texto ?? "").trim();
  if (!limpio) return { error: "Escribe el mensaje." };
  if (limpio.length > 4000)
    return {
      error: "El mensaje es demasiado largo (máximo 4,000 caracteres).",
    };
  const d = await paraEscribir(destino);
  if ("error" in d) return d;
  const nombre = usuario.nombre || usuario.email;
  const r = await enviarTexto(
    createServiceClient(),
    d.tiendaId,
    d.telefono,
    limpio,
    { id: usuario.id, nombre },
  );
  if (r.error)
    return {
      error: esErrorDeVentana(r.error)
        ? "Pasaron más de 24 horas desde el último mensaje del cliente: WhatsApp solo deja mandar una plantilla."
        : r.error,
      necesitaPlantilla: esErrorDeVentana(r.error),
    };
  await registrarAuditoria({
    accion: "chat_tienda_mensaje",
    entidad: "tiendas",
    entidadId: d.tiendaId,
    detalle: `${d.tiendaNombre}: mensaje por WhatsApp (iComfly) ${deDonde(destino)}`,
  });
  return {};
}

export async function plantillasChat(
  destino: DestinoChat,
): Promise<{ plantillas: PlantillaChat[] } | { error: string }> {
  await requireModulo(moduloDe(destino));
  const r = await resolver(destino);
  if ("estado" in r) return { error: "La tienda no está conectada a iComfly." };
  const p = await plantillasAprobadas(createServiceClient(), r.tiendaId);
  return Array.isArray(p) ? { plantillas: p } : p;
}

export async function enviarPlantillaChat(
  destino: DestinoChat,
  plantilla: { nombre: string; idioma: string; valores: string[] },
): Promise<{ error?: string }> {
  const usuario = await requireModuloEscritura(moduloDe(destino));
  const d = await paraEscribir(destino);
  if ("error" in d) return d;
  const supabase = createServiceClient();
  const lista = await plantillasAprobadas(supabase, d.tiendaId);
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
        .slice(0, 300),
    );
  if (valores.length < p.variables.length || valores.some((v) => !v))
    return { error: "Completa todas las variables de la plantilla." };
  const r = await enviarPlantilla(
    supabase,
    d.tiendaId,
    d.telefono,
    { nombre: p.nombre, idioma: p.idioma, valores, cuerpo: p.cuerpo },
    { id: usuario.id, nombre: usuario.nombre || usuario.email },
  );
  if (r.error) return r;
  await registrarAuditoria({
    accion: "chat_tienda_plantilla",
    entidad: "tiendas",
    entidadId: d.tiendaId,
    detalle: `${d.tiendaNombre}: plantilla «${p.nombre}» por WhatsApp (iComfly)`,
  });
  return {};
}

export async function pausarBotChat(
  destino: DestinoChat,
  pausar: boolean,
): Promise<{ error?: string }> {
  const usuario = await requireModuloEscritura(moduloDe(destino));
  const d = await resolver(destino);
  if ("estado" in d) return { error: "La tienda no está conectada a iComfly." };
  const supabase = createServiceClient();
  const c = await leerChat(supabase, d.tiendaId, quienDe(d));
  const conversacionId = "error" in c ? null : c.conversacionId;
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
  const usuario = await requireModuloEscritura(moduloDe(destino));
  const d = await resolver(destino);
  if ("estado" in d) return { error: "La tienda no está conectada a iComfly." };
  const supabase = createServiceClient();
  const c = await leerChat(supabase, d.tiendaId, quienDe(d));
  const conversacionId = "error" in c ? null : c.conversacionId;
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
  const usuario = await requireModuloEscritura(moduloDe(destino));
  const limpio = String(texto ?? "")
    .trim()
    .slice(0, 1000);
  if (!limpio) return { error: "Escribe la nota." };
  const d = await resolver(destino);
  if ("estado" in d) return { error: "La tienda no está conectada a iComfly." };
  const supabase = createServiceClient();
  const c = await leerChat(supabase, d.tiendaId, quienDe(d));
  const conversacionId = "error" in c ? null : c.conversacionId;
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

/** Los chats con mensajes pendientes de una tienda conectada, para el numerito de WhatsApp de la lista de pedidos (vacío si no está conectada). */
export async function pendientesWhatsapp(
  tiendaId: string,
): Promise<ChatPendiente[]> {
  await requireModulo(MODULO);
  if (!UUID.test(String(tiendaId))) return [];
  const supabase = createServiceClient();
  const pais = await getPaisActual(supabase);
  const { data: t } = await supabase
    .from("tiendas")
    .select("id")
    .eq("id", tiendaId)
    .eq("pais_id", pais.id)
    .maybeSingle();
  if (!t) return [];
  // Solo de las tiendas de la persona (17 nov 2026).
  if (await sinAccesoATiendas(supabase, [tiendaId])) return [];
  const con = await conexionesIcomfly(supabase, [tiendaId]);
  if (!con?.get(tiendaId)?.conectado) return [];
  const r = await chatsPendientes(supabase, tiendaId);
  return Array.isArray(r) ? r : [];
}
