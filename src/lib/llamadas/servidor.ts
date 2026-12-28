import type { SupabaseClient } from "@supabase/supabase-js";
import { desfaseDeZona, emparejarLlamadas, filasHistorial, textoZadarma, type FilaHistorial } from "./historial";
import { apiZadarma, type CuentaZadarma } from "./zadarma";

// El historial de Zadarma en el sistema (19 dic 2026, pedido de Hernán: «que ya salgan en el registro dentro de la ficha»):
// 1) las llamadas que salieron del sistema («Llamar») se completan con lo que dice Zadarma (si contestó, cuánto duró);
// 2) las que las asesoras hicieron directo desde el teléfono web de Zadarma se traen también, con el pedido de ese número. Zadarma no sabe qué asesora fue (todas usan la misma
//    SIP), así que esas salen como «Teléfono web».
// Zadarma deja pedir su historial pocas veces por minuto: se pide como mucho una vez por minuto por país. La primera vez trae los últimos 30 días.

export const SIN_MIGRACION_LLAMADAS = "Falta correr la migración 1056 (registro de llamadas) en Supabase.";
export const faltaTablaLlamadas = (m: string | undefined) => /ven_llamadas|schema cache|does not exist/i.test(m ?? "");

const ultimaVez = new Map<string, number>();
const DIA = 86400000;
export const cola8 = (t: string | null | undefined) => String(t ?? "").replace(/\D/g, "").slice(-8);

/** Un pedido encontrado por el teléfono de su cliente, con su tienda (`fin_unidades`) para saber quién lo puede ver. */
export interface PedidoDeTelefono {
  id: string;
  numero: string;
  fecha: number;
  unidadId?: string | null;
}

