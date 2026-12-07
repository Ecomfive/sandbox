"use server";

import { revalidatePath } from "next/cache";
import { getUsuarioActual, type UsuarioActual } from "@/lib/auth";
import { cargarTiendasPermitidas } from "@/lib/finanzas/cargar-tiendas-permitidas";
import { puedeVerUnidad } from "@/lib/finanzas/tiendas-permitidas";
import { puedeVerPais } from "@/lib/paises-permitidos";
import { actualizarMondayDeOrden } from "@/lib/monday/una-orden";
import { DEMASIADAS_ACCIONES, LIMITES, claveLimite } from "@/lib/seguridad/limite-reglas";
import { limitar } from "@/lib/seguridad/limite";
import { createServiceClient } from "@/lib/supabase/server";
import { traerTodasConError } from "@/lib/supabase/paginar";
import { diasParaGuia, guiasASaltar } from "@/lib/tienda/guia-rapida";
import { BUCKET_SISCORE, CARPETA_SISCORE, guardarLecturaSiscore, tiendasDeTodosLosPaises } from "@/lib/tienda/procesar-siscore";
import { tiendaDeClienteSiscore } from "@/lib/tienda/siscore";

// Pedidos de tienda › «Actualizar este pedido» (1 dic 2026, pedido de Hernán: la asesora habla con el cliente y necesita lo último que Servientrega o
// Monday tienen de ese pedido, sin esperar la lectura programada). Ciudad = Monday: se lee desde el servidor, solo los ítems de ese pedido
// (`actualizarPedidoMonday`). Interior = SISCORE: la lectura la hace la extensión «Ecomfive · Dropi» en el Chrome de la persona (SISCORE pide su sesión),
// pero solo rastrea esa guía (`prepararActualizarGuia` da la dirección de subida y las demás guías como «saltadas»; `terminarActualizarGuia` guarda).
// Solo lectura de Monday y de SISCORE.

const MODULOS = ["tienda-pedidos", "tienda-confirmacion", "tienda-logistica"];
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const VIVA_MS = 2 * 60_000;
const edita = (u: UsuarioActual) => MODULOS.some((m) => u.modulos.includes(m) && !u.modulosSoloLectura.includes(m));

/** La persona puede ver y modificar el pedido (módulo, tienda y país) y el pedido es de una tienda. */
async function contexto(ordenId: string): Promise<{ usuario: UsuarioActual; unidadId: string } | { error: string }> {
  const usuario = await getUsuarioActual();
  if (!usuario || !edita(usuario)) return { error: "No tienes permiso para actualizar este pedido." };
  if (!UUID.test(String(ordenId ?? ""))) return { error: "Pedido no válido." };
  if (!(await limitar(claveLimite("actualizar-pedido", usuario.id), LIMITES.actualizarPedido))) return { error: DEMASIADAS_ACCIONES };
  const supabase = createServiceClient();
  const { data: o } = await supabase.from("ven_ordenes").select("id, unidad_id, fin_unidades(pais_id, clase)").eq("id", ordenId).maybeSingle();
  const unidad = (o ? (Array.isArray(o.fin_unidades) ? o.fin_unidades[0] : o.fin_unidades) : null) as { pais_id: string; clase: string } | null;
  if (!o || !unidad || unidad.clase !== "tienda") return { error: "No se encontró el pedido." };
  if (!puedeVerUnidad(await cargarTiendasPermitidas(), (o.unidad_id as string | null) ?? null)) return { error: "No se encontró el pedido." };
  if (usuario.paisesPermitidos !== null) {
    const { data: pais } = await supabase.from("paises").select("codigo").eq("id", unidad.pais_id).maybeSingle();
    if (!puedeVerPais(usuario.paisesPermitidos, (pais?.codigo as string | undefined) ?? null)) return { error: "No se encontró el pedido." };
  }
  return { usuario, unidadId: o.unidad_id as string };
}

