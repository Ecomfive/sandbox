import { normalizarTelefono } from "@/lib/crm/telefono";
import { createServiceClient } from "@/lib/supabase/server";
import { avisarBandeja } from "./aviso-bandeja";
import { avisarMensajesBloqueados } from "./cuenta-bloqueada-servidor";
import { clasificarPorTelefonos } from "./clasificar";
import { dropshipperPorTelefonos } from "./vinculo";
import { ORDEN_ESTADO, resumenMensaje, type EditadoEntrante, type EstadoEntrante, type MensajeEntrante, type RevocadoEntrante } from "./extraer";

/**
 * Guarda los mensajes que llegan por el webhook (migración 0158): cada uno en su conversación (número de la empresa + teléfono del
 * dropshipper), sin repetir los avisos que Meta manda dos veces, y enlazado con el dropshipper del CRM que tiene ese WhatsApp.
 * Con `desdeCelular` son los que el equipo mandó desde la app del celular (coexistencia, migración 0164): se guardan como salientes.
 */
export async function guardarEntrantes(mensajes: MensajeEntrante[], desdeCelular = false): Promise<void> {
  if (!mensajes.length) return;
  const supabase = createServiceClient();
  // El dropshipper de cada teléfono: el CRM guarda el WhatsApp en formato internacional (src/lib/crm/telefono.ts).
  const telefonos = [...new Set(mensajes.map((m) => normalizarTelefono(m.telefono)?.e164 ?? m.telefono))];
  // Su número principal o uno de sus otros números (migración 0177).
  const dropshipperDe = await dropshipperPorTelefonos(supabase, telefonos);
  for (const m of [...mensajes].sort((a, b) => a.momento.localeCompare(b.momento))) {
    const telefono = normalizarTelefono(m.telefono)?.e164 ?? m.telefono;
    const { error } = await supabase.rpc(desdeCelular ? "whatsapp_registrar_saliente_celular" : "whatsapp_registrar_entrante", {
      p_phone_number_id: m.phoneNumberId,
      p_numero: m.numeroEmpresa,
      p_telefono: telefono,
      ...(desdeCelular ? {} : { p_nombre_perfil: m.nombre }),
      p_dropshipper_id: dropshipperDe.get(telefono) ?? null,
      p_wa_id: m.waId,
      p_tipo: m.tipo,
      p_texto: m.texto,
      p_media_id: m.mediaId,
      p_media_mime: m.mediaMime,
      p_media_nombre: m.mediaNombre,
      p_momento: m.momento,
      p_resumen: resumenMensaje(m.tipo, m.texto),
    });
    if (error) console.error(`WhatsApp: no se pudo guardar un mensaje${desdeCelular ? " mandado desde el celular" : ""}`, m.waId, error.message);
    // Una reacción: a qué mensaje va (migración 0186), para dibujarla sobre ese mensaje. Sin la columna no pasa nada.
    else if (m.reaccionA) await supabase.from("whatsapp_mensajes").update({ reaccion_a: m.reaccionA }).eq("wa_id", m.waId);
  }
  if (!desdeCelular) await volverAMostrarSiOcultos(supabase, telefonos);
  await avisarBandeja();
  // El motivo de los chats que esperan respuesta, leído por la IA (migración 0189): la bandeja los ordena por su plazo.
  if (!desdeCelular && (await clasificarPorTelefonos(supabase, telefonos)) > 0) await avisarBandeja();
}

/**
 * Si un dropshipper escribe a un chat que se había autorizado ocultar (migración 0172), el chat vuelve a verse: nadie se queda sin ser atendido.
 * Deja una nota del sistema. Sin la migración no hace nada.
 */
async function volverAMostrarSiOcultos(supabase: ReturnType<typeof createServiceClient>, telefonos: string[]): Promise<void> {
  const { data, error } = await supabase.from("whatsapp_conversaciones").update({ oculta_en: null, oculta_por: null }).in("telefono", telefonos).not("oculta_en", "is", null).select("id");
  if (error || !data?.length) return;
  await supabase.from("whatsapp_mensajes").insert(
    data.map((c) => ({ conversacion_id: c.id as string, direccion: "nota", tipo: "texto", texto: "Volvió a escribir: el chat vuelve a verse en la bandeja.", estado: "enviado", autor_nombre: "Sistema" })),
  );
}