/** Los pedidos del país por los últimos 8 dígitos del teléfono (los de los últimos 120 días), para saber de qué pedido es cada llamada. */
export async function pedidosPorTelefono(supabase: SupabaseClient, codigoPais: string, colas: Set<string>): Promise<Map<string, PedidoDeTelefono[]>> {
  const mapa = new Map<string, PedidoDeTelefono[]>();
  if (!colas.size) return mapa;
  const { data: pais } = await supabase.from("paises").select("id").eq("codigo", codigoPais).maybeSingle();
  if (!pais) return mapa;
  const desde = new Date(Date.now() - 120 * DIA).toISOString().slice(0, 10);
  for (let pagina = 0; pagina < 15; pagina++) {
    const { data, error } = await supabase
      .from("ven_ordenes")
      .select("id, numero, fecha, unidad_id, fin_unidades!inner(pais_id, clase), ven_ordenes_clientes!inner(telefono)")
      .eq("fin_unidades.pais_id", pais.id)
      .eq("fin_unidades.clase", "tienda")
      .gte("fecha", desde)
      .order("fecha", { ascending: false })
      .range(pagina * 1000, pagina * 1000 + 999);
    if (error || !data?.length) break;
    for (const o of data) {
      const c = (Array.isArray(o.ven_ordenes_clientes) ? o.ven_ordenes_clientes[0] : o.ven_ordenes_clientes) as { telefono?: string | null } | null;
      const k = cola8(c?.telefono);
      if (k.length < 8 || !colas.has(k)) continue;
      const lista = mapa.get(k) ?? [];
      lista.push({ id: o.id as string, numero: String(o.numero ?? "").replace(/^#+/, ""), fecha: Date.parse(String(o.fecha)) || 0, unidadId: (o.unidad_id as string | null) ?? null });
      mapa.set(k, lista);
    }
    if (data.length < 1000) break;
  }
  return mapa;
}

/** El pedido de una llamada: el último que hizo ese número antes de la llamada (o el primero después, si la llamada fue antes). */
export function pedidoDeLlamada(pedidos: PedidoDeTelefono[] | undefined, instante: number) {
  if (!pedidos?.length) return null;
  const antes = pedidos.filter((p) => p.fecha <= instante).sort((a, b) => b.fecha - a.fecha);
  return antes[0] ?? [...pedidos].sort((a, b) => a.fecha - b.fecha)[0];
}

async function historial(cuenta: CuentaZadarma, desde: number, hasta: number): Promise<FilaHistorial[]> {
  const zona = await apiZadarma<{ unixtime?: number; datetime?: string }>(cuenta, "/v1/info/timezone/").catch(() => null);
  const desfase = desfaseDeZona(zona);
  const filas: FilaHistorial[] = [];
  for (let pagina = 0; pagina < 3; pagina++) {
    const r = await apiZadarma<{ stats?: unknown[] }>(cuenta, "/v1/statistics/", {
      start: textoZadarma(desde, desfase),
      end: textoZadarma(hasta, desfase),
      skip: String(pagina * 1000),
      limit: "1000",
    });
    const lote = r.stats ?? [];
    filas.push(...filasHistorial(lote, desfase));
    if (lote.length < 1000) break;
  }
  return filas;
}

export async function completarLlamadas(supabase: SupabaseClient, cuenta: CuentaZadarma): Promise<void> {
  const ahora = Date.now();
  if (ahora - (ultimaVez.get(cuenta.pais) ?? 0) < 60000) return;
  ultimaVez.set(cuenta.pais, ahora);
  const [{ data: abiertas, error }, { data: ultima }] = await Promise.all([
    supabase
      .from("ven_llamadas")
      .select("id, telefono, solicitada_en")
      .eq("pais_codigo", cuenta.pais)
      .eq("estado", "solicitada")
      .is("zadarma_id", null)
      .gte("solicitada_en", new Date(ahora - 3 * DIA).toISOString())
      .limit(300),
    supabase.from("ven_llamadas").select("inicio").eq("pais_codigo", cuenta.pais).not("zadarma_id", "is", null).order("inicio", { ascending: false }).limit(1),
  ]);
  if (error) return;
  const pendientes = (abiertas ?? []).map((l) => ({ id: l.id as string, telefono: String(l.telefono ?? ""), solicitadaMs: Date.parse(l.solicitada_en as string) }));
  const ultimaMs = ultima?.[0]?.inicio ? Date.parse(ultima[0].inicio as string) : null;
  // Desde la última llamada ya traída (con 2 horas de margen) o, la primera vez, 30 días; y nunca después de la llamada del sistema más vieja sin completar.
  const desde = Math.min(ultimaMs !== null ? ultimaMs - 2 * 3600000 : ahora - 30 * DIA, ...pendientes.map((p) => p.solicitadaMs - 5 * 60000));
  try {
    const filas = await historial(cuenta, Math.max(desde, ahora - 30 * DIA), ahora + 5 * 60000);
    const momento = new Date().toISOString();
    // 1) Las del sistema.
    const pares = emparejarLlamadas(pendientes, filas);
    await Promise.all(
      [...pares].map(([id, f]) =>
        supabase
          .from("ven_llamadas")
          .update({ zadarma_id: f.id, sip: f.sip, inicio: new Date(f.inicio).toISOString(), duracion: f.duracion, disposicion: f.disposicion, costo: f.costo, sincronizada_en: momento })
          .eq("id", id),
      ),
    );
    // 2) Las del teléfono web: las que no son del sistema y no están ya en el registro (llamadas a teléfonos, no entre extensiones).
    const usadas = new Set([...pares.values()].map((f) => f.id));
    const candidatas = filas.filter((f) => !usadas.has(f.id) && f.para.length >= 8);
    if (!candidatas.length) return;
    const ya = new Set<string>();
    for (let i = 0; i < candidatas.length; i += 300) {
      const { data } = await supabase
        .from("ven_llamadas")
        .select("zadarma_id")
        .eq("pais_codigo", cuenta.pais)
        .in(
          "zadarma_id",
          candidatas.slice(i, i + 300).map((f) => f.id),
        );
      (data ?? []).forEach((d) => ya.add(String(d.zadarma_id)));
    }
    const nuevas = candidatas.filter((f) => !ya.has(f.id));
    if (!nuevas.length) return;
    const pedidos = await pedidosPorTelefono(supabase, cuenta.pais, new Set(nuevas.map((f) => cola8(f.para))));
    const filasNuevas = nuevas.map((f) => {
      const p = pedidoDeLlamada(pedidos.get(cola8(f.para)), f.inicio);
      return {
        pais_codigo: cuenta.pais,
        orden_id: p?.id ?? null,
        numero_pedido: p?.numero ?? null,
        telefono: f.para,
        sip: f.sip,
        usuario_nombre: null,
        solicitada_en: new Date(f.inicio).toISOString(),
        estado: "solicitada",
        zadarma_id: f.id,
        inicio: new Date(f.inicio).toISOString(),
        duracion: f.duracion,
        disposicion: f.disposicion,
        costo: f.costo,
        sincronizada_en: momento,
      };
    });
    for (let i = 0; i < filasNuevas.length; i += 200) {
      const lote = filasNuevas.slice(i, i + 200);
      const { error: e } = await supabase.from("ven_llamadas").insert(lote);
      // Si otra pestaña metió alguna a la vez (el índice único lo frena), se meten una por una.
      if (e) for (const f of lote) await supabase.from("ven_llamadas").insert(f);
    }
  } catch {
    // Sin historial esta vez (límite de Zadarma u otra cosa): se completa en la próxima.
  }
}
