import "server-only";
// «El cliente pagó por adelantado» desde la app del delivery (31 dic 2026, pedido de María José): el interruptor y los avisos. La regla está en `pago-adelanto.ts`.
// Los avisos son el mismo aviso de pago por adelantado que ya recibe Conciliación (a quien edita Cobros de tiendas; a Admin y CEO solo si no hay nadie más),
// pero urgente: sale en pantalla y no se quita hasta que alguien responde. Nada de aquí lanza: el pago ya quedó guardado y sale en Cobros de tiendas.

import type { SupabaseClient } from "@supabase/supabase-js";
import { PREFIJO_ADELANTO } from "@/lib/avisos-urgentes";
import { MODULO_CONCILIA } from "@/lib/tienda/pago-anticipado";
import { personasConModulos } from "@/lib/whatsapp/personas-crm";
import { REPARTIDOR_PRUEBA, etiquetaLimpia } from "./etiquetas";
import { nombreRepartidor } from "./panel-repartidor";
import { MODULO_RESPALDO_ADELANTO, debeAvisarRespaldo, enHorarioConciliacion, etiquetaFormaAdelanto, leerModoAdelanto, type ModoAdelanto } from "./pago-adelanto";

/** Adónde lleva el aviso (y cómo se reconoce para quitarlo). */
export const hrefAdelanto = (itemId: string) => `/conciliacion-bancaria/cobros-tiendas?adelanto=${encodeURIComponent(itemId)}`;
export const HREF_FIN_SEMANA = "/conciliacion-bancaria/cobros-tiendas?adelanto=fin_semana";

/** El interruptor. Sin la migración 1276, apagado. */
export async function modoAdelanto(supabase: SupabaseClient): Promise<ModoAdelanto> {
  try {
    const { data, error } = await supabase.from("mon_config").select("adelanto_app").limit(1).maybeSingle();
    return error ? "apagado" : leerModoAdelanto(data?.adelanto_app);
  } catch {
    return "apagado";
  }
}

const esDireccion = (rol: string) => /^(admin|ceo)$/i.test(rol);

async function rolesDe(supabase: SupabaseClient, ids: string[]): Promise<Map<string, string>> {
  if (!ids.length) return new Map();
  const { data } = await supabase.from("perfiles").select("id, roles(nombre)").in("id", ids);
  return new Map((data ?? []).map((x) => [x.id as string, String((Array.isArray(x.roles) ? x.roles[0] : (x.roles as { nombre?: string } | null))?.nombre ?? "")]));
}

/** En modo prueba los avisos van solo a administradores (rol Admin): así nadie de Conciliación recibe pedidos inventados. */
async function administradores(supabase: SupabaseClient): Promise<string[]> {
  const { data } = await supabase.from("perfiles").select("id, activo, roles!inner(nombre)").eq("roles.nombre", "Admin");
  return (data ?? []).filter((x) => x.activo !== false).map((x) => x.id as string);
}

/** Quienes concilian (editan Cobros de tiendas), como el aviso de pago por adelantado de siempre. */
async function conciliacion(supabase: SupabaseClient): Promise<string[]> {
  const personas = (await personasConModulos(supabase, [MODULO_CONCILIA])).filter((x) => !x.soloLectura);
  const rol = await rolesDe(supabase, personas.map((x) => x.id));
  const trabajan = personas.filter((x) => !esDireccion(rol.get(x.id) ?? ""));
  return (trabajan.length ? trabajan : personas).map((x) => x.id);
}

/** El respaldo (Gabriela): edita `cobros-adelanto-delivery` y no concilia; sin dirección. */
async function respaldo(supabase: SupabaseClient): Promise<string[]> {
  const [suyos, concilian] = await Promise.all([personasConModulos(supabase, [MODULO_RESPALDO_ADELANTO]), personasConModulos(supabase, [MODULO_CONCILIA])]);
  const yaConcilian = new Set(concilian.filter((x) => !x.soloLectura).map((x) => x.id));
  const candidatos = suyos.filter((x) => !x.soloLectura && !yaConcilian.has(x.id));
  const rol = await rolesDe(supabase, candidatos.map((x) => x.id));
  return candidatos.filter((x) => !esDireccion(rol.get(x.id) ?? "")).map((x) => x.id);
}

