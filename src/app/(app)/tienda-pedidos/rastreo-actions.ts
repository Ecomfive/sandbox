"use server";

import { getUsuarioActual, type UsuarioActual } from "@/lib/auth";
import { cargarTiendasPermitidas } from "@/lib/finanzas/cargar-tiendas-permitidas";
import { puedeVerUnidad } from "@/lib/finanzas/tiendas-permitidas";
import { puedeVerPais } from "@/lib/paises-permitidos";
import { PAIS_DE_DROP } from "@/lib/plataformas";
import { createServiceClient } from "@/lib/supabase/server";
import { traerTodasLasFilas } from "@/lib/supabase/paginar";
import { apellidosParaMoovin, empresaDeEnvio, esperaTrasFallo, eventosGuardados, eventosNuevos, guiaValida, leerRastreo, NOMBRE_EMPRESA, type EmpresaRastreo, type EventoRastreo, type SituacionRastreo } from "@/lib/tienda/rastreo-cr";
import { ESTADO_DE_FASE, FASES_ABIERTAS } from "@/lib/ventas/ciclo";
import { mesCerrado } from "@/lib/ventas/operacion";

// Costa Rica (19 dic 2026, pedido de Hernán): el estado del envío leído de la página de rastreo de la transportadora (Wyn, Moovin, Puerta a Puerta) con la extensión del Chrome de
// quien lo pide. La extensión lee y el servidor guarda: lo último leído y sus movimientos (`ven_rastreos`, migración 1047), una línea en el historial del pedido cuando cambia lo que dice
// la transportadora y, si lo da por entregado, el pedido pasa a «entregada» (como lo hace iComfly). Desde la ficha (botón «Actualizar desde …») o la actualización automática de Logística.

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const MODULOS = ["tienda-pedidos", "tienda-confirmacion", "tienda-logistica"];
const SIN_MIGRACION = "Falta correr la migración 1047 (rastreo de transportadoras) en Supabase.";
const falta = (m: string | undefined) => /ven_rastreos|ven_tomar_rastreo|schema cache|does not exist/i.test(m ?? "");
const edita = (u: UsuarioActual) => MODULOS.some((m) => u.modulos.includes(m) && !u.modulosSoloLectura.includes(m));
/** Un pedido leído hace menos que esto no se vuelve a leer en la automática. */
const CADA_MIN = 120;

export interface DatosRastreo {
  ordenId: string;
  numero: string;
  empresa: EmpresaRastreo;
  guia: string;
  apellidos: string[];
}

export interface RastreoGuardado {
  empresa: EmpresaRastreo;
  guia: string;
  estado: string | null;
  situacion: SituacionRastreo | null;
  eventos: EventoRastreo[];
  leidoEn: string | null;
  leidoPor: string | null;
  ultimoError: string | null;
}

interface OrdenCr {
  id: string;
  numero: string;
  fase: string;
  fecha: string;
  congelada: boolean;
  guia: string | null;
  transportista: string | null;
  cliente: string | null;
}

/** El pedido, si es de una tienda de Costa Rica que la persona puede ver. */
async function ordenDeCostaRica(usuario: UsuarioActual, ordenId: string): Promise<OrdenCr | { error: string }> {
  if (!UUID.test(String(ordenId ?? ""))) return { error: "Pedido no válido." };
  const supabase = createServiceClient();
  const { data: o } = await supabase.from("ven_ordenes").select("id, numero, fase, fecha, congelada, guia, transportista, unidad_id, fin_unidades(pais_id, clase), ven_ordenes_clientes(nombre)").eq("id", ordenId).maybeSingle();
  const unidad = (o ? (Array.isArray(o.fin_unidades) ? o.fin_unidades[0] : o.fin_unidades) : null) as { pais_id: string; clase: string } | null;
  if (!o || !unidad || unidad.clase !== "tienda") return { error: "No se encontró el pedido." };
  if (!puedeVerUnidad(await cargarTiendasPermitidas(), (o.unidad_id as string | null) ?? null)) return { error: "No se encontró el pedido." };
  const { data: pais } = await supabase.from("paises").select("codigo").eq("id", unidad.pais_id).maybeSingle();
  if (pais?.codigo !== PAIS_DE_DROP) return { error: "El rastreo por transportadora es solo para los pedidos de Costa Rica." };
  if (usuario.paisesPermitidos !== null && !puedeVerPais(usuario.paisesPermitidos, PAIS_DE_DROP)) return { error: "No se encontró el pedido." };
  const cli = (Array.isArray(o.ven_ordenes_clientes) ? o.ven_ordenes_clientes[0] : o.ven_ordenes_clientes) as { nombre: string | null } | null;
  return { id: o.id as string, numero: String(o.numero ?? ""), fase: String(o.fase ?? ""), fecha: String(o.fecha ?? ""), congelada: o.congelada === true, guia: (o.guia as string | null) ?? null, transportista: (o.transportista as string | null) ?? null, cliente: cli?.nombre ?? null };
}

