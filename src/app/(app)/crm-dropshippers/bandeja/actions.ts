"use server";

import { credenciales } from "@/lib/espacios/credenciales";
import { headers } from "next/headers";
import { after } from "next/server";
import { getUsuarioActual } from "@/lib/auth";
import { registrarAuditoria } from "@/lib/auditoria";
import { accesoCrm, supervisaArea, pierdeLoBorrado, type AccesoCrm, type AreaCrm } from "@/lib/crm/areas";
import { conPredeterminadaPrimero, esNumeroDeLaEmpresa, esPlantillaPredeterminada, sugeridoParaVariable } from "@/lib/whatsapp/interno";
import { getPaisActual } from "@/lib/pais";
import { esAdministrador } from "@/lib/permisos/acceso";
import { nombreArchivoSeguro, rutaEnCarpeta } from "@/lib/seguridad/ruta-almacen";
import { createServiceClient } from "@/lib/supabase/server";
import { enviarPlantillaWhatsapp, enviarTextoWhatsapp } from "@/lib/whatsapp/api";
import { enlacesPeligrosos } from "@/lib/whatsapp/enlaces";
import { avisoNumerosAjenos } from "@/lib/whatsapp/numeros-propios";
import { avisarBandeja } from "@/lib/whatsapp/aviso-bandeja";
import { detectarArchivoWhatsapp, MAX_BYTES_ENVIO } from "@/lib/whatsapp/archivos";
import { resumenMensaje } from "@/lib/whatsapp/extraer";
import { chatVisibleParaAtencion, mensajeVisibleParaAtencion } from "@/lib/whatsapp/borrados-atencion";
import { corteDeBorradoEnApp, mensajesEliminadosEnWhatsapp, mensajesOcultos } from "@/lib/whatsapp/ocultos";
import { etiquetaDeVariable, rellenar, resolverVariables } from "@/lib/whatsapp/plantillas";
import { COLUMNAS_PLANTILLA, type PlantillaGuardada } from "@/lib/whatsapp/plantillas-servidor";
import { claves360, urlWebhook360 } from "@/lib/whatsapp/proveedor";
import { claveWebhookParaVariable } from "@/lib/whatsapp/webhook-360";
import { minutosVentana } from "@/lib/whatsapp/ventana";
import { avisoSupervision, BUCKET_ARCHIVOS, chatParaEnviar, mandarMedioGuardado, MAX_PIE, NOMBRE_AREA, permisoDeSubida } from "./enviar-medio";
import { obtenerDatosCrm } from "../datos-crm";
import type { FilaCaso, FilaDropshipper } from "../def-crm";
import { areasDe, cargarBandeja, cargarConversacion, conversacionPermitida, usuarioBandeja, type DatosBandeja, type MensajeVista, type ResumenDropshipper, type VistaPreviaMensaje } from "./datos-bandeja";
import { accionBandejaBloqueada, soloSuyosYLibres } from "@/lib/crm/permisos-bandeja";
import { avisarPaseDeArea } from "@/lib/crm/aviso-pase-area";
import { crearTareasDeChat } from "@/lib/crm/tareas-ia-servidor";

/** WhatsApp acepta hasta 4096 caracteres por mensaje de texto. */
const MAX_TEXTO = 4096;

/** Lo que lleva la ficha del CRM junto al chat (29 oct 2026): el dropshipper con sus cifras del país elegido, sus casos y el acceso. */
export interface FichaCrmChat {
  d: FilaDropshipper;
  casos: FilaCaso[];
  hoy: string;
  codigoPais: string;
  acceso: AccesoCrm;
}

/**
 * La ficha del CRM del dropshipper de un chat, para la ventana del chat de la Bandeja. La pide quien puede ver la Bandeja (el CRM se
 * abre con los mismos módulos), y es la misma ficha que ve en el CRM: cifras del país elegido arriba, casos de ese país.
 */
export async function fichaCrmDelChat(dropshipperId: string): Promise<FichaCrmChat | { error: string }> {
  const u = await usuarioBandeja(false);
  if (!u) return { error: "No tienes acceso." };
  const supabase = createServiceClient();
  const pais = await getPaisActual(supabase);
  const acceso = accesoCrm(u);
  const datos = await obtenerDatosCrm(supabase, pais.id, areasDe(u), dropshipperId, soloSuyosYLibres(u));
  const d = datos.dropshippers[0];
  if (!d) return { error: "No se encontró el dropshipper." };
  return { d, casos: datos.casos, hoy: datos.hoy, codigoPais: pais.codigo, acceso };
}

/** La lista de conversaciones, para refrescar la bandeja cada pocos segundos. */
export async function obtenerBandeja(): Promise<DatosBandeja | { error: string }> {
  const u = await usuarioBandeja(false);
  if (!u) return { error: "No tienes acceso." };
  return (await cargarBandeja(createServiceClient(), u)) ?? { error: "Falta correr la migración 0158 (WhatsApp)." };
}

/**
 * Los últimos mensajes del dropshipper por WhatsApp, para su ficha del CRM: su conversación más reciente en los números que ve la
 * persona. Solo mira: no la marca leída (eso pasa al abrirla en la bandeja). `null` si nunca escribió.
 */