export interface DatosAviso {
  itemId: string;
  numero: string;
  tienda: string | null;
  delivery: string;
  monto: number;
  forma: string;
  prueba: boolean;
}

async function insertar(supabase: SupabaseClient, ids: string[], titulo: string, texto: string, href: string, autor: string): Promise<number> {
  if (!ids.length) return 0;
  const { error } = await supabase.from("notificaciones_usuario").insert(ids.map((id) => ({ usuario_id: id, tipo: "tarea", titulo, texto, href, autor_id: null, autor_nombre: autor })));
  if (error) console.error("[adelanto delivery] aviso", error.message);
  return error ? 0 : ids.length;
}

const tituloDe = (d: DatosAviso) => `${PREFIJO_ADELANTO}: #${d.numero.replace(/^#/, "")}${d.tienda ? ` (${d.tienda})` : ""}${d.prueba ? " · PRUEBA" : ""}`;
const textoDe = (d: DatosAviso, extra = "") =>
  `${d.delivery} está esperando: $${d.monto.toFixed(2)} por ${etiquetaFormaAdelanto(d.forma).toLowerCase()}. Mira que entró y responde en Cobros de tiendas.${extra}`;

/** Lunes a viernes: el aviso a Conciliación (o, si se pidió fuera de su horario, también al respaldo de una vez). Devuelve a cuántos les llegó. */
export async function avisarAdelanto(supabase: SupabaseClient, d: DatosAviso, tambienRespaldo: boolean): Promise<number> {
  try {
    const destinos = d.prueba ? await administradores(supabase) : [...new Set([...(await conciliacion(supabase)), ...(tambienRespaldo ? await respaldo(supabase) : [])])];
    return await insertar(supabase, destinos, tituloDe(d), textoDe(d), hrefAdelanto(d.itemId), d.delivery);
  } catch (e) {
    console.error("[adelanto delivery] aviso", e instanceof Error ? e.message : e);
    return 0;
  }
}

/** Nadie respondió a tiempo: el mismo aviso al respaldo. En prueba no hay respaldo (ya lo tienen los administradores). */
export async function avisarRespaldo(supabase: SupabaseClient, d: DatosAviso): Promise<number> {
  if (d.prueba) return 0;
  try {
    return await insertar(supabase, await respaldo(supabase), tituloDe(d), textoDe(d, " Carmen todavía no responde."), hrefAdelanto(d.itemId), d.delivery);
  } catch (e) {
    console.error("[adelanto delivery] respaldo", e instanceof Error ? e.message : e);
    return 0;
  }
}

/** El lunes a primera hora: un aviso con los del fin de semana por validar. */
export async function avisarFinDeSemana(supabase: SupabaseClient, cuantos: number, prueba: boolean): Promise<number> {
  try {
    const destinos = prueba ? await administradores(supabase) : await conciliacion(supabase);
    return await insertar(
      supabase,
      destinos,
      `${PREFIJO_ADELANTO} del fin de semana: ${cuantos} por validar${prueba ? " · PRUEBA" : ""}`,
      `Los deliverys los entregaron viendo el pago en la app del banco del cliente. Mira que entró cada uno y márcalo en Cobros de tiendas.`,
      HREF_FIN_SEMANA,
      "App de los deliverys",
    );
  } catch (e) {
    console.error("[adelanto delivery] fin de semana", e instanceof Error ? e.message : e);
    return 0;
  }
}

/** Ya se respondió: se quita el aviso a todos los que lo tenían. */
export async function quitarAvisoAdelanto(supabase: SupabaseClient, href: string): Promise<void> {
  try {
    await supabase.from("notificaciones_usuario").update({ leida_en: new Date().toISOString() }).eq("href", href).is("leida_en", null);
  } catch {
    // Queda como aviso sin leer: la persona lo marca.
  }
}

