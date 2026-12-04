"use server";

import { sinAccesoATiendas } from "@/lib/tienda/acceso";
import { registrarAuditoria } from "@/lib/auditoria";
import { requireAlgunModulo } from "@/lib/auth";
import { getPaisActual } from "@/lib/pais";
import { nombreArchivoSeguro, rutaEnCarpeta } from "@/lib/seguridad/ruta-almacen";
import { createServiceClient } from "@/lib/supabase/server";
import { detectarArchivoWhatsapp, MAX_BYTES_ENVIO } from "@/lib/whatsapp/archivos";
import {
  esErrorDeVentana,
  telefonoParaIcomfly,
  type MensajeChat,
} from "@/lib/tienda/chat-tienda";
import {
  enviarMedia,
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
import { pedidoParaChat } from "@/lib/tienda/orden-detalle";
import { llaveDeChat, telefonoCompleto, type ChatPorAtender } from "@/lib/tienda/por-atender";
import { pedidosDeLosChats } from "@/lib/tienda/chats-pedidos";
import { cargarTiendas } from "@/lib/tienda/datos";
import { fuenteFinanzas } from "@/lib/tienda/datos-finanzas";
import { cargarPorAtender } from "@/lib/tienda/por-atender-datos";

// Chat de WhatsApp del cliente con iComfly (13 nov 2026, prototipo aprobado): va en la ficha del pedido de tienda, sin apartado propio (pedido de Hernán).
// Leer pide el módulo Pedidos de tienda; escribir, poder modificarlo. El teléfono del cliente nunca llega del navegador: sale del pedido.
// Desde «Por atender» y «WhatsApp sin responder» se abre por la conversación de iComfly: pide Confirmación o Pedidos de tienda, la tienda tiene que ser de la persona y el teléfono sale de lo guardado o del propio conector.

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const MODULO = "tienda-pedidos";

/** A quién se le habla: el cliente de un pedido (su tienda y su teléfono) o una conversación de una tienda (desde «Por atender»). */
export type DestinoChat = { pedido: string } | { tienda: string; conversacion: number };

type Resuelto = { tiendaId: string; tiendaNombre: string; telefono: string | null; conversacion: number | null };

const esConversacion = (d: DestinoChat | null | undefined): d is { tienda: string; conversacion: number } => !!d && "conversacion" in d;
const MODULOS_DE_LISTAS = ["tienda-pedidos", "tienda-confirmacion"];
const modulosDe = (d: DestinoChat) => (esConversacion(d) ? MODULOS_DE_LISTAS : [MODULO]);
const deDonde = (d: DestinoChat) => (esConversacion(d) ? "desde la lista de chats" : "desde la ficha del pedido");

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
  // Solo la tienda y el teléfono, no la ficha entera (3 dic 2026: el chat se sentía lento).
  const orden = await pedidoParaChat(supabase, destino.pedido, pais.id);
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
  const c = await leerChat(supabase, r.tiendaId, quienDe(r));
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
  if (porResponder && c.conversacionId !== null) {
    const { data } = await supabase.from("tienda_chat_conversaciones").select("atendido_mensaje").eq("tienda_id", r.tiendaId).eq("conversacion_id", c.conversacionId).maybeSingle();
    porResponder = Number(data?.atendido_mensaje ?? 0) < ultimo!.id;
  }
  let noLeidoPor: string | null = null;
  if (c.conversacionId !== null) {
    const { data } = await supabase.from("tienda_chat_conversaciones").select("no_leido_en, no_leido_por").eq("tienda_id", r.tiendaId).eq("conversacion_id", c.conversacionId).maybeSingle();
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
    flujosDisponibles: await puedePausarFlujos(supabase, r.tiendaId).catch(() => false),
    puedeEnviar: !!(r.telefono ?? (r.conversacion !== null ? telefonoCompleto(c.telefonoContacto, (await getPaisActual(supabase)).codigo) : null)),
    porResponder: porResponder || noLeidoPor !== null,
  };
}

/**
 * «Marcar como leído» y «Marcar como no leído», desde el chat o desde las listas. Leído: sale de «sin responder» hasta que el cliente vuelva a escribir. No
 * leído: vuelve a la lista aunque ya se le haya contestado, hasta que se marque leído o se le escriba. Queda a nombre de quien lo pulsó.
 */