/** Ciudad: vuelve a leer de Monday los ítems de este pedido y lo deja entregado o devuelto si Monday ya lo dice. */
export async function actualizarPedidoMonday(ordenId: string): Promise<{ ok: true; texto: string; filas: number } | { error: string }> {
  const ctx = await contexto(ordenId);
  if ("error" in ctx) return ctx;
  const r = await actualizarMondayDeOrden(createServiceClient(), ordenId);
  if ("error" in r) return r;
  revalidatePath("/tienda-pedidos");
  return { ok: true, texto: r.texto, filas: r.filas };
}

export interface PreparaGuia {
  id: string;
  tienda: string;
  guia: string;
  subida: { siscore: string };
  saltar: Record<string, string>;
  dias: number;
}

/**
 * Interior: prepara la lectura de UNA guía. `clienteSesion` es la cuenta abierta en SISCORE («KENKU»): tiene que ser la de la tienda del pedido. Da la
 * dirección firmada donde la extensión sube lo leído y las demás guías de la tienda como «saltadas», para que solo se rastree esta.
 */
export async function prepararActualizarGuia(ordenId: string, clienteSesion: string | null): Promise<PreparaGuia | { error: string }> {
  const ctx = await contexto(ordenId);
  if ("error" in ctx) return ctx;
  const supabase = createServiceClient();
  const { data: g } = await supabase.from("tienda_guias").select("guia, tienda_id, fecha_emision").eq("orden_id", ordenId).order("fecha_emision", { ascending: false }).limit(1).maybeSingle();
  if (!g?.guia || !g.tienda_id) return { error: "Este pedido todavía no tiene guía de Servientrega en el sistema. Se carga con «Actualizar Servientrega», en Logística." };
  const tiendas = await tiendasDeTodosLosPaises(supabase, ctx.usuario.paisesPermitidos);
  const tienda = tiendas.find((x) => x.tienda.id === g.tienda_id)?.tienda ?? null;
  if (!tienda) return { error: "No se encontró la tienda de este pedido." };
  const deSesion = clienteSesion ? tiendaDeClienteSiscore(clienteSesion, tiendas.map((x) => x.tienda)) : null;
  if (clienteSesion && deSesion?.id !== tienda.id) return { error: `La sesión abierta en SISCORE es de ${clienteSesion}. Para ${tienda.nombre}, cierra sesión en SISCORE y entra con la cuenta de ${tienda.nombre}.` };
  // Una lectura de esa tienda que sigue avanzando (de otra persona) no se pisa.
  const { data: vivas } = await supabase.from("tienda_guias_lecturas").select("id, inicio, avance_en").eq("estado", "corriendo").eq("tienda_id", tienda.id).gte("inicio", new Date(Date.now() - 6 * 60 * 60_000).toISOString());
  if ((vivas ?? []).some((x) => Date.now() - Date.parse(String(x.avance_en ?? x.inicio)) < VIVA_MS)) return { error: `Ya se está leyendo Servientrega de ${tienda.nombre}: espera a que termine.` };
  const { data: fila, error } = await supabase
    .from("tienda_guias_lecturas")
    .insert({ iniciado_por: ctx.usuario.id, iniciado_por_nombre: ctx.usuario.nombre || ctx.usuario.email, tienda_id: tienda.id, avance_en: new Date().toISOString() })
    .select("id")
    .single();
  if (error || !fila) return { error: "Falta correr en Supabase la migración 0294 (avance de SISCORE por tienda)." };
  const id = fila.id as string;
  const { data: s, error: e } = await supabase.storage.from(BUCKET_SISCORE).createSignedUploadUrl(`${CARPETA_SISCORE}/${id}/siscore.json`, { upsert: true });
  if (e || !s) {
    await supabase.from("tienda_guias_lecturas").update({ estado: "error", fin: new Date().toISOString(), error: "No se pudo preparar la subida." }).eq("id", id);
    return { error: "No se pudo preparar la subida." };
  }
  // Todas las guías de la tienda emitidas en los últimos 125 días (el lector llega a 120) con su estado: ninguna se rastrea salvo la de este pedido.
  const desde = new Date(Date.now() - 125 * 86_400_000).toLocaleDateString("en-CA", { timeZone: "America/Panama" });
  const todas = await traerTodasConError<{ guia: string; estado: string | null }>((d, h) => supabase.from("tienda_guias").select("guia, estado").eq("tienda_id", tienda.id).gte("fecha_emision", desde).order("guia").range(d, h));
  return { id, tienda: tienda.nombre, guia: String(g.guia), subida: { siscore: s.signedUrl }, saltar: guiasASaltar(todas.data ?? [], String(g.guia)), dias: diasParaGuia((g.fecha_emision as string | null) ?? null) };
}

