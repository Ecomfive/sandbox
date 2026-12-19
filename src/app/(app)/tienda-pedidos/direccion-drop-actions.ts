"use server";

import { getUsuarioActual, type UsuarioActual } from "@/lib/auth";
import { cargarTiendasPermitidas } from "@/lib/finanzas/cargar-tiendas-permitidas";
import { puedeVerUnidad } from "@/lib/finanzas/tiendas-permitidas";
import { puedeVerPais } from "@/lib/paises-permitidos";
import { PAIS_DE_DROP } from "@/lib/plataformas";
import { createServiceClient } from "@/lib/supabase/server";
import { textoDireccionCR } from "@/lib/tienda/direccion-cr";
import { mismaTiendaUnidad } from "@/lib/tienda/ordenes-finanzas";

// «Actualizar en Drop» (19 dic 2026, pedido de Hernán): los cambios de dirección de Costa Rica que faltan pasar a Drop (`ven_cambios_drop`, migración 1052) y lo que pasó al pasarlos
// con la extensión desde la pestaña de Drop (cuenta de dropshipper de la tienda). El cambio en Shopify e iComfly lo hace `cambiarDireccionCostaRica` (gestion-actions.ts).

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const MODULOS = ["tienda-pedidos", "tienda-confirmacion", "tienda-logistica"];
const SIN_MIGRACION = "Falta correr la migración 1053 (cambios de dirección en Drop) en Supabase.";
const falta = (m: string | undefined) => /ven_cambios_drop|schema cache|does not exist/i.test(m ?? "");
const edita = (u: UsuarioActual) => MODULOS.some((m) => u.modulos.includes(m) && !u.modulosSoloLectura.includes(m));
const ve = (u: UsuarioActual) => MODULOS.some((m) => u.modulos.includes(m));

export interface CambioDrop {
  id: string;
  ordenId: string;
  numero: string;
  tienda: string | null;
  provincia: string;
  canton: string;
  distrito: string | null;
  direccion: string;
  estado: "pendiente" | "aplicado" | "error" | "reemplazado";
  ultimoError: string | null;
  intentos: number;
  creadoEn: string;
  creadoPor: string | null;
  aplicadoEn: string | null;
  aplicadoPor: string | null;
  /** La dirección que tenía el sistema antes del cambio (el freno: lo que Drop tenga que no venga de aquí no se pisa). Null en cambios de antes de la migración 1055. */
  antes: { provincia: string | null; canton: string | null; distrito: string | null; direccion: string | null } | null;
  /** Alguien la cambió directo en Drop: solo se pasa con «Pasar de todas formas». */
  conflicto: boolean;
}

type Fila = Record<string, unknown>;
const aCambio = (f: Fila, tiendas: Map<string, string>): CambioDrop => ({
  id: f.id as string,
  ordenId: f.orden_id as string,
  numero: String(f.numero ?? ""),
  tienda: f.tienda_id ? (tiendas.get(f.tienda_id as string) ?? null) : null,
  provincia: String(f.provincia ?? ""),
  canton: String(f.canton ?? ""),
  distrito: (f.distrito as string | null) ?? null,
  direccion: String(f.direccion ?? ""),
  estado: f.estado as CambioDrop["estado"],
  ultimoError: (f.ultimo_error as string | null) ?? null,
  intentos: Number(f.intentos ?? 0),
  creadoEn: String(f.creado_en ?? ""),
  creadoPor: (f.creado_por_nombre as string | null) ?? null,
  aplicadoEn: (f.aplicado_en as string | null) ?? null,
  aplicadoPor: (f.aplicado_por_nombre as string | null) ?? null,
  antes: f.antes_direccion
    ? { provincia: (f.antes_provincia as string | null) ?? null, canton: (f.antes_canton as string | null) ?? null, distrito: (f.antes_distrito as string | null) ?? null, direccion: (f.antes_direccion as string | null) ?? null }
    : null,
  conflicto: f.conflicto === true,
});