export async function marcarChatTienda(destino: DestinoChat, leido: boolean, nombreContacto?: string | null): Promise<{ error?: string }> {
  const usuario = await requireAlgunModulo(MODULOS_DE_LISTAS, true);
  const d = await resolver(destino);
  if ("estado" in d) return { error: d.estado === "sin_telefono" ? "El pedido no tiene un teléfono válido." : "La tienda no está conectada a iComfly." };
  const supabase = createServiceClient();
  const c = await leerChat(supabase, d.tiendaId, quienDe(d));
  if ("error" in c) return { error: c.error };
  if (c.conversacionId === null) return { error: "El cliente todavía no tiene conversación." };
  const quien = usuario.nombre || usuario.email;
  const ahora = new Date().toISOString();
  const { error } = await supabase.from("tienda_chat_conversaciones").upsert(
    {
      tienda_id: d.tiendaId,
      conversacion_id: c.conversacionId,
      atendido_en: leido ? ahora : null,
      atendido_por: leido ? quien : null,
      atendido_mensaje: leido ? (c.mensajes.at(-1)?.id ?? null) : null,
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
  await marcarLeido(supabase, d.tiendaId, c.conversacionId, leido).catch(() => undefined);
  await registrarAuditoria({
    accion: leido ? "chat_tienda_leido" : "chat_tienda_no_leido",
    entidad: "tiendas",
    entidadId: d.tiendaId,
    detalle: `${d.tiendaNombre}: marcó como ${leido ? "leído" : "no leído"} un chat de WhatsApp ${deDonde(destino)}`,
  });
  return {};
}

/** Al escribirle desde el sistema, el chat deja de estar como no leído (sin la migración 0386 no hay nada que quitar). */
async function yaNoEstaSinLeer(supabase: ReturnType<typeof createServiceClient>, d: Resuelto & { telefono: string }) {
  const base = supabase.from("tienda_chat_conversaciones").update({ no_leido_en: null, no_leido_por: null }).eq("tienda_id", d.tiendaId);
  await (d.conversacion !== null ? base.eq("conversacion_id", d.conversacion) : base.eq("telefono", d.telefono));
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
  const usuario = await requireAlgunModulo(modulosDe(destino), true);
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
  await yaNoEstaSinLeer(createServiceClient(), d);
  await registrarAuditoria({
    accion: "chat_tienda_mensaje",
    entidad: "tiendas",
    entidadId: d.tiendaId,
    detalle: `${d.tiendaNombre}: mensaje por WhatsApp (iComfly) ${deDonde(destino)}`,
  });
  return {};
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
): Promise<{ error?: string; necesitaPlantilla?: boolean }> {
  const usuario = await requireAlgunModulo(modulosDe(destino), true);
  const d = await paraEscribir(destino);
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
  const r = await enviarMedia(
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
  );
  if (r.error) {
    await quitar();
    return {
      error: esErrorDeVentana(r.error)
        ? "Pasaron más de 24 horas desde el último mensaje del cliente: WhatsApp solo deja mandar una plantilla."
        : r.error,
      necesitaPlantilla: esErrorDeVentana(r.error),
    };
  }
  await yaNoEstaSinLeer(supabase, d);
  await registrarAuditoria({
    accion: "chat_tienda_media",
    entidad: "tiendas",
    entidadId: d.tiendaId,
    detalle: `${d.tiendaNombre}: envió ${clase.tipo} por WhatsApp (iComfly) ${deDonde(destino)}`,
  });
  return {};
}

export async function plantillasChat(
  destino: DestinoChat,
): Promise<{ plantillas: PlantillaChat[] } | { error: string }> {
  await requireAlgunModulo(modulosDe(destino));
  const r = await resolver(destino);
  if ("estado" in r) return { error: "La tienda no está conectada a iComfly." };
  const p = await plantillasAprobadas(createServiceClient(), r.tiendaId);
  return Array.isArray(p) ? { plantillas: p } : p;
}

export async function enviarPlantillaChat(
  destino: DestinoChat,
  plantilla: { nombre: string; idioma: string; valores: string[] },
): Promise<{ error?: string }> {
  const usuario = await requireAlgunModulo(modulosDe(destino), true);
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
  await yaNoEstaSinLeer(supabase, d);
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
  const usuario = await requireAlgunModulo(modulosDe(destino), true);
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
  const usuario = await requireAlgunModulo(modulosDe(destino), true);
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
  const usuario = await requireAlgunModulo(modulosDe(destino), true);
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

/**
 * Las conversaciones de WhatsApp sin responder de esas tiendas, para el numerito y el filtro de Pedidos y de Confirmación. Solo de las tiendas del país y de
 * la persona.
 */
export async function pendientesWhatsapp(tiendaIds: string[]): Promise<{ chats: ChatPorAtender[]; leidos: ChatPorAtender[]; avisos: string[]; puedeEscribir: boolean }> {
  const usuario = await requireAlgunModulo(MODULOS_DE_LISTAS);
  const puedeEscribir = MODULOS_DE_LISTAS.some((m) => usuario.modulos.includes(m) && !usuario.modulosSoloLectura.includes(m));
  const nada = { chats: [], leidos: [], avisos: [], puedeEscribir };
  const ids = (Array.isArray(tiendaIds) ? tiendaIds : []).filter((x) => UUID.test(String(x))).slice(0, 10);
  if (!ids.length) return nada;
  const supabase = createServiceClient();
  const pais = await getPaisActual(supabase);
  const { data } = await supabase.from("tiendas").select("id, nombre").in("id", ids).eq("pais_id", pais.id);
  const tiendas: { id: string; nombre: string }[] = [];
  // Solo de las tiendas de la persona.
  for (const t of data ?? []) if (!(await sinAccesoATiendas(supabase, [t.id as string]))) tiendas.push({ id: t.id as string, nombre: t.nombre as string });
  const r = await cargarPorAtender(supabase, tiendas, Date.now(), pais.codigo);
  // Los pedidos de cada cliente (por su número), para el número rojo de la lista: al navegador van los pedidos, no el teléfono.
  const { deChat } = await pedidosDeLosChats(supabase, r.sinResponder, (await fuenteFinanzas(supabase, (await cargarTiendas(supabase, pais.id)).tiendas.filter((t) => tiendas.some((x) => x.id === t.id)), pais.codigo)).unidadDe, pais.codigo);
  // Sin conectar a iComfly no es un aviso de esta lista: esas tiendas simplemente no tienen chats.
  return { chats: r.sinResponder.map((c) => ({ ...c, pedidoIds: deChat.get(llaveDeChat(c))?.slice(0, 20) })), leidos: r.leidos, avisos: r.avisos.filter((a) => !a.startsWith("Sin conectar")), puedeEscribir };
}

export interface OtroChatDelPedido {
  tiendaId: string;
  conversacion: number;
  /** Los 4 últimos dígitos de ese otro número. */
  cola: string | null;
}

/**
 * Las conversaciones de otro número donde se nombra este pedido («hice el pedido #45054»): la ficha deja cambiar entre el chat del teléfono del pedido y
 * ese. Solo de la tienda del pedido y de las que la persona puede ver.
 */
export async function chatsDelPedido(ordenId: string): Promise<OtroChatDelPedido[]> {
  await requireAlgunModulo(MODULOS_DE_LISTAS);
  if (!UUID.test(String(ordenId))) return [];
  const supabase = createServiceClient();
  const pais = await getPaisActual(supabase);
  const pedido = await pedidoParaChat(supabase, ordenId, pais.id);
  if (!pedido) return [];
  const [{ data: t }, { data: o }] = await Promise.all([
    supabase.from("tiendas").select("id").eq("pais_id", pais.id).ilike("nombre", pedido.tienda).limit(1).maybeSingle(),
    supabase.from("ven_ordenes").select("numero").eq("id", ordenId).maybeSingle(),
  ]);
  const numero = String(o?.numero ?? "").replace(/^#/, "");
  if (!t || !/^\d{3,7}$/.test(numero) || (await sinAccesoATiendas(supabase, [t.id as string]))) return [];
  const { data } = await supabase.from("tienda_chat_conversaciones").select("conversacion_id, cola, telefono").eq("tienda_id", t.id).eq("pedido_citado", numero).limit(5);
  const propio = telefonoParaIcomfly(pedido.telefono, pais.codigo);
  return ((data ?? []) as { conversacion_id: number; cola: string | null; telefono: string | null }[])
    .filter((c) => !propio || (c.telefono ? c.telefono !== propio : c.cola !== propio.slice(-4)))
    .map((c) => ({ tiendaId: t.id as string, conversacion: Number(c.conversacion_id), cola: c.cola }));
}