/** Los estados de los mensajes que mandó el equipo. Un estado nunca vuelve atrás; un «fallido» se guarda con su motivo. */
export async function guardarEstados(estados: EstadoEntrante[]): Promise<void> {
  if (!estados.length) return;
  const supabase = createServiceClient();
  for (const e of estados) {
    if (e.estado === "fallido") {
      await supabase.from("whatsapp_mensajes").update({ estado: "fallido", error: e.error }).eq("wa_id", e.waId);
      continue;
    }
    const anteriores = ORDEN_ESTADO.slice(0, ORDEN_ESTADO.indexOf(e.estado));
    await supabase.from("whatsapp_mensajes").update({ estado: e.estado }).eq("wa_id", e.waId).in("estado", anteriores);
  }
  // Un mensaje que falla con el 131031 (cuenta bloqueada por Meta) deja una alerta crítica: así se sabe al momento, no cuando alguien lo ve en un chat.
  await avisarMensajesBloqueados(supabase, estados.filter((e) => e.estado === "fallido"));
  await avisarBandeja();
}

/**
 * Aplica las ediciones: el mensaje original se queda con el texto nuevo y se guarda el primero que tuvo (`texto_antes`) y cuándo se editó (`editado_en`, migración 0191). Nada se pierde: una
 * segunda edición no pisa el `texto_antes`. Sin la migración no se cambia nada (el texto de antes se perdería); un original que el sistema no tiene se ignora.
 */
/**
 * El mensaje original al que apunta un aviso de edición o de borrado, solo si es del mismo chat (el teléfono del contacto que manda el aviso) y
 * de la misma dirección (lo suyo si lo manda el contacto, lo del equipo si es un eco). Así un aviso no cambia ni oculta mensajes de otro chat
 * ni de otra persona (auditoría de seguridad, 18 nov 2026).
 */
async function originalDelAutor(supabase: ReturnType<typeof createServiceClient>, aviso: { waIdOriginal: string; telefono: string; direccion: "entrante" | "saliente" }) {
  const { data, error } = await supabase
    .from("whatsapp_mensajes")
    .select("id, texto, texto_antes, direccion, eliminado_en_whatsapp_en, whatsapp_conversaciones!inner(telefono)")
    .eq("wa_id", aviso.waIdOriginal)
    .eq("direccion", aviso.direccion)
    .eq("whatsapp_conversaciones.telefono", aviso.telefono)
    .maybeSingle();
  return { data: data as { id: string; texto: string | null; texto_antes: string | null; eliminado_en_whatsapp_en: string | null } | null, error };
}

export async function guardarEditados(editados: EditadoEntrante[]): Promise<void> {
  if (!editados.length) return;
  const supabase = createServiceClient();
  // En el orden en que se hicieron: dos ediciones seguidas dejan la última.
  for (const e of [...editados].sort((a, b) => (a.momento < b.momento ? -1 : 1))) {
    const { data, error } = await originalDelAutor(supabase, e);
    if (error) {
      console.error("WhatsApp: no se pudo leer un mensaje editado (¿falta la migración 0191?)", e.waIdOriginal, error.message);
      continue;
    }
    if (!data || data.texto === e.texto) continue;
    const { error: falla } = await supabase
      .from("whatsapp_mensajes")
      .update({ texto: e.texto, texto_antes: data.texto_antes ?? data.texto, editado_en: e.momento })
      .eq("id", data.id);
    if (falla) console.error("WhatsApp: no se pudo guardar la edición de un mensaje", e.waIdOriginal, falla.message);
  }
  await avisarBandeja();
}

/**
 * Marca los mensajes que su autor borró «para todos» en WhatsApp. **No se borra nada**: el texto original se queda y el chat lo muestra con la marca
 * «eliminado en WhatsApp» (migración 0171). Un aviso repetido no cambia la hora de la primera marca.
 */
export async function guardarRevocados(revocados: RevocadoEntrante[]): Promise<void> {
  if (!revocados.length) return;
  const supabase = createServiceClient();
  for (const r of revocados) {
    const { data, error: errorLeer } = await originalDelAutor(supabase, r);
    if (errorLeer) console.error("WhatsApp: no se pudo leer un mensaje eliminado en WhatsApp", r.waIdOriginal, errorLeer.message);
    if (!data || data.eliminado_en_whatsapp_en) continue;
    const { error } = await supabase.from("whatsapp_mensajes").update({ eliminado_en_whatsapp_en: r.momento }).eq("id", data.id).is("eliminado_en_whatsapp_en", null);
    if (error) console.error("WhatsApp: no se pudo marcar un mensaje eliminado en WhatsApp", r.waIdOriginal, error.message);
  }
  await avisarBandeja();
}
