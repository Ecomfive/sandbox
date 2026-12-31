"use server";

import { getUsuarioActual } from "@/lib/auth";
import { esAvisoDePantalla, HORAS_AVISOS_SIN_LEER, TIPOS_CON_AVISO_EN_PANTALLA, type AvisoEnPantalla } from "@/lib/avisos-pantalla";
import { PREFIJO_RESPONDE } from "@/lib/avisos-urgentes";
import { hrefDeAviso } from "@/lib/compras/llegadas-avisos";
import { RECIBEN_AVISOS_SEGURIDAD } from "@/lib/seguridad/avisos-seguridad-reglas";
import { createServiceClient } from "@/lib/supabase/server";

/**
 * Los avisos personales sin leer que deben salir en pantalla (17 nov 2026, pedido de Hernán). Sin `desde` (al abrir el sistema): los de las últimas 24 horas. Con `desde`: los que cayeron después.
 * Solo los del propio usuario y solo de los tipos de `TIPOS_CON_AVISO_EN_PANTALLA`. Nunca falla: sin red o sin sesión devuelve una lista vacía.
 */
export async function avisosParaPantalla(desde: string | null): Promise<{ avisos: AvisoEnPantalla[]; /** Los avisos de precio que siguen sin respuesta; null si no se pudo leer. */ preciosVivos: string[] | null; hasta: string }> {
  const hasta = new Date().toISOString();
  try {
    const usuario = await getUsuarioActual();
    if (!usuario) return { avisos: [], preciosVivos: [], hasta };
    const limite = desde && !Number.isNaN(Date.parse(desde)) ? desde : new Date(Date.now() - HORAS_AVISOS_SIN_LEER * 3_600_000).toISOString();
    const supabase = createServiceClient();
    const recibeSeguridad = RECIBEN_AVISOS_SEGURIDAD.has(usuario.id);
    // A quien ya no recibe los de seguridad, los que le quedaron sin leer se dan por leídos: no le salen ni le suman en el menú (en «Ver así» no se toca nada).
    if (!recibeSeguridad && !desde && !usuario.vistaPrevia) await supabase.from("notificaciones_usuario").update({ leida_en: hasta }).eq("usuario_id", usuario.id).eq("tipo", "seguridad").is("leida_en", null);
    const columnas = "id, tipo, titulo, texto, href, creado_en";
    // Los precios que esperan respuesta (31 dic 2026) van siempre completos: los que ya no están se quitan de la pantalla.
    const leyendoPrecios = supabase
      .from("notificaciones_usuario")
      .select(columnas)
      .eq("usuario_id", usuario.id)
      .is("leida_en", null)
      .eq("tipo", "tarea")
      .like("titulo", `${PREFIJO_RESPONDE}%`)
      .gt("creado_en", new Date(Date.now() - HORAS_AVISOS_SIN_LEER * 3_600_000).toISOString())
      .order("creado_en", { ascending: true })
      .limit(10);
    const leyendo = supabase
      .from("notificaciones_usuario")
      .select(columnas)
      .eq("usuario_id", usuario.id)
      .is("leida_en", null)
      .in("tipo", TIPOS_CON_AVISO_EN_PANTALLA.filter((t) => t !== "seguridad" || recibeSeguridad))
      .gt("creado_en", limite)
      .order("creado_en", { ascending: true })
      .limit(10);
    const [{ data }, precios] = await Promise.all([leyendo, leyendoPrecios]);
    return {
      preciosVivos: precios.error ? null : (precios.data ?? []).map((a) => a.id as string),
      avisos: [...(precios.data ?? []), ...(data ?? []).filter((a) => esAvisoDePantalla(String(a.tipo)))]
        .map((a) => ({ id: a.id as string, tipo: a.tipo as string, titulo: a.titulo as string, texto: (a.texto as string | null) ?? null, href: hrefDeAviso(a.titulo as string, a.href as string), creadoEn: a.creado_en as string })),
      hasta,
    };
  } catch {
    return { avisos: [], preciosVivos: null, hasta };
  }
}