/** Interior: guarda lo que subió la extensión (solo esa guía se rastreó) y dice lo que Servientrega dice ahora. */
export async function terminarActualizarGuia(ordenId: string, lecturaId: string): Promise<{ ok: true; texto: string } | { error: string }> {
  const ctx = await contexto(ordenId);
  if ("error" in ctx) return ctx;
  if (!UUID.test(String(lecturaId ?? ""))) return { error: "Lectura no válida." };
  const supabase = createServiceClient();
  // Solo la lectura que esta persona empezó y que sigue en curso.
  const { data: l } = await supabase.from("tienda_guias_lecturas").select("id, tienda_id, estado, iniciado_por").eq("id", lecturaId).maybeSingle();
  if (!l || l.iniciado_por !== ctx.usuario.id || l.estado !== "corriendo") return { error: "Esta lectura ya no está en curso." };
  // Solo se guardan las guías de ESTE pedido (el que se pidió actualizar, ya revisado por tienda y país); lo demás del archivo se ignora. Antes se
  // guardaba todo lo que trajera el archivo y alguien con una sola tienda podía pisar guías de otras tiendas y cerrar sus pedidos (auditoría de
  // seguridad, 7 dic 2026).
  const { data: propias, error: eGuias } = await supabase.from("tienda_guias").select("guia").eq("orden_id", ordenId);
  if (eGuias) return { error: "No se pudo revisar la guía de este pedido." };
  const r = await guardarLecturaSiscore(supabase, lecturaId, { id: ctx.usuario.id, nombre: (ctx.usuario.nombre || ctx.usuario.email || "Alguien").trim() }, ctx.usuario.paisesPermitidos, {
    tiendaEsperada: (l.tienda_id as string | null) ?? null,
    rapida: true,
    soloGuias: new Set((propias ?? []).map((x) => String(x.guia))),
  });
  if ("error" in r) return r;
  revalidatePath("/tienda-pedidos");
  const { data: g } = await supabase.from("tienda_guias").select("estado").eq("orden_id", ordenId).order("fecha_emision", { ascending: false }).limit(1).maybeSingle();
  return { ok: true, texto: g?.estado ? `Pedido actualizado. Servientrega dice: ${g.estado}.` : "Pedido actualizado. Servientrega no trae estado todavía." };
}

/** La lectura de una guía falló en la pestaña de SISCORE (sesión vencida, no respondió…): queda anotada y no frena otra. */
export async function fallarActualizarGuia(ordenId: string, lecturaId: string, motivo: string): Promise<{ ok: true }> {
  const usuario = await getUsuarioActual();
  if (!usuario || !edita(usuario) || !UUID.test(String(ordenId ?? "")) || !UUID.test(String(lecturaId ?? ""))) return { ok: true };
  await createServiceClient()
    .from("tienda_guias_lecturas")
    .update({ estado: "error", fin: new Date().toISOString(), error: String(motivo ?? "").slice(0, 500) || "No se pudo leer SISCORE." })
    .eq("id", lecturaId)
    .eq("iniciado_por", usuario.id)
    .eq("estado", "corriendo");
  return { ok: true };
}