/**
 * La carga programada (`/api/cron/adelantos-delivery`, cada 5 minutos de lunes a viernes de 7:00 a 16:59): el aviso al respaldo de los que nadie respondió a
 * tiempo, y el lunes (o el primer día hábil) a primera hora, el aviso a Conciliación con los del fin de semana por validar. En los del fin de semana,
 * `adelanto_respaldo_en` marca que ese aviso ya salió (no tienen respaldo). Con el interruptor apagado no hace nada.
 */
export async function repasarAdelantosDelivery(supabase: SupabaseClient, ahora = Date.now()): Promise<{ respaldo: number; finDeSemana: number } | { error: string }> {
  const modo = await modoAdelanto(supabase);
  if (modo === "apagado") return { respaldo: 0, finDeSemana: 0 };
  const { data, error } = await supabase
    .from("mon_despachos")
    .select("item_id, courier, numero_pedido, orden_id, tienda_texto, adelanto_estado, adelanto_monto, adelanto_forma, adelanto_pedido_en, adelanto_pedido_por, adelanto_respaldo_en")
    .in("adelanto_estado", ["por_confirmar", "fin_semana"])
    .is("adelanto_respaldo_en", null)
    .is("archivado_en", null)
    .limit(200);
  if (error) return { error: error.message };
  const sello = new Date(ahora).toISOString();
  let respaldo = 0;
  const finSemana: { itemId: string; prueba: boolean }[] = [];
  for (const f of (data ?? []) as Record<string, unknown>[]) {
    const prueba = nombreRepartidor(f.courier as string | null) === REPARTIDOR_PRUEBA;
    // Con el modo de prueba, los de los deliverys reales no existen todavía (y si quedó alguno de antes, no se avisa).
    if (modo === "prueba" && !prueba) continue;
    if (f.adelanto_estado === "fin_semana") {
      if (enHorarioConciliacion(ahora)) finSemana.push({ itemId: String(f.item_id), prueba });
      continue;
    }
    if (!debeAvisarRespaldo({ estado: "por_confirmar", pedidoEn: (f.adelanto_pedido_en as string | null) ?? null, respaldoEn: null }, ahora)) continue;
    // Se marca primero: si dos corridas se cruzan, solo una avisa.
    const { data: marcado } = await supabase.from("mon_despachos").update({ adelanto_respaldo_en: sello }).eq("item_id", f.item_id as string).eq("adelanto_estado", "por_confirmar").is("adelanto_respaldo_en", null).select("item_id");
    if (!marcado?.length) continue;
    const { data: o } = f.orden_id ? await supabase.from("ven_ordenes").select("numero").eq("id", f.orden_id as string).maybeSingle() : { data: null };
    respaldo += await avisarRespaldo(supabase, {
      itemId: String(f.item_id),
      numero: String(o?.numero ?? f.numero_pedido ?? "").replace(/^#/, "") || "sin número",
      tienda: etiquetaLimpia("tienda", f.tienda_texto as string | null),
      delivery: String(f.adelanto_pedido_por ?? ""),
      monto: Number(f.adelanto_monto ?? 0),
      forma: String(f.adelanto_forma ?? ""),
      prueba,
    });
  }
  let finDeSemana = 0;
  for (const prueba of [false, true]) {
    const ids = finSemana.filter((x) => x.prueba === prueba).map((x) => x.itemId);
    if (!ids.length) continue;
    const { data: marcados } = await supabase.from("mon_despachos").update({ adelanto_respaldo_en: sello }).in("item_id", ids).eq("adelanto_estado", "fin_semana").is("adelanto_respaldo_en", null).select("item_id");
    if (marcados?.length) finDeSemana += await avisarFinDeSemana(supabase, marcados.length, prueba);
  }
  return { respaldo, finDeSemana };
}