export async function ultimosMensajesDropshipper(
  dropshipperId: string,
): Promise<{ conversacionId: string; numero: string; mensajes: MensajeVista[]; ultimoEntranteEn: string | null; noLeidos: number } | null | { error: string }> {
  const u = await usuarioBandeja(false);
  if (!u) return { error: "No tienes acceso." };
  if (!/^[0-9a-f-]{36}$/i.test(dropshipperId)) return null;
  const supabase = createServiceClient();
  let consulta = supabase
    .from("whatsapp_conversaciones")
    .select("id, no_leidos, ultimo_entrante_en, ultimo_mensaje_en, whatsapp_numeros(nombre)")
    .eq("dropshipper_id", dropshipperId)
    .in("area", areasDe(u))
    // Lo oculto (0172) no sale, como en la bandeja.
    .is("oculta_en", null);
  // Con «los suyos y los libres», el chat que lleva otra persona no se muestra (la misma regla de la bandeja; auditoría de seguridad, 18 nov 2026).
  const suyos = soloSuyosYLibres(u);
  if (suyos) consulta = consulta.or(`asignada_a.is.null,asignada_a.eq.${suyos}`);
  const { data: c, error } = await consulta.order("ultimo_mensaje_en", { ascending: false, nullsFirst: false }).limit(1).maybeSingle();
  if (error || !c) return null;
  const sinBorrados = pierdeLoBorrado(accesoCrm(u));
  // A quien tiene solo Atención, el chat borrado en la app sin mensajes después no le sale, como en la bandeja.
  if (sinBorrados && !chatVisibleParaAtencion((c.ultimo_mensaje_en as string | null) ?? null, await corteDeBorradoEnApp(supabase, c.id as string))) return null;
  const numero = c.whatsapp_numeros as unknown as { nombre: string } | { nombre: string }[];
  const { mensajes } = await cargarConversacion(supabase, c.id as string, null, undefined, undefined, sinBorrados);
  return {
    conversacionId: c.id as string,
    numero: (Array.isArray(numero) ? numero[0]?.nombre : numero?.nombre) ?? "WhatsApp",
    mensajes: mensajes.slice(-4),
    ultimoEntranteEn: (c.ultimo_entrante_en as string | null) ?? null,
    noLeidos: Number(c.no_leidos ?? 0),
  };
}

/**
 * Los últimos mensajes de un chat para la vista previa que se despliega al pasar el cursor por la lista (29 oct 2026). **Solo mira**: no marca el chat como leído
 * (eso pasa al abrirlo). Lo que se autorizó ocultar no sale.
 */
export async function vistaPreviaChat(id: string, cantidad = 3): Promise<{ mensajes: VistaPreviaMensaje[] } | { error: string }> {
  const u = await usuarioBandeja(false);
  if (!u) return { error: "No tienes acceso." };
  const supabase = createServiceClient();
  if (!(await conversacionPermitida(supabase, id, u))) return { error: "Esa conversación no existe o no es de tu área." };
  const n = Math.min(8, Math.max(1, Math.floor(Number(cantidad)) || 3));
  // A quien tiene solo Atención no le salen los mensajes eliminados en WhatsApp ni lo de antes de que se borrara el chat (`pierdeLoBorrado`).
  const sinBorrados = pierdeLoBorrado(accesoCrm(u));
  const [r, ocultos, eliminados, corte] = await Promise.all([
    supabase.from("whatsapp_mensajes").select("id, direccion, tipo, texto, momento").eq("conversacion_id", id).order("momento", { ascending: false }).limit(n + 6),
    mensajesOcultos(supabase, id),
    sinBorrados ? mensajesEliminadosEnWhatsapp(supabase, id) : Promise.resolve(new Set<string>()),
    sinBorrados ? corteDeBorradoEnApp(supabase, id) : Promise.resolve(null),
  ]);
  if (r.error) return { error: "No se pudieron leer los mensajes." };
  const mensajes: VistaPreviaMensaje[] = (r.data ?? [])
    .filter((m) => !ocultos.has(m.id as string) && (!sinBorrados || mensajeVisibleParaAtencion({ id: m.id as string, momento: m.momento as string }, eliminados, corte)))
    .slice(0, n)
    .reverse()
    .map((m) => {
      const texto = resumenMensaje(m.tipo as string, (m.texto as string | null) ?? null);
      return { id: m.id as string, direccion: m.direccion as VistaPreviaMensaje["direccion"], texto: texto.length > 500 ? `${texto.slice(0, 500)}…` : texto, momento: m.momento as string };
    });
  return { mensajes };
}

/**
 * Los mensajes de una conversación y su dropshipper. Al abrirla (o mientras está abierta) queda leída, **solo si es del área propia** de
 * quien la abre: un supervisor (Comercial mirando Atención, Dirección mirando las dos) la ve sin marcarla, y Atención no se entera.
 */
export async function abrirConversacion(id: string): Promise<{ mensajes: MensajeVista[]; hayAnteriores: boolean; dropshipper: ResumenDropshipper | null } | { error: string }> {
  const u = await usuarioBandeja(false);
  if (!u) return { error: "No tienes acceso." };
  const supabase = createServiceClient();
  const c = await conversacionPermitida(supabase, id, u);
  if (!c) return { error: "Esa conversación no existe o no es de tu área." };
  if (!supervisaArea(accesoCrm(u), c.area)) await supabase.from("whatsapp_conversaciones").update({ no_leidos: 0 }).eq("id", id).gt("no_leidos", 0);
  return cargarConversacion(supabase, id, c.dropshipperId, undefined, undefined, pierdeLoBorrado(accesoCrm(u)));
}