function datosDe(o: OrdenCr): DatosRastreo | { error: string } {
  const guia = guiaValida(o.guia);
  if (!guia) return { error: "Este pedido todavía no tiene guía de Drop." };
  const empresa = empresaDeEnvio(o.transportista, guia);
  if (!empresa) return { error: `No se sabe rastrear la transportadora «${o.transportista ?? "sin nombre"}».` };
  return { ordenId: o.id, numero: o.numero, empresa, guia, apellidos: empresa === "moovin" ? apellidosParaMoovin(o.cliente) : [] };
}

/** Con qué buscar el pedido en la página de su transportadora (la ficha lo pide al pulsar «Actualizar desde …»). */
export async function datosParaRastrear(ordenId: string): Promise<DatosRastreo | { error: string }> {
  const usuario = await getUsuarioActual();
  if (!usuario || !edita(usuario)) return { error: "No tienes permiso para actualizar pedidos." };
  const o = await ordenDeCostaRica(usuario, ordenId);
  if ("error" in o) return o;
  return datosDe(o);
}

/** Lo último que se leyó de la transportadora de un pedido (para la ficha). null si nunca se leyó o falta la migración. */
export async function rastreoGuardado(ordenId: string): Promise<RastreoGuardado | null> {
  if (!UUID.test(String(ordenId ?? ""))) return null;
  const usuario = await getUsuarioActual();
  if (!usuario) return null;
  const supabase = createServiceClient();
  const { data, error } = await supabase.from("ven_rastreos").select("empresa, guia, estado, situacion, eventos, leido_en, leido_por_nombre, ultimo_error").eq("orden_id", ordenId).maybeSingle();
  if (error || !data || (!data.leido_en && !data.ultimo_error)) return null;
  return {
    empresa: data.empresa as EmpresaRastreo,
    guia: String(data.guia ?? ""),
    estado: (data.estado as string | null) ?? null,
    situacion: (data.situacion as SituacionRastreo | null) ?? null,
    eventos: eventosGuardados(data.eventos),
    leidoEn: (data.leido_en as string | null) ?? null,
    leidoPor: (data.leido_por_nombre as string | null) ?? null,
    ultimoError: (data.ultimo_error as string | null) ?? null,
  };
}

export type ResultadoGuardar = { ok: true; rastreo: RastreoGuardado; nuevos: number; entregado: boolean; texto: string } | { error: string };