/** Las tiendas de Costa Rica que la persona puede ver: id de la tienda → nombre, con el id de su unidad. */
async function tiendasCR(usuario: UsuarioActual): Promise<{ id: string; nombre: string; unidad: string | null }[] | { error: string }> {
  if (usuario.paisesPermitidos !== null && !puedeVerPais(usuario.paisesPermitidos, PAIS_DE_DROP)) return { error: "No tienes acceso a Costa Rica." };
  const supabase = createServiceClient();
  const { data: pais } = await supabase.from("paises").select("id").eq("codigo", PAIS_DE_DROP).maybeSingle();
  if (!pais) return [];
  const [{ data: tiendas }, { data: unidades }, permitidas] = await Promise.all([
    supabase.from("tiendas").select("id, nombre").eq("pais_id", pais.id as string),
    supabase.from("fin_unidades").select("id, nombre").eq("pais_id", pais.id as string).eq("clase", "tienda"),
    cargarTiendasPermitidas(),
  ]);
  return ((tiendas ?? []) as { id: string; nombre: string }[])
    .map((t) => ({ ...t, unidad: ((unidades ?? []) as { id: string; nombre: string }[]).find((u) => mismaTiendaUnidad(t.nombre, u.nombre))?.id ?? null }))
    .filter((t) => t.unidad && puedeVerUnidad(permitidas, t.unidad));
}

/** El último cambio de dirección del pedido para Drop (la ficha): el abierto o, si no hay, el último aplicado. */
// Un cambio que ya no hace falta pasar no se queda como error para siempre (19 dic 2026, Hernán: «no debería quedar como un error permanente, sino que se corrija»):
// - si el pedido ya se entregó, se devolvió o se canceló, se cierra solo;
// - si Drop ya tiene esa dirección, al reintentar queda «Pasada a Drop» (la extensión lo ve sin editar);
// - si vale lo que tiene Drop (alguien la corrigió allá) o Drop ya no deja editarlo, «Dejar como está en Drop» lo cierra.
// Cerrado = estado «reemplazado» (deja de salir), con la razón en `ultimo_error` y una línea en la cronología.
const FASES_CERRADAS: Record<string, string> = { entregada: "entregado", devuelta: "devuelto", cancelada: "cancelado" };

async function cerrarLosQueYaNoAplican(supabase: ReturnType<typeof createServiceClient>, filas: Fila[]): Promise<Set<string>> {
  const abiertas = filas.filter((f) => f.estado === "pendiente" || f.estado === "error");
  const cerradas = new Set<string>();
  if (!abiertas.length) return cerradas;
  const { data: ordenes } = await supabase.from("ven_ordenes").select("id, fase").in("id", [...new Set(abiertas.map((f) => f.orden_id as string))]);
  const fase = new Map((ordenes ?? []).map((o) => [o.id as string, String(o.fase ?? "")]));
  const ahora = new Date().toISOString();
  for (const f of abiertas) {
    const como = FASES_CERRADAS[fase.get(f.orden_id as string) ?? ""];
    if (!como) continue;
    const razon = `Se cerró solo: el pedido ya está ${como}, no hace falta pasar la dirección a Drop.`;
    const { error } = await supabase.from("ven_cambios_drop").update({ estado: "reemplazado", ultimo_error: razon, actualizado_en: ahora }).eq("id", f.id).in("estado", ["pendiente", "error"]);
    if (error) continue;
    cerradas.add(f.id as string);
    await supabase.from("ven_orden_notas").insert({ orden_id: f.orden_id, texto: razon, autor: "Sistema" });
  }
  return cerradas;
}