/** «Ver mensajes anteriores»: los 300 de antes de `antesDe` (un chat importado del celular puede tener años de mensajes). */
export async function mensajesAnteriores(id: string, antesDe: string): Promise<{ mensajes: MensajeVista[]; hayAnteriores: boolean } | { error: string }> {
  const u = await usuarioBandeja(false);
  if (!u) return { error: "No tienes acceso." };
  if (Number.isNaN(Date.parse(String(antesDe)))) return { error: "Fecha no válida." };
  const supabase = createServiceClient();
  if (!(await conversacionPermitida(supabase, id, u))) return { error: "Esa conversación no existe o no es de tu área." };
  const { mensajes, hayAnteriores } = await cargarConversacion(supabase, id, null, new Date(antesDe).toISOString(), undefined, pierdeLoBorrado(accesoCrm(u)));
  return { mensajes, hayAnteriores };
}

/**
 * Responde por WhatsApp con texto libre. Solo dentro de las 24 h desde el último mensaje del dropshipper (regla de Meta); pasado ese
 * plazo hace falta una plantilla aprobada. Queda en la conversación con quién lo mandó, y si nadie la llevaba, la toma quien responde.
 */
/** Además del ok, el mensaje guardado: la bandeja cambia por él el que mostró al momento de tocar enviar. */
export async function enviarWhatsapp(id: string, texto: string): Promise<{ ok: true; mensajeId: string; momento: string } | { error: string }> {
  const u = await usuarioBandeja(true);
  if (!u) return { error: "No tienes permiso para escribir en el CRM." };
  const bloqueo = accionBandejaBloqueada(u, "responder");
  if (bloqueo) return { error: bloqueo };
  const cuerpo = String(texto ?? "").trim();
  if (!cuerpo) return { error: "Escribe el mensaje." };
  if (cuerpo.length > MAX_TEXTO) return { error: `El mensaje es muy largo (máximo ${MAX_TEXTO} caracteres).` };
  // Un enlace peligroso (imita a Dropi o a un banco, IP, un .apk…) no sale a un cliente, ni copiado de otro chat.
  const bloqueado = enlacesPeligrosos(cuerpo)[0];
  if (bloqueado) return { error: `No se manda: «${bloqueado.texto}» es un enlace peligroso. ${bloqueado.motivos[0] ?? ""}`.trim() };
  const supabase = createServiceClient();
  // Solo se comparten los números de WhatsApp de la empresa (31 oct 2026, pedido de Hernán).
  const ajenos = await avisoNumerosAjenos(supabase, cuerpo);
  if (ajenos) return { error: `No se manda: ${ajenos}` };
  const c = await conversacionPermitida(supabase, id, u, true);
  if (!c) return { error: "Esa conversación no existe o no es de tu área." };
  const supervisando = avisoSupervision(u, c);
  if (supervisando) return { error: supervisando };
  if (minutosVentana(c.ultimoEntranteEn) <= 0) return { error: "Pasaron más de 24 h desde su último mensaje: por WhatsApp solo se le puede escribir con una plantilla aprobada." };
  const r = await enviarTextoWhatsapp({ phoneNumberId: c.phoneNumberId, numero: c.numeroEmpresa }, c.telefono, cuerpo);
  if ("error" in r) return { error: r.error };
  const ahora = new Date().toISOString();
  const autor = u.nombre || u.email;
  const { data: guardado, error } = await supabase
    .from("whatsapp_mensajes")
    .insert({
      conversacion_id: id,
      direccion: "saliente",
      tipo: "texto",
      texto: cuerpo,
      wa_id: r.waId,
      estado: "enviado",
      autor_id: u.id,
      autor_nombre: autor,
      momento: ahora,
    })
    .select("id")
    .single();
  // Ya salió por WhatsApp: si no se pudo anotar, se avisa (no se reintenta, para no mandarlo dos veces).
  if (error || !guardado) return { error: "Se envió, pero no se pudo guardar en el historial. Recarga la bandeja." };
  await supabase
    .from("whatsapp_conversaciones")
    .update({ ultimo_mensaje_en: ahora, ultimo_texto: resumenMensaje("texto", cuerpo), ultimo_de: "saliente", no_leidos: 0, ...(c.asignadaA ? {} : { asignada_a: u.id }) })
    .eq("id", id);
  await avisarBandeja();
  return { ok: true, mensajeId: guardado.id as string, momento: ahora };
}

/**
 * Primer paso de mandar un archivo (foto, audio, video o documento, 29 oct 2026): da el permiso firmado para que el navegador lo suba directo al almacenamiento (una acción del
 * servidor no admite archivos grandes). Todavía no se manda nada: `enviarArchivoPorWhatsapp` revisa el contenido y lo manda.
 */
export async function prepararEnvioArchivo(id: string, nombre: string, tamano: number): Promise<{ ruta: string; token: string } | { error: string }> {
  const e = await chatParaEnviar(id, "archivos");
  if ("error" in e) return e;
  if (!Number.isFinite(tamano) || tamano <= 0) return { error: "El archivo está vacío." };
  if (tamano > MAX_BYTES_ENVIO) return { error: `El archivo pesa más de ${MAX_BYTES_ENVIO / 1024 / 1024} MB.` };
  const ruta = `${id}/enviados/${crypto.randomUUID()}-${nombreArchivoSeguro(nombre)}`;
  const permiso = await permisoDeSubida(e.supabase, ruta);
  if ("error" in permiso) return permiso;
  return { ruta, token: permiso.token };
}

/**
 * Segundo paso: manda por WhatsApp el archivo que el navegador ya subió. Se revisa **por su contenido** que sea algo que WhatsApp acepta (`detectarArchivoWhatsapp`), se sube a
 * WhatsApp, se manda con su texto al pie (menos el audio) y queda en el chat. Si algo falla, el archivo subido se borra.
 */