/** Guarda lo que la extensión leyó de la página de la transportadora. Solo acepta la guía y la transportadora del pedido. */
export async function guardarRastreo(ordenId: string, empresa: string, guia: string, datos: unknown): Promise<ResultadoGuardar> {
  const usuario = await getUsuarioActual();
  if (!usuario || !edita(usuario)) return { error: "No tienes permiso para actualizar pedidos." };
  const o = await ordenDeCostaRica(usuario, ordenId);
  if ("error" in o) return o;
  const d = datosDe(o);
  if ("error" in d) return d;
  if (d.empresa !== empresa || d.guia !== guiaValida(guia)) return { error: "La guía o la transportadora no son las del pedido." };
  const r = leerRastreo(d.empresa, d.guia, datos);
  if (!r) return { error: `No se entendió lo que respondió ${NOMBRE_EMPRESA[d.empresa]}.` };
  const supabase = createServiceClient();
  const { data: antes, error: eLeer } = await supabase.from("ven_rastreos").select("estado, situacion, eventos, leido_en").eq("orden_id", o.id).maybeSingle();
  if (eLeer) return { error: falta(eLeer.message) ? SIN_MIGRACION : eLeer.message };
  const previos = antes?.leido_en ? eventosGuardados(antes.eventos) : [];
  const nuevos = eventosNuevos(previos, r.eventos);
  const quien = (usuario.nombre || usuario.email || "Alguien").trim();
  const ahora = new Date().toISOString();
  const { error } = await supabase.from("ven_rastreos").upsert(
    { orden_id: o.id, empresa: r.empresa, guia: r.guia, estado: r.estado, situacion: r.situacion, eventos: r.eventos, leido_en: ahora, leido_por: usuario.id, leido_por_nombre: quien, fallos: 0, ultimo_error: null, proximo_intento: null, reservado_hasta: null, reservado_por: null, actualizado_en: ahora },
    { onConflict: "orden_id" },
  );
  if (error) return { error: falta(error.message) ? SIN_MIGRACION : error.message };
  const nombre = NOMBRE_EMPRESA[r.empresa];
  // Una línea en el historial del pedido cuando cambia lo que dice la transportadora (no en cada lectura).
  if (antes?.estado !== r.estado || antes?.situacion !== r.situacion) {
    const ultimo = r.eventos[r.eventos.length - 1];
    await supabase.from("ven_orden_eventos").insert({ orden_id: o.id, tipo: "nota", detalle: `${nombre}: ${r.estado}${ultimo?.detalle && ultimo.detalle !== r.estado ? ` · ${ultimo.detalle}` : ""} (rastreo de la guía ${r.guia})`.slice(0, 500), usuario: `Rastreo · ${quien}` });
  }
  let entregado = false;
  if (r.situacion === "entregado" && (FASES_ABIERTAS as string[]).includes(o.fase) && !o.congelada) {
    const { data: cierres } = await supabase.from("ven_cierres").select("periodo");
    if (!mesCerrado(o.fecha, ((cierres ?? []) as { periodo: string }[]).map((c) => c.periodo))) {
      const { data: h } = await supabase
        .from("ven_ordenes")
        .update({ fase: "entregada", estado_entrega: ESTADO_DE_FASE.entregada, entregada_en: ahora, actualizado_en: ahora })
        .eq("id", o.id)
        .eq("fase", o.fase)
        .select("id");
      if (h?.length) {
        entregado = true;
        await supabase.from("ven_orden_eventos").insert({ orden_id: o.id, tipo: "fase", fase_antes: o.fase, fase_despues: "entregada", detalle: `Entregada: ${nombre} la da por entregada (rastreo de la guía)`, usuario: `Rastreo · ${quien}` });
      }
    }
  }
  const rastreo: RastreoGuardado = { empresa: r.empresa, guia: r.guia, estado: r.estado, situacion: r.situacion, eventos: r.eventos, leidoEn: ahora, leidoPor: quien, ultimoError: null };
  const texto = `${nombre} dice: ${r.estado}${nuevos.length && previos.length ? ` (${nuevos.length === 1 ? "1 movimiento nuevo" : `${nuevos.length} movimientos nuevos`})` : ""}.${entregado ? " El pedido pasó a «entregado»." : ""}`;
  return { ok: true, rastreo, nuevos: nuevos.length, entregado, texto };
}

/** No se pudo leer (verificación, guía no encontrada, sin respuesta): se anota y se reintenta más tarde (30 min, 1 h, 2 h… hasta 12 h). */
export async function fallarRastreo(ordenId: string, motivo: string): Promise<{ ok: true } | { error: string }> {
  const usuario = await getUsuarioActual();
  if (!usuario || !edita(usuario)) return { error: "No tienes permiso para actualizar pedidos." };
  const o = await ordenDeCostaRica(usuario, ordenId);
  if ("error" in o) return o;
  const d = datosDe(o);
  if ("error" in d) return d;
  const supabase = createServiceClient();
  const { data: antes, error: eLeer } = await supabase.from("ven_rastreos").select("fallos").eq("orden_id", o.id).maybeSingle();
  if (eLeer) return { error: falta(eLeer.message) ? SIN_MIGRACION : eLeer.message };
  const fallos = ((antes?.fallos as number | null) ?? 0) + 1;
  const { error } = await supabase
    .from("ven_rastreos")
    .upsert({ orden_id: o.id, empresa: d.empresa, guia: d.guia, fallos, ultimo_error: String(motivo ?? "").replace(/\s+/g, " ").slice(0, 240) || "No se pudo leer.", proximo_intento: new Date(Date.now() + esperaTrasFallo(fallos)).toISOString(), reservado_hasta: null, reservado_por: null, actualizado_en: new Date().toISOString() }, { onConflict: "orden_id" });
  if (error) return { error: falta(error.message) ? SIN_MIGRACION : error.message };
  return { ok: true };
}

