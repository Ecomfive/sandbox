// Avisar cuando Meta bloquea la cuenta de WhatsApp de un número (17 dic 2026). Dos caminos, los dos con la misma alerta (`whatsapp_alertas` + aviso «Para ti»):
//  1. Un mensaje que falla con el error 131031 (`avisarMensajesBloqueados`, desde el aviso de estado del webhook): sale en el momento.
//  2. La revisión diaria con la API de salud de 360dialog (`revisarSaludDeNumeros`, `GET /health_status`): avisa también de un número «limitado» antes de que
//     pase a bloqueado, y cierra la alerta cuando Meta levanta el bloqueo. Sin migración. Rutas relativas porque también puede usarse desde `scripts/`.

import type { SupabaseClient } from "@supabase/supabase-js";
import { alertaDeBloqueo, alertaDeLimitado, esCuentaBloqueada, interpretarSalud, tituloBloqueo, type SaludDeNumero } from "./cuenta-bloqueada";
import { claves360, numeroEmpresaNormal, urlBase360, variantesNumero } from "./proveedor";
import { registrarAlerta } from "./plantillas-servidor";

/** Una alerta de bloqueo no se repite en medio día aunque fallen muchos mensajes; la de «limitado», en un día. */
const MINUTOS_SIN_REPETIR_BLOQUEO = 12 * 60;
const MINUTOS_SIN_REPETIR_LIMITADO = 24 * 60;

type Obj = Record<string, unknown>;
const uno = <T,>(v: T | T[] | null | undefined): T | null => (Array.isArray(v) ? (v[0] ?? null) : (v ?? null));

/** Cómo se llama un número en los avisos: «+507 6198 6830» o, si no se conoce, «de la empresa». */
const etiquetaDeNumero = (numero: string | null | undefined): string => numeroEmpresaNormal(numero) ?? "de la empresa";

/**
 * Los mensajes que fallaron con el 131031: busca de qué número de la empresa eran y deja una alerta por número. Un fallo al avisar nunca
 * rompe el guardado del estado del mensaje.
 */
export async function avisarMensajesBloqueados(supabase: SupabaseClient, fallidos: { waId: string; error: string | null }[]): Promise<void> {
  const bloqueados = fallidos.filter((f) => esCuentaBloqueada(f.error));
  if (!bloqueados.length) return;
  try {
    const { data } = await supabase
      .from("whatsapp_mensajes")
      .select("wa_id, whatsapp_conversaciones(whatsapp_numeros(numero))")
      .in("wa_id", bloqueados.map((b) => b.waId));
    const numeros = new Set<string>();
    for (const m of (data ?? []) as Obj[]) {
      const conversacion = uno(m.whatsapp_conversaciones as Obj | Obj[] | null);
      const numero = uno(conversacion?.whatsapp_numeros as Obj | Obj[] | null);
      numeros.add(etiquetaDeNumero(numero?.numero as string | null));
    }
    if (!numeros.size) numeros.add(etiquetaDeNumero(null));
    for (const n of numeros) await registrarAlerta(supabase, alertaDeBloqueo(n, "Meta rechazó un mensaje con el error 131031 (cuenta bloqueada)"), null, MINUTOS_SIN_REPETIR_BLOQUEO);
  } catch (e) {
    console.error("WhatsApp: no se pudo avisar de la cuenta bloqueada", e instanceof Error ? e.message : e);
  }
}

export interface SaludRevisada {
  /** Cómo se llama el número en los avisos. */
  numero: string;
  estado: SaludDeNumero["estado"];
  detalle: string | null;
}

/**
 * Le pregunta a 360dialog el estado de envío de cada número con clave (`GET /health_status` con `D360-API-KEY`): bloqueado → alerta crítica, limitado → aviso, y
 * disponible → cierra la alerta de bloqueo que hubiera. El sandbox no maneja esto. Un número que no responde queda «desconocido»: no se avisa de lo que no se leyó.
 */
export async function revisarSaludDeNumeros(supabase: SupabaseClient): Promise<SaludRevisada[]> {
  const { data } = await supabase.from("whatsapp_numeros").select("numero").eq("activo", true);
  const guardados = (data ?? []).map((n) => n.numero as string);
  const resultados: SaludRevisada[] = [];
  for (const { variable, config } of await claves360()) {
    if (config.sandbox) continue;
    const digitos = variable.replace(/^D360_API_KEY_?/, "");
    const propio = digitos ? (guardados.find((g) => variantesNumero(g).includes(digitos)) ?? `+${digitos}`) : null;
    const numero = etiquetaDeNumero(propio);
    let salud: SaludDeNumero = { estado: "desconocido", detalle: null };
    try {
      const r = await fetch(`${urlBase360(config)}/health_status`, { headers: { "D360-API-KEY": config.clave }, signal: AbortSignal.timeout(10_000), cache: "no-store" });
      if (r.ok) salud = interpretarSalud(await r.json().catch(() => null));
    } catch {
      // Sin respuesta: queda «desconocido».
    }
    resultados.push({ numero, ...salud });
    if (salud.estado === "bloqueado") await registrarAlerta(supabase, alertaDeBloqueo(numero, salud.detalle), null, MINUTOS_SIN_REPETIR_BLOQUEO);
    else if (salud.estado === "limitado") await registrarAlerta(supabase, alertaDeLimitado(numero, salud.detalle), null, MINUTOS_SIN_REPETIR_LIMITADO);
    else if (salud.estado === "disponible") {
      // Meta ya lo levantó: la alerta de ese número deja de mostrarse arriba de la bandeja.
      await supabase.from("whatsapp_alertas").update({ vista_en: new Date().toISOString() }).eq("tipo", "cuenta_bloqueada").eq("titulo", tituloBloqueo(numero)).is("vista_en", null);
    }
  }
  return resultados;
}