export async function enviarArchivoPorWhatsapp(id: string, ruta: string, nombre: string, texto: string): Promise<{ ok: true } | { error: string }> {
  const e = await chatParaEnviar(id, "archivos");
  if ("error" in e) return e;
  const { supabase } = e;
  if (!rutaEnCarpeta(ruta, `${id}/enviados/`)) return { error: "Archivo no válido." };
  const quitar = () => supabase.storage.from(BUCKET_ARCHIVOS).remove([ruta]);

  const { data: archivo, error: errorBajada } = await supabase.storage.from(BUCKET_ARCHIVOS).download(ruta);
  if (errorBajada || !archivo) return { error: "El archivo no llegó. Inténtalo de nuevo." };
  if (archivo.size > MAX_BYTES_ENVIO) {
    await quitar();
    return { error: `El archivo pesa más de ${MAX_BYTES_ENVIO / 1024 / 1024} MB.` };
  }
  const bytes = new Uint8Array(await archivo.arrayBuffer());
  const nombreMostrado = String(nombre ?? "").replace(/[\\/\u0000-\u001f]/g, "").trim().slice(-120) || "archivo";
  const clase = detectarArchivoWhatsapp(bytes, nombreMostrado);
  if ("error" in clase) {
    await quitar();
    return { error: clase.error };
  }
  const pie = String(texto ?? "").trim().slice(0, MAX_PIE);
  return mandarMedioGuardado(e, { bytes, nombre: nombreMostrado, pie, ruta, tipo: clase.tipo, mime: clase.mime });
}

/** Una nota privada en la conversación: la ve el equipo, nunca el dropshipper (no sale por WhatsApp). */
export async function notaWhatsapp(id: string, texto: string): Promise<{ ok: true; mensajeId: string; momento: string } | { error: string }> {
  const u = await usuarioBandeja(true);
  if (!u) return { error: "No tienes permiso para escribir en el CRM." };
  const bloqueo = accionBandejaBloqueada(u, "notas");
  if (bloqueo) return { error: bloqueo };
  const cuerpo = String(texto ?? "").trim();
  if (!cuerpo) return { error: "Escribe la nota." };
  if (cuerpo.length > MAX_TEXTO) return { error: `La nota es muy larga (máximo ${MAX_TEXTO} caracteres).` };
  const supabase = createServiceClient();
  if (!(await conversacionPermitida(supabase, id, u, true))) return { error: "Esa conversación no existe o no es de tu área." };
  const momento = new Date().toISOString();
  const { data: guardada, error } = await supabase
    .from("whatsapp_mensajes")
    .insert({ conversacion_id: id, direccion: "nota", tipo: "texto", texto: cuerpo, estado: "enviado", autor_id: u.id, autor_nombre: u.nombre || u.email, momento })
    .select("id")
    .single();
  if (error || !guardada) return { error: "No se pudo guardar la nota." };
  await avisarBandeja();
  return { ok: true, mensajeId: guardada.id as string, momento };
}

/** Marca la conversación resuelta (sale de «Sin responder» aunque tenga no leídos) o la vuelve a abrir. Un mensaje nuevo la reabre sola. */
export async function cambiarEstadoConversacion(id: string, estado: "abierta" | "resuelta"): Promise<{ ok: true } | { error: string }> {
  const u = await usuarioBandeja(true);
  if (!u) return { error: "No tienes permiso para escribir en el CRM." };
  const bloqueo = accionBandejaBloqueada(u, "resolver");
  if (bloqueo) return { error: bloqueo };
  if (estado !== "abierta" && estado !== "resuelta") return { error: "Estado no válido." };
  const supabase = createServiceClient();
  if (!(await conversacionPermitida(supabase, id, u, true))) return { error: "Esa conversación no existe o no es de tu área." };
  const { error } = await supabase.from("whatsapp_conversaciones").update({ estado, ...(estado === "resuelta" ? { no_leidos: 0 } : {}) }).eq("id", id);
  if (error) return { error: "No se pudo cambiar." };
  await registrarAuditoria({ accion: estado === "resuelta" ? "resolver_chat_whatsapp" : "reabrir_chat_whatsapp", entidad: "whatsapp_conversaciones", entidadId: id });
  // Al cerrar un chat, la IA revisa si quedó algo prometido o pedido sin entregar y lo anota como tarea (3 dic 2026), sin hacer esperar a la persona.
  if (estado === "resuelta")
    after(async () => {
      const { data: c } = await supabase.from("whatsapp_conversaciones").select("id, dropshipper_id, asignada_a, area").eq("id", id).maybeSingle();
      if (!c || c.area === "direccion") return;
      // Se marca como leído (sin la migración 0999 la columna no existe: no pasa nada).
      await supabase.from("whatsapp_conversaciones").update({ tareas_ia_en: new Date().toISOString() }).eq("id", id);
      if ((await crearTareasDeChat(supabase, c)) > 0) await avisarBandeja();
    });
  return { ok: true };
}

/**
 * «Marcar como no leído» / «Marcar como leído» (clic derecho en un chat de la lista, 29 oct 2026). No leído deja el contador en 1 como mínimo; el estado del chat no cambia
 * (uno resuelto sigue resuelto). El contador es del chat, no de cada persona (lo ve todo el equipo), así que pide poder escribir en su área (auditoría de seguridad, 18 nov 2026).
 */