/** «Dejar como está en Drop»: cierra un cambio que no se va a pasar (vale lo que tiene Drop, o Drop ya no deja editarlo). Deja de salir como pendiente o con error. */
export async function dejarComoEstaEnDrop(id: string): Promise<{ ok: true } | { error: string }> {
  const usuario = await getUsuarioActual();
  if (!usuario || !edita(usuario)) return { error: "No tienes permiso para actualizar pedidos." };
  if (!UUID.test(String(id ?? ""))) return { error: "Cambio no válido." };
  const tiendas = await tiendasCR(usuario);
  if ("error" in tiendas) return tiendas;
  const supabase = createServiceClient();
  const { data: c, error } = await supabase.from("ven_cambios_drop").select("id, orden_id, tienda_id, estado").eq("id", id).maybeSingle();
  if (error) return { error: falta(error.message) ? SIN_MIGRACION : error.message };
  if (!c || !tiendas.some((t) => t.id === c.tienda_id)) return { error: "No se encontró el cambio." };
  if (!["pendiente", "error"].includes(c.estado as string)) return { ok: true };
  const quien = (usuario.nombre || usuario.email || "Alguien").trim();
  const razon = `${quien} lo dejó como está en Drop: no se pasa este cambio.`;
  const { error: e2 } = await supabase
    .from("ven_cambios_drop")
    .update({ estado: "reemplazado", ultimo_error: razon, actualizado_en: new Date().toISOString() })
    .eq("id", id)
    .in("estado", ["pendiente", "error"]);
  if (e2) return { error: e2.message };
  await supabase.from("ven_orden_notas").insert({ orden_id: c.orden_id, texto: `Dirección en Drop: se dejó la que tiene Drop (no se pasó el cambio del sistema).`, autor: quien });
  return { ok: true };
}

export async function cambioDropDeOrden(ordenId: string): Promise<{ cambio: CambioDrop | null; puedeEscribir: boolean } | { error: string }> {
  const usuario = await getUsuarioActual();
  if (!usuario || !ve(usuario)) return { error: "No tienes permiso." };
  if (!UUID.test(String(ordenId ?? ""))) return { error: "Pedido no válido." };
  const tiendas = await tiendasCR(usuario);
  if ("error" in tiendas) return tiendas;
  const supabase = createServiceClient();
  const { data, error } = await supabase.from("ven_cambios_drop").select("*").eq("orden_id", ordenId).neq("estado", "reemplazado").order("creado_en", { ascending: false }).limit(1);
  if (error) return falta(error.message) ? { cambio: null, puedeEscribir: false } : { error: error.message };
  const f = (data ?? [])[0] as Fila | undefined;
  if (f && !tiendas.some((t) => t.id === f.tienda_id)) return { cambio: null, puedeEscribir: false };
  if (f && (await cerrarLosQueYaNoAplican(supabase, [f])).has(f.id as string)) return { cambio: null, puedeEscribir: edita(usuario) };
  return { cambio: f ? aCambio(f, new Map(tiendas.map((t) => [t.id, t.nombre]))) : null, puedeEscribir: edita(usuario) };
}

/** Los cambios que faltan pasar a Drop (pendientes y con error) y los que se pasaron en las últimas 24 horas, de las tiendas de Costa Rica que la persona ve. */
export async function cambiosDropAbiertos(tiendaId: string | null): Promise<{ abiertos: CambioDrop[]; recientes: CambioDrop[]; puedeEscribir: boolean } | { error: string }> {
  const usuario = await getUsuarioActual();
  if (!usuario || !ve(usuario)) return { error: "No tienes permiso." };
  if (tiendaId !== null && !UUID.test(String(tiendaId))) return { error: "Tienda no válida." };
  const tiendas = await tiendasCR(usuario);
  if ("error" in tiendas) return tiendas;
  const ids = tiendas.filter((t) => !tiendaId || t.id === tiendaId).map((t) => t.id);
  if (!ids.length) return { abiertos: [], recientes: [], puedeEscribir: edita(usuario) };
  const supabase = createServiceClient();
  const desde = new Date(Date.now() - 24 * 3600_000).toISOString();
  const [abiertos, recientes] = await Promise.all([
    supabase.from("ven_cambios_drop").select("*").in("tienda_id", ids).in("estado", ["pendiente", "error"]).order("creado_en", { ascending: true }).limit(200),
    supabase.from("ven_cambios_drop").select("*").in("tienda_id", ids).eq("estado", "aplicado").gte("aplicado_en", desde).order("aplicado_en", { ascending: false }).limit(20),
  ]);
  const e = abiertos.error ?? recientes.error;
  if (e) return { error: falta(e.message) ? SIN_MIGRACION : e.message };
  const nombres = new Map(tiendas.map((t) => [t.id, t.nombre]));
  const cerradas = await cerrarLosQueYaNoAplican(supabase, (abiertos.data ?? []) as Fila[]);
  return { abiertos: (abiertos.data ?? []).filter((f) => !cerradas.has(f.id as string)).map((f) => aCambio(f as Fila, nombres)), recientes: (recientes.data ?? []).map((f) => aCambio(f as Fila, nombres)), puedeEscribir: edita(usuario) };
}