export type SiguienteRastreo = { datos: DatosRastreo; pendientes: number } | { nada: true; pendientes: number } | { error: string };

/**
 * La actualización automática (Logística de Costa Rica): el siguiente pedido sin entregar con guía, del más viejo al más nuevo, que nadie más esté leyendo, que no se haya leído en las
 * últimas 2 horas y que no espere un reintento. Lo reserva unos minutos para que otro Chrome no lo tome. `tiendaId`: solo esa tienda (la elegida en Logística).
 */
/** `descansan`: las transportadoras que pidieron esperar (Wyn limita las consultas seguidas, 19 dic 2026): se siguen las demás mientras tanto. */
export async function siguienteRastreo(tiendaId: string | null, descansan: string[] = []): Promise<SiguienteRastreo> {
  const usuario = await getUsuarioActual();
  if (!usuario || !edita(usuario)) return { error: "No tienes permiso para actualizar pedidos." };
  if (usuario.paisesPermitidos !== null && !puedeVerPais(usuario.paisesPermitidos, PAIS_DE_DROP)) return { error: "No tienes acceso a Costa Rica." };
  const supabase = createServiceClient();
  const { data: pais } = await supabase.from("paises").select("id").eq("codigo", PAIS_DE_DROP).maybeSingle();
  if (!pais) return { error: "No está Costa Rica." };
  const { data: unidades } = await supabase.from("fin_unidades").select("id, nombre").eq("pais_id", pais.id as string).eq("clase", "tienda");
  const permitidas = await cargarTiendasPermitidas();
  let ids = ((unidades ?? []) as { id: string; nombre: string }[]).filter((u) => puedeVerUnidad(permitidas, u.id));
  if (tiendaId) {
    if (!UUID.test(tiendaId)) return { error: "Tienda no válida." };
    const { data: t } = await supabase.from("tiendas").select("nombre").eq("id", tiendaId).maybeSingle();
    const { mismaTiendaUnidad } = await import("@/lib/tienda/ordenes-finanzas");
    ids = t ? ids.filter((u) => mismaTiendaUnidad(t.nombre as string, u.nombre)) : [];
  }
  if (!ids.length) return { nada: true, pendientes: 0 };
  const filas = await traerTodasLasFilas<{ id: string; fecha: string; guia: string | null; transportista: string | null; congelada: boolean | null }>((d, h) =>
    supabase
      .from("ven_ordenes")
      .select("id, fecha, guia, transportista, congelada")
      .in("unidad_id", ids.map((u) => u.id))
      .in("fase", ["confirmada", "despachada", "fallida"])
      .not("guia", "is", null)
      .order("fecha", { ascending: true })
      .order("id")
      .range(d, h),
  );
  const fuera = new Set(Array.isArray(descansan) ? descansan.filter((e) => typeof e === "string") : []);
  const todas = filas.filter((f) => !f.congelada && empresaDeEnvio(f.transportista, f.guia) && guiaValida(f.guia));
  // Las que descansan no se toman, pero sí cuentan en «faltan».
  const todos = todas.map((f) => f.id);
  const candidatos = todas.filter((f) => !fuera.has(empresaDeEnvio(f.transportista, f.guia) as string)).map((f) => f.id);
  if (!todos.length) return { nada: true, pendientes: 0 };
  const { data: tomado, error } = candidatos.length
    ? await supabase.rpc("ven_tomar_rastreo", { p_candidatos: candidatos.slice(0, 2000), p_usuario: usuario.id, p_cada_min: CADA_MIN })
    : { data: null, error: null };
  if (error) return { error: falta(error.message) ? SIN_MIGRACION : error.message };
  // Cuántos faltan por leer en esta vuelta (sin lectura reciente ni reintento pendiente), para el contador.
  const { data: recientes } = await supabase
    .from("ven_rastreos")
    .select("orden_id, leido_en, proximo_intento")
    .in("orden_id", todos.slice(0, 2000))
    .or(`leido_en.gte.${new Date(Date.now() - CADA_MIN * 60_000).toISOString()},proximo_intento.gte.${new Date().toISOString()}`);
  const pendientes = Math.max(0, todos.length - (recientes?.length ?? 0));
  if (!tomado) return { nada: true, pendientes };
  const o = await ordenDeCostaRica(usuario, tomado as string);
  if ("error" in o) return o;
  const d = datosDe(o);
  if ("error" in d) return d;
  return { datos: d, pendientes };
}