export async function marcarChatLeido(id: string, leido: boolean): Promise<{ ok: true } | { error: string }> {
  const u = await usuarioBandeja(true);
  if (!u) return { error: "No tienes permiso para escribir en el CRM." };
  const supabase = createServiceClient();
  if (!(await conversacionPermitida(supabase, id, u, true))) return { error: "Esa conversación no existe o no es de tu área." };
  if (leido) {
    const { error } = await supabase.from("whatsapp_conversaciones").update({ no_leidos: 0 }).eq("id", id).gt("no_leidos", 0);
    if (error) return { error: "No se pudo marcar como leído." };
    await registrarAuditoria({ accion: "marcar_leido_whatsapp", entidad: "whatsapp_conversaciones", entidadId: id });
    return { ok: true };
  }
  const { data } = await supabase.from("whatsapp_conversaciones").select("no_leidos").eq("id", id).maybeSingle();
  const { error } = await supabase.from("whatsapp_conversaciones").update({ no_leidos: Math.max(1, Number(data?.no_leidos ?? 0)) }).eq("id", id);
  if (error) return { error: "No se pudo marcar como no leído." };
  await registrarAuditoria({ accion: "marcar_no_leido_whatsapp", entidad: "whatsapp_conversaciones", entidadId: id });
  return { ok: true };
}


/**
 * «Pasar a otra área» (un solo número para todo el equipo, migración 0168): el chat pasa a Atención, Comercial o Dirección y deja de
 * verlo quien no ve esa área. Pide poder escribir en el área donde está; queda una nota en el chat con quién lo pasó, y la auditoría.
 */
export async function pasarConversacionDeArea(id: string, area: string): Promise<{ ok: true } | { error: string }> {
  const u = await usuarioBandeja(true);
  if (!u) return { error: "No tienes permiso para escribir en el CRM." };
  const bloqueo = accionBandejaBloqueada(u, "pasar-area");
  if (bloqueo) return { error: bloqueo };
  if (!Object.hasOwn(NOMBRE_AREA, area)) return { error: "Área no válida." };
  const destino = area as AreaCrm;
  const supabase = createServiceClient();
  const c = await conversacionPermitida(supabase, id, u, true);
  if (!c) return { error: "Esa conversación no existe o no es de tu área." };
  if (c.area === destino) return { ok: true };
  const { error } = await supabase.from("whatsapp_conversaciones").update({ area: destino }).eq("id", id);
  if (error) return { error: "No se pudo pasar el chat." };
  const autor = u.nombre || u.email;
  await supabase.from("whatsapp_mensajes").insert({
    conversacion_id: id,
    direccion: "nota",
    tipo: "texto",
    texto: `${autor} pasó este chat de ${NOMBRE_AREA[c.area]} a ${NOMBRE_AREA[destino]}.`,
    estado: "enviado",
    autor_id: u.id,
    autor_nombre: autor,
  });
  await registrarAuditoria({ accion: "pasar_area_whatsapp", entidad: "whatsapp_conversaciones", entidadId: id, detalle: `${NOMBRE_AREA[c.area]} → ${NOMBRE_AREA[destino]}` });
  // El aviso a quienes tienen esa área como suya (17 nov 2026, pedido de Hernán: que Comercial se entere cuando Atención le pasa un chat).
  const { data: chat } = await supabase.from("whatsapp_conversaciones").select("nombre_perfil, dropshippers(nombre)").eq("id", id).maybeSingle();
  const ds = chat?.dropshippers as { nombre: string } | { nombre: string }[] | null | undefined;
  const nombreChat = (Array.isArray(ds) ? ds[0]?.nombre : ds?.nombre) ?? (chat?.nombre_perfil as string | null) ?? "un dropshipper";
  await avisarPaseDeArea(supabase, { conversacionId: id, nombreChat, desde: NOMBRE_AREA[c.area], hacia: destino, nombreHacia: NOMBRE_AREA[destino], autorId: u.id, autorNombre: autor });
  await avisarBandeja();
  return { ok: true };
}

/**
 * Archiva un chat o lo saca del archivo (17 nov 2026, pedido de Hernán para Comercial; migración 0314). Archivado no sale en las listas ni en el
 * tablero, solo en «Archivadas», y queda resuelto; cuando el cliente vuelve a escribir, sale solo del archivo (`whatsapp_registrar_entrante`).
 * Lo puede hacer quien puede marcar resuelto (lo afinado: «resolver»).
 */
export async function archivarConversacion(id: string, archivar: boolean): Promise<{ ok: true } | { error: string }> {
  const u = await usuarioBandeja(true);
  if (!u) return { error: "No tienes permiso para escribir en el CRM." };
  const bloqueo = accionBandejaBloqueada(u, "resolver");
  if (bloqueo) return { error: bloqueo };
  const supabase = createServiceClient();
  if (!(await conversacionPermitida(supabase, id, u, true))) return { error: "Esa conversación no existe o no es de tu área." };
  const cambios = archivar
    ? { archivada_en: new Date().toISOString(), archivada_por: u.id, estado: "resuelta", no_leidos: 0 }
    : { archivada_en: null, archivada_por: null };
  const { error } = await supabase.from("whatsapp_conversaciones").update(cambios).eq("id", id);
  if (error) return { error: /archivada/i.test(error.message) ? "Falta correr la migración 0314 (archivar chats) en la base." : "No se pudo cambiar." };
  await registrarAuditoria({ accion: archivar ? "archivar_chat_whatsapp" : "desarchivar_chat_whatsapp", entidad: "whatsapp_conversaciones", entidadId: id });
  await avisarBandeja();
  return { ok: true };
}

/**
 * Marca (o desmarca) que este chat se borró en la app de WhatsApp Business. **No borra nada**: el historial se queda en el sistema y los chats no se
 * pueden borrar (disparador de la migración 0171). Meta no avisa cuando se borra un chat entero en la app, así que lo marca una persona; queda una nota
 * en el chat con quién lo hizo y la auditoría.
 */