/** Lo que pasó al pasar un cambio a Drop con la extensión: aplicado (con lo que Drop muestra) o el error, para reintentarlo. */
export async function resultadoCambioDrop(id: string, resultado: { ok: true } | { error: string; conflicto?: boolean }): Promise<{ ok: true } | { error: string }> {
  const usuario = await getUsuarioActual();
  if (!usuario || !edita(usuario)) return { error: "No tienes permiso para actualizar pedidos." };
  if (!UUID.test(String(id ?? ""))) return { error: "Cambio no válido." };
  const tiendas = await tiendasCR(usuario);
  if ("error" in tiendas) return tiendas;
  const supabase = createServiceClient();
  const { data: c, error } = await supabase.from("ven_cambios_drop").select("*").eq("id", id).maybeSingle();
  if (error) return { error: falta(error.message) ? SIN_MIGRACION : error.message };
  if (!c || !tiendas.some((t) => t.id === c.tienda_id)) return { error: "No se encontró el cambio." };
  // Solo un cambio abierto: si mientras tanto llegó otro (reemplazado) o ya se pasó, no se toca.
  if (!["pendiente", "error"].includes(c.estado as string)) return { ok: true };
  const quien = (usuario.nombre || usuario.email || "Alguien").trim();
  const ahora = new Date().toISOString();
  const ok = resultado && typeof resultado === "object" && "ok" in resultado && resultado.ok === true;
  const motivo = ok ? null : String((resultado as { error?: unknown })?.error ?? "Drop no respondió.").slice(0, 500);
  const conflicto = !ok && (resultado as { conflicto?: unknown })?.conflicto === true;
  // `conflicto` solo existe con la migración 1055: sin ella se anota el error igual.
  const conConflicto = "conflicto" in c ? { conflicto } : {};
  const { error: e2 } = await supabase
    .from("ven_cambios_drop")
    .update(
      ok
        ? { estado: "aplicado", aplicado_en: ahora, aplicado_por_nombre: quien, ultimo_error: null, intentos: Number(c.intentos ?? 0) + 1, actualizado_en: ahora, ...("conflicto" in c ? { conflicto: false } : {}) }
        : { estado: "error", ultimo_error: motivo, intentos: Number(c.intentos ?? 0) + 1, actualizado_en: ahora, ...conConflicto },
    )
    .eq("id", id)
    .in("estado", ["pendiente", "error"]);
  if (e2) return { error: e2.message };
  const linea = ok ? `Dirección pasada a Drop${c.conflicto === true ? " (pisando la que alguien había puesto en Drop)" : ""}: ${textoDireccionCR(c as { provincia: string; canton: string; distrito: string | null; direccion: string })}` : `No se pudo pasar la dirección a Drop: ${motivo}`;
  await supabase.from("ven_orden_notas").insert({ orden_id: c.orden_id, texto: linea.slice(0, 1000), autor: quien });
  return { ok: true };
}