export async function marcarChatBorradoEnApp(id: string, borrado: boolean): Promise<{ ok: true } | { error: string }> {
  const u = await usuarioBandeja(true);
  if (!u) return { error: "No tienes permiso para escribir en el CRM." };
  const supabase = createServiceClient();
  if (!(await conversacionPermitida(supabase, id, u, true))) return { error: "Esa conversación no existe o no es de tu área." };
  const autor = u.nombre || u.email;
  const { error } = await supabase
    .from("whatsapp_conversaciones")
    .update(borrado ? { borrada_en_app_en: new Date().toISOString(), borrada_en_app_por: autor } : { borrada_en_app_en: null, borrada_en_app_por: null })
    .eq("id", id);
  if (error) return { error: /borrada_en_app/.test(error.message) ? "Falta correr la migración 0171 (los chats no se borran)." : "No se pudo marcar el chat." };
  await supabase.from("whatsapp_mensajes").insert({
    conversacion_id: id,
    direccion: "nota",
    tipo: "texto",
    texto: borrado ? `${autor} marcó este chat como borrado en la app de WhatsApp Business.` : `${autor} quitó la marca de «borrado en la app de WhatsApp Business».`,
    estado: "enviado",
    autor_id: u.id,
    autor_nombre: autor,
  });
  await registrarAuditoria({ accion: "marcar_chat_borrado_app", entidad: "whatsapp_conversaciones", entidadId: id, detalle: borrado ? "Marcado como borrado en la app" : "Marca quitada" });
  return { ok: true };
}

/** «Tomar» la conversación: queda a cargo de quien la toma (o se suelta, con `soltar`). */
export async function tomarConversacion(id: string, soltar = false): Promise<{ ok: true } | { error: string }> {
  const u = await usuarioBandeja(true);
  if (!u) return { error: "No tienes permiso para escribir en el CRM." };
  const bloqueo = accionBandejaBloqueada(u, "tomar");
  if (bloqueo) return { error: bloqueo };
  const supabase = createServiceClient();
  if (!(await conversacionPermitida(supabase, id, u, true))) return { error: "Esa conversación no existe o no es de tu área." };
  const { error } = await supabase.from("whatsapp_conversaciones").update({ asignada_a: soltar ? null : u.id }).eq("id", id);
  if (error) return { error: "No se pudo cambiar." };
  await registrarAuditoria({ accion: soltar ? "soltar_chat_whatsapp" : "tomar_chat_whatsapp", entidad: "whatsapp_conversaciones", entidadId: id });
  return { ok: true };
}

/**
 * «Intervenir» (supervisión, 29 oct 2026): quien supervisa un chat de un área de abajo lo toma para responderle al dropshipper. Queda a su
 * cargo (sale «la lleva …») y una nota en el chat lo dice, así quien lo atendía sabe que alguien más está respondiendo.
 */
export async function intervenirConversacion(id: string): Promise<{ ok: true } | { error: string }> {
  const u = await usuarioBandeja(true);
  if (!u) return { error: "No tienes permiso para escribir en el CRM." };
  const bloqueo = accionBandejaBloqueada(u, "tomar");
  if (bloqueo) return { error: bloqueo };
  const supabase = createServiceClient();
  const c = await conversacionPermitida(supabase, id, u, true);
  if (!c) return { error: "Esa conversación no existe o no es de tu área." };
  if (!supervisaArea(accesoCrm(u), c.area)) return { error: "Este chat es de tu panel: respóndelo directo." };
  if (c.asignadaA === u.id) return { ok: true };
  const { error } = await supabase.from("whatsapp_conversaciones").update({ asignada_a: u.id }).eq("id", id);
  if (error) return { error: "No se pudo intervenir." };
  const autor = u.nombre || u.email;
  await supabase.from("whatsapp_mensajes").insert({
    conversacion_id: id,
    direccion: "nota",
    tipo: "texto",
    texto: `${autor} intervino en este chat.`,
    estado: "enviado",
    autor_id: u.id,
    autor_nombre: autor,
  });
  await registrarAuditoria({ accion: "intervenir_whatsapp", entidad: "whatsapp_conversaciones", entidadId: id, detalle: `Panel de ${NOMBRE_AREA[c.area]}` });
  await avisarBandeja();
  return { ok: true };
}

/**
 * Registra en 360dialog la dirección del webhook del sistema (`/api/whatsapp/360dialog/<clave>`), para que le mande los
 * mensajes: en cada número con su clave cargada (`D360_API_KEY` y las `D360_API_KEY_<número>`). Auditoría de seguridad, 7 dic 2026: un número
 * con su palabra propia (`D360_WEBHOOK_CLAVE_<número>`) se registra con ella; los demás, con la compartida (`D360_WEBHOOK_CLAVE`). Solo quien administra el sistema (Usuarios y roles, con edición). La dirección es la del sitio desde donde se pulsa
 * el botón, o `D360_WEBHOOK_BASE` si está puesta.
 */
export async function conectarWebhook360(): Promise<{ ok: true } | { error: string }> {
  const u = await getUsuarioActual();
  if (!u || !esAdministrador(u)) return { error: "Solo quien administra el sistema puede conectar el webhook." };
  const claves = await claves360();
  const env = await credenciales();
  if (!claves.length) return { error: "Falta la clave de 360dialog (D360_API_KEY) en el servidor." };
  const palabras = new Map(claves.map(({ variable }) => [variable, claveWebhookParaVariable(variable, env)]));
  if ([...palabras.values()].some((p) => !p)) return { error: "Falta la palabra secreta del webhook (D360_WEBHOOK_CLAVE, de 16 caracteres o más) en el servidor." };
  const h = await headers();
  const host = h.get("x-forwarded-host") ?? h.get("host");
  const base = process.env.D360_WEBHOOK_BASE?.replace(/\/+$/, "") || (host ? `https://${host}` : null);
  if (!base || !/^https:\/\//.test(base)) return { error: "No se pudo saber la dirección del sistema." };
  const fallas: string[] = [];
  for (const { variable, config } of claves) {
    const clave = palabras.get(variable)!.clave;
    let r: Response;
    try {
      r = await fetch(urlWebhook360(config), {
        method: "POST",
        headers: { "D360-API-KEY": config.clave, "Content-Type": "application/json" },
        body: JSON.stringify({ url: `${base}/api/whatsapp/360dialog/${encodeURIComponent(clave)}` }),
        signal: AbortSignal.timeout(15_000),
      });
    } catch {
      fallas.push(`${variable}: no se pudo conectar con 360dialog`);
      continue;
    }
    if (r.status === 401 || r.status === 403) fallas.push(`${variable}: 360dialog rechazó la clave`);
    else if (!r.ok) fallas.push(`${variable}: 360dialog no aceptó el webhook (código ${r.status})`);
  }
  await registrarAuditoria({
    accion: "conectar_webhook_360dialog",
    entidad: "whatsapp_conversaciones",
    detalle: `${claves.length - fallas.length} de ${claves.length} números${claves[0].config.sandbox ? " (sandbox)" : ""}`,
  });
  return fallas.length ? { error: `${fallas.join(". ")}. Revisa esas claves en el servidor.` } : { ok: true };
}

/** Una plantilla aprobada, lista para mandarle a esta persona: con lo que el sistema ya sabe de ella en cada variable y lo que falta escribir. */
export interface PlantillaParaEnviar {
  id: string;
  nombre: string;
  /** La categoría que le puso Meta. */
  categoria: string;
  encabezado: string | null;
  cuerpo: string;
  pie: string | null;
  botones: string[];
  /** El valor de cada variable ({{1}}, {{2}}…): el que el sistema sabe, o vacío si se escribe al enviar. */
  valores: string[];
  /** Qué variables se escriben al enviar, y cómo se llaman. */
  manual: boolean[];
  etiquetas: string[];
  /** Ya se le mandó esta misma plantilla en las últimas 24 h. */
  yaEnviada: boolean;
  /** La que se ofrece primero: en un «WhatsApp interno», «Primer contacto con permiso» (`primer_contacto`). */
  predeterminada: boolean;
  /** Lo que ya se sabe de cada variable que se escribe al enviar (en la predeterminada, el nombre del asesor); vacío si no se sabe. */
  sugeridos: string[];
}

type UnoDs<T> = T | T[] | null;

/** El nombre y la tienda de la persona del chat, para llenar las variables: su ficha del CRM o, si no está, el nombre de su perfil de WhatsApp. */
async function personaDeLaConversacion(supabase: ReturnType<typeof createServiceClient>, id: string): Promise<{ nombre: string | null; tienda: string | null }> {
  const { data } = await supabase.from("whatsapp_conversaciones").select("nombre_perfil, dropshippers(nombre, tiendas, tienda)").eq("id", id).maybeSingle();
  const ds = data?.dropshippers as UnoDs<{ nombre: string | null; tiendas: string[] | null; tienda: string | null }> | undefined;
  const d = Array.isArray(ds) ? (ds[0] ?? null) : (ds ?? null);
  // El nombre que alguien le puso al chat (migración 0179) manda sobre el de la ficha y el del perfil de WhatsApp; aparte porque sin la migración la columna no existe.
  const { data: propio } = await supabase.from("whatsapp_conversaciones").select("nombre_personalizado").eq("id", id).maybeSingle();
  const personalizado = ((propio?.nombre_personalizado as string | null | undefined) ?? "").trim() || null;
  return { nombre: personalizado ?? d?.nombre ?? (data?.nombre_perfil as string | null) ?? null, tienda: d?.tiendas?.[0] ?? d?.tienda ?? null };
}

/** Las plantillas que Meta aprobó, con sus datos ya llenos para este chat (para «Enviar plantilla»). */
export async function plantillasParaConversacion(id: string): Promise<{ plantillas: PlantillaParaEnviar[] } | { error: string }> {
  const u = await usuarioBandeja(true);
  if (!u) return { error: "No tienes permiso para escribir en el CRM." };
  const supabase = createServiceClient();
  const chat = await conversacionPermitida(supabase, id, u, true);
  if (!chat) return { error: "Esa conversación no existe o no es de tu área." };
  const { data, error } = await supabase.from("whatsapp_plantillas").select(COLUMNAS_PLANTILLA).eq("estado", "aprobada").order("nombre");
  if (error) return { error: "Falta correr la migración 0170 (plantillas de WhatsApp)." };
  const aprobadas = (data ?? []) as PlantillaGuardada[];
  if (!aprobadas.length) return { plantillas: [] };
  const persona = await personaDeLaConversacion(supabase, id);
  // «WhatsApp interno»: si el teléfono del chat es otro número de la empresa, la plantilla «Primer contacto con permiso» sale primero y con el nombre de quien escribe ya puesto.
  const { data: numerosEmpresa } = await supabase.from("whatsapp_numeros").select("numero").eq("activo", true);
  const interno = esNumeroDeLaEmpresa(chat.telefono, (numerosEmpresa ?? []) as { numero: string | null }[]);
  const desde = new Date(Date.now() - 24 * 3_600_000).toISOString();
  const { data: previas } = await supabase
    .from("whatsapp_mensajes")
    .select("plantilla_id")
    .eq("conversacion_id", id)
    .eq("direccion", "saliente")
    .gte("momento", desde)
    .in("plantilla_id", aprobadas.map((p) => p.id));
  const yaMandadas = new Set((previas ?? []).map((m) => m.plantilla_id as string));
  const lista = aprobadas.map((p) => {
      const variables = p.variables ?? [];
      // Lo que se llena solo con la ficha; si el chat no tiene ese dato (sin nombre ni ficha), se escribe al enviar en vez de bloquear la plantilla.
      const delCrm = variables.map((v) => {
        if (v.campo === "manual") return "";
        const r = resolverVariables([v], persona);
        return "valores" in r ? r.valores[0] : "";
      });
      return {
        id: p.id,
        nombre: p.nombre,
        categoria: p.categoria_actual ?? p.categoria,
        encabezado: p.encabezado,
        cuerpo: p.cuerpo,
        pie: p.pie,
        botones: p.botones ?? [],
        valores: delCrm,
        manual: variables.map((v, i) => v.campo === "manual" || !delCrm[i]),
        etiquetas: variables.map((v, i) => (v.campo === "manual" ? v.etiqueta?.trim() || "" : delCrm[i] ? "" : etiquetaDeVariable(v, i))),
        yaEnviada: yaMandadas.has(p.id),
        predeterminada: esPlantillaPredeterminada(p.nombre, interno),
        sugeridos: variables.map((v) => (v.campo === "manual" ? sugeridoParaVariable(v.etiqueta, esPlantillaPredeterminada(p.nombre, interno), u.nombre || "") : "")),
      };
    });
  return { plantillas: conPredeterminadaPrimero(lista) };
}

/**
 * Le manda una plantilla aprobada a esta persona (la única forma de escribirle pasadas 24 h de su último mensaje). Los datos de su ficha
 * llenan las variables; las «manual» se escriben al enviar (`manuales`, una por variable, en orden). No se manda la misma plantilla dos
 * veces a la misma persona en 24 h: repetir un mensaje es lo que más reportes causa.
 */
export async function enviarPlantillaConversacion(id: string, plantillaId: string, manuales: string[]): Promise<{ ok: true } | { error: string }> {
  const u = await usuarioBandeja(true);
  if (!u) return { error: "No tienes permiso para escribir en el CRM." };
  const bloqueo = accionBandejaBloqueada(u, "responder");
  if (bloqueo) return { error: bloqueo };
  if (!/^[0-9a-f-]{36}$/i.test(String(plantillaId))) return { error: "Plantilla no válida." };
  const supabase = createServiceClient();
  const c = await conversacionPermitida(supabase, id, u, true);
  if (!c) return { error: "Esa conversación no existe o no es de tu área." };
  const supervisando = avisoSupervision(u, c);
  if (supervisando) return { error: supervisando };
  const { data } = await supabase.from("whatsapp_plantillas").select(COLUMNAS_PLANTILLA).eq("id", plantillaId).maybeSingle();
  const p = data as PlantillaGuardada | null;
  if (!p) return { error: "La plantilla ya no existe." };
  if (p.estado !== "aprobada") return { error: "Meta todavía no aprobó esa plantilla (o la pausó): no se puede enviar." };
  const desde = new Date(Date.now() - 24 * 3_600_000).toISOString();
  const { count } = await supabase.from("whatsapp_mensajes").select("id", { count: "exact", head: true }).eq("conversacion_id", id).eq("direccion", "saliente").eq("plantilla_id", p.id).gte("momento", desde);
  if (count) return { error: "Ya le mandaste esta plantilla hoy. Repetirla es lo que más reportes causa: espera su respuesta." };
  const valores = resolverVariables(p.variables ?? [], await personaDeLaConversacion(supabase, id), Array.isArray(manuales) ? manuales.map(String) : []);
  if ("error" in valores) return valores;
  // Solo se comparten los números de WhatsApp de la empresa (31 oct 2026, pedido de Hernán).
  const ajenos = await avisoNumerosAjenos(supabase, valores.valores.join("\n"));
  if (ajenos) return { error: `No se manda: ${ajenos}` };
  const r = await enviarPlantillaWhatsapp({ phoneNumberId: c.phoneNumberId, numero: c.numeroEmpresa }, c.telefono, p.nombre, p.idioma, valores.valores);
  if ("error" in r) return r;
  const texto = [p.encabezado, rellenar(p.cuerpo, valores.valores)].filter(Boolean).join("\n");
  const ahora = new Date().toISOString();
  const autor = u.nombre || u.email;
  const { error } = await supabase.from("whatsapp_mensajes").insert({
    conversacion_id: id,
    direccion: "saliente",
    tipo: "plantilla",
    texto,
    wa_id: r.waId,
    estado: "enviado",
    plantilla_id: p.id,
    autor_id: u.id,
    autor_nombre: autor,
    momento: ahora,
  });
  if (error) return { error: "Se envió, pero no se pudo guardar en el historial. Recarga la bandeja." };
  await supabase
    .from("whatsapp_conversaciones")
    .update({ ultimo_mensaje_en: ahora, ultimo_texto: resumenMensaje("plantilla", texto), ultimo_de: "saliente", no_leidos: 0, ...(c.asignadaA ? {} : { asignada_a: u.id }) })
    .eq("id", id);
  await registrarAuditoria({ accion: "enviar_plantilla_whatsapp", entidad: "whatsapp_conversaciones", entidadId: id, detalle: p.nombre });
  await avisarBandeja();
  return { ok: true };
}
