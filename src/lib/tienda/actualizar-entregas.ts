// Pedidos de tienda entregados o devueltos según Monday y Servientrega (12 nov 2026, pedido de Hernán: «identificar con Monday cuáles pedidos ya se
// entregaron en la ciudad y en Servientrega los de interior, e ir actualizando esos pedidos en el sistema»). Logística ya mostraba lo que dicen
// Monday (`mon_despachos`, ciudad) y SISCORE (`tienda_guias`, interior), pero la orden seguía «despachada» en todo lo demás. Aquí, cada vez que se lee
// Monday o Servientrega, una orden **despachada** que allá figura entregada pasa a `entregada` (con el día de la entrega) y una rechazada o devuelta a
// `devuelta`. Solo se mueven órdenes despachadas: lo que ya está entregado, devuelto o cancelado no se toca, y tampoco una orden congelada o de un mes
// cerrado. No se manda ningún aviso al cliente ni se mueve inventario (el stock salió al despachar). El contra entrega queda en Cobros como por
// remitir, con lo que cobró Servientrega (recaudo) si lo dice (Hernán: «que salgan pendientes»). La regla, pura y con prueba: `cambioDeEntrega`.

import { conciliarSalidasVenta } from "@/lib/wms/salidas-venta-servidor";
import type { SupabaseClient } from "@supabase/supabase-js";
import { mismaTiendaUnidad } from "./ordenes-finanzas";
import { guiaAntesDelPedido } from "./siscore";
import { formaDePago, esDesintegrado, prioridadDespacho } from "@/lib/monday/columnas";
import { ESTADO_DE_FASE, type Fase } from "@/lib/ventas/ciclo";
import { filasMondayDe } from "./entregas-monday";
import { guiasPorOrdenes } from "./guias-de-ordenes";

export interface OrdenParaEntrega {
  id: string;
  numero: string;
  fase: string | null;
  fecha: string;
  congelada: boolean | null;
  cod_esperado: number | null;
  transportista: string | null;
  guia: string | null;
}

/** Lo último que dice Monday (ciudad) de una orden. */
export interface DatoMonday {
  estado_grupo: string;
  estado: string | null;
  courier: string | null;
  causa_rechazo: string | null;
  fecha: string | null;
  /** Del tablero de devoluciones: lo que decidieron los asesores (DESINTEGRADO…) y por qué («3er msj sin respuesta»): la evidencia de que se llamó al cliente. */
  estado_asesores?: string | null;
  observaciones_asesores?: string | null;
  /** Cómo pagó el cliente según el repartidor (EFECTIVO, YAPPY…) y cuánto cobró (14 nov 2026, migración 0295). */
  forma_pago?: string | null;
  monto_cobrado?: number | null;
}

/** Lo último que dice Servientrega (SISCORE, interior) de una orden. */
export interface DatoGuia {
  guia: string;
  estado_grupo: string;
  estado: string | null;
  fecha_estado: string | null;
  recaudo: number | null;
  ultimo_motivo: string | null;
}

export interface CambioEntrega {
  fase: "entregada" | "devuelta" | "cancelada";
  fuente: "monday" | "servientrega";
  /** Las columnas de `ven_ordenes` que cambian. */
  set: Record<string, unknown>;
  /** Lo que queda en el evento de la orden. */
  detalle: string;
}

/** El momento de un día de Panamá (mediodía), para `entregada_en`. */
const mediodia = (dia: string | null): string | null => (dia && /^\d{4}-\d{2}-\d{2}$/.test(dia) ? `${dia}T17:00:00.000Z` : null);

/**
 * Qué le pasa a una orden con lo que dicen Monday y Servientrega; null = nada. Manda Servientrega cuando la orden tiene guía (es de interior).
 * `mesesCerrados` son los periodos «AAAA-MM» cerrados en Finanzas.
 */
export function cambioDeEntrega(o: OrdenParaEntrega, monday: DatoMonday | null, guia: DatoGuia | null, mesesCerrados: Set<string>): CambioEntrega | null {
  const cerrado = cambioCerrado(o, monday, guia, mesesCerrados);
  if (!cerrado || o.fase === "despachada") return cerrado;
  // Sin despachar en el sistema (por confirmar o confirmada) y Monday o Servientrega ya lo cerraron (Hernán, 13 nov 2026: «si en Monday dice algo, lo
  // asignamos»): entregado pasa a entregada; devuelto o rechazado (DESINTEGRADO/RECHAZADO de los asesores) se cancela, porque nunca se confirmó.
  if (cerrado.fase === "entregada") return { ...cerrado, detalle: `${cerrado.detalle} (estaba ${FASE_TEXTO[o.fase ?? ""] ?? o.fase})` };
  const set: Record<string, unknown> = { fase: "cancelada", motivo_cancelacion: cerrado.set.motivo_cancelacion, cod_esperado: null };
  if (cerrado.set.transportista && !o.transportista) set.transportista = cerrado.set.transportista;
  return { fase: "cancelada", fuente: cerrado.fuente, set, detalle: `${cerrado.detalle} (estaba ${FASE_TEXTO[o.fase ?? ""] ?? o.fase}: se cancela)` };
}

/** Las fases que Monday o Servientrega pueden cerrar: la despachada y la que todavía no se despachó en el sistema. */
export const FASES_ABIERTAS = ["despachada", "por_confirmar", "confirmada"] as const;
const FASE_TEXTO: Record<string, string> = { por_confirmar: "por confirmar", confirmada: "confirmada" };

function cambioCerrado(o: OrdenParaEntrega, monday: DatoMonday | null, guia: DatoGuia | null, mesesCerrados: Set<string>): CambioEntrega | null {
  if (!(FASES_ABIERTAS as readonly string[]).includes(o.fase ?? "") || o.congelada) return null;
  if (mesesCerrados.has(String(o.fecha).slice(0, 7))) return null;
  const cod = Number(o.cod_esperado ?? 0) > 0;
  if (guia && (guia.estado_grupo === "entregado" || guia.estado_grupo === "devuelto")) {
    const base: Record<string, unknown> = { transportista: o.transportista || "Servientrega", guia: o.guia || guia.guia };
    if (guia.estado_grupo === "entregado") {
      const set: Record<string, unknown> = { ...base, fase: "entregada", estado_entrega: "entregada", entregada_en: mediodia(guia.fecha_estado) ?? new Date().toISOString() };
      if (cod && guia.recaudo !== null && guia.recaudo > 0) set.cod_cobrado = Math.round(guia.recaudo * 100) / 100;
      return { fase: "entregada", fuente: "servientrega", set, detalle: `Servientrega: ${guia.estado ?? "entregada"} (guía ${guia.guia}${guia.fecha_estado ? `, ${guia.fecha_estado}` : ""})` };
    }
    const motivo = `Servientrega: ${guia.estado ?? "devuelta"}${guia.ultimo_motivo ? ` (${guia.ultimo_motivo})` : ""} · guía ${guia.guia}`.slice(0, 300);
    return { fase: "devuelta", fuente: "servientrega", set: { ...base, fase: "devuelta", estado_entrega: "devuelta", motivo_cancelacion: motivo, cod_esperado: null, fecha_devolucion: guia.fecha_estado }, detalle: motivo };
  }
  if (guia) return null; // interior todavía en camino o con novedad: Monday no manda sobre una guía
  if (!monday) return null;
  if (monday.estado_grupo === "entregado") {
    const set: Record<string, unknown> = { fase: "entregada", estado_entrega: "entregada", entregada_en: mediodia(monday.fecha) ?? new Date().toISOString() };
    if (!o.transportista && monday.courier) set.transportista = monday.courier.slice(0, 80);
    // Cómo pagó y cuánto cobró el repartidor (14 nov 2026): la «FORMA DE PAGO» de la Matriz.
    const pago = formaDePago(monday.forma_pago);
    if (pago) set.forma_pago_entrega = pago;
    if (cod && monday.monto_cobrado) set.cod_cobrado = monday.monto_cobrado;
    return { fase: "entregada", fuente: "monday", set, detalle: `Monday: ${monday.estado ?? "ENTREGADO"}${monday.courier ? ` · ${monday.courier}` : ""}${monday.fecha ? ` · ${monday.fecha}` : ""}${monday.forma_pago ? ` · ${monday.forma_pago}` : ""}` };
  }
  if (monday.estado_grupo === "rechazado") {
    const repartidor = `${monday.estado ?? "RECHAZADO"}${monday.causa_rechazo ? ` (${monday.causa_rechazo})` : ""}`;
    const motivo = (esDesintegrado(monday.estado_asesores)
      ? `Monday · asesores: ${monday.estado_asesores}${monday.observaciones_asesores ? ` (${monday.observaciones_asesores})` : ""} · repartidor: ${repartidor}`
      : `Monday: ${repartidor}`
    ).slice(0, 300);
    const set: Record<string, unknown> = { fase: "devuelta", estado_entrega: "devuelta", motivo_cancelacion: motivo, cod_esperado: null, fecha_devolucion: monday.fecha };
    if (!o.transportista && monday.courier) set.transportista = monday.courier.slice(0, 80);
    return { fase: "devuelta", fuente: "monday", set, detalle: motivo };
  }
  return null;
}

/** Quien firma en la cronología lo que dice Monday. */
const AUTOR_MONDAY = "Monday (entregas de ciudad)";
/** Hasta cuántos días atrás se revisa si Monday quitó una entrega. */
export const DIAS_PARA_DESHACER = 60;

export interface EntregaPorRevisar {
  fase: string | null;
  fecha: string;
  congelada: boolean | null;
  etiquetas: string | null;
  /** La fase que tenía antes de que Monday la diera por entregada; null si lo último que la movió no fue esa entrega. */
  faseAntes: string | null;
  /** Lo que dicen hoy sus filas de Monday. */
  filas: { estado: string | null; estado_grupo: string; estado_asesores?: string | null }[];
  guiaEntregada: boolean;
  tieneRemesa: boolean;
  /** Finanzas confirmó el pago antes de esa entrega (pago por adelantado): el dinero no prueba que se entregó. */
  acreditadoAntes?: boolean;
}

/**
 * Una entrega que puso Monday se deshace (1 dic 2026, pedido de Jhokser) si hoy ninguna de sus filas dice entregado: el repartidor la corrigió (POSPUESTO, FALLIDO…). No se deshace si no tiene ninguna
 * fila (se archivó o cambió de número: lo ve una persona), si Servientrega la da por entregada, si hay remesa, si el pago se confirmó («acreditado») después de la entrega (uno confirmado antes, por adelantado, no la prueba), si está congelada o su mes está cerrado.
 * Devuelve lo que cambia, o null. Pura, con prueba.
 */
export function entregaDeshecha(o: EntregaPorRevisar, mesesCerrados: Set<string>): { fase: Fase; set: Record<string, unknown>; detalle: string } | null {
  if (o.fase !== "entregada" || !o.faseAntes || !(FASES_ABIERTAS as readonly string[]).includes(o.faseAntes)) return null;
  if (o.congelada || mesesCerrados.has(String(o.fecha).slice(0, 7))) return null;
  if (!o.filas.length || o.filas.some((f) => f.estado_grupo === "entregado") || o.guiaEntregada || o.tieneRemesa) return null;
  if (!o.acreditadoAntes && String(o.etiquetas ?? "").split(",").some((e) => e.trim().toLowerCase() === "acreditado")) return null;
  const fase = o.faseAntes as Fase;
  const dice = [...new Set(o.filas.map((f) => [f.estado ?? "sin estado", f.estado_asesores].filter(Boolean).join(" · asesores: ")))].join(", ");
  return {
    fase,
    set: { fase, estado_entrega: ESTADO_DE_FASE[fase], entregada_en: null, cod_cobrado: null, forma_pago_entrega: null },
    detalle: `Monday ya no la registra como entregada (dice ${dice}): se deshace la entrega`.slice(0, 300),
  };
}

/** Deshace las entregas que Monday quitó (`entregaDeshecha`). El «Entregado» de Shopify lo quita después la carga programada (`quitarEntregadosDeshechos`). */
export async function deshacerEntregasDeMonday(supabase: SupabaseClient, limite = Number.POSITIVE_INFINITY): Promise<number> {
  const desde = new Date(Date.now() - DIAS_PARA_DESHACER * 86_400_000).toISOString();
  const entregas = new Map<string, { faseAntes: string | null; en: string }>();
  for (let d = 0; ; d += 1000) {
    const { data, error } = await supabase.from("ven_orden_eventos").select("orden_id, fase_antes, creado_en").eq("tipo", "fase").eq("fase_despues", "entregada").eq("usuario", AUTOR_MONDAY).gte("creado_en", desde).order("creado_en").order("orden_id").range(d, d + 999);
    if (error) return 0;
    for (const e of (data ?? []) as { orden_id: string; fase_antes: string | null; creado_en: string }[]) entregas.set(e.orden_id, { faseAntes: e.fase_antes, en: e.creado_en });
    if ((data ?? []).length < 1000) break;
  }
  if (!entregas.size) return 0;
  const { data: cierres } = await supabase.from("ven_cierres").select("periodo");
  const cerrados = new Set(((cierres ?? []) as { periodo: string }[]).map((c) => String(c.periodo).slice(0, 7)));
  const ids = [...entregas.keys()];
  let hechas = 0;
  for (let i = 0; i < ids.length && Date.now() <= limite; i += 200) {
    const m = await filasMondayDe(supabase, ids.slice(i, i + 200), "orden_id, estado, estado_grupo, estado_asesores");
    if (m.error) return hechas;
    const filas = new Map<string, EntregaPorRevisar["filas"]>();
    for (const x of (m.data ?? []) as unknown as (EntregaPorRevisar["filas"][number] & { orden_id: string })[]) filas.set(x.orden_id, [...(filas.get(x.orden_id) ?? []), x]);
    // Solo las que tienen filas y ninguna dice entregado.
    const dudosas = [...filas].filter(([, f]) => !f.some((x) => x.estado_grupo === "entregado")).map(([id]) => id);
    if (!dudosas.length) continue;
    const [o, g, r, ev, ac] = await Promise.all([
      supabase.from("ven_ordenes").select("id, numero, fase, fecha, congelada, etiquetas").in("id", dudosas).eq("fase", "entregada"),
      guiasPorOrdenes(supabase, "orden_id, estado_grupo", dudosas).then((r) => ({ ...r, data: (r.data ?? []).filter((x) => x.estado_grupo === "entregado") })),
      supabase.from("ven_cod_remesa_ordenes").select("orden_id").in("orden_id", dudosas),
      supabase.from("ven_orden_eventos").select("orden_id, creado_en").eq("tipo", "fase").in("orden_id", dudosas),
      supabase.from("ven_orden_eventos").select("orden_id, creado_en").eq("tipo", "etiqueta").contains("agregadas", ["acreditado"]).in("orden_id", dudosas),
    ]);
    // Ante la duda (una consulta que falla), no se deshace nada.
    if (o.error || g.error || r.error || ev.error) continue;
    const conGuia = new Set((g.data ?? []).map((x) => String(x.orden_id)));
    const conRemesa = new Set((r.data ?? []).map((x) => String(x.orden_id)));
    for (const orden of (o.data ?? []) as { id: string; numero: string; fase: string; fecha: string; congelada: boolean | null; etiquetas: string | null }[]) {
      const entrega = entregas.get(orden.id)!;
      const despues = (ev.data ?? []).some((x) => x.orden_id === orden.id && String(x.creado_en) > entrega.en);
      const c = entregaDeshecha(
        {
          ...orden,
          faseAntes: despues ? null : entrega.faseAntes,
          filas: filas.get(orden.id) ?? [],
          guiaEntregada: conGuia.has(orden.id),
          tieneRemesa: conRemesa.has(orden.id),
          // Sin poder leerlo, se supone que el pago llegó después (no se deshace).
          acreditadoAntes: !ac.error && (ac.data ?? []).some((x) => x.orden_id === orden.id && String(x.creado_en) < entrega.en),
        },
        cerrados,
      );
      if (!c) continue;
      const { data: hecho, error } = await supabase.from("ven_ordenes").update({ ...c.set, actualizado_en: new Date().toISOString() }).eq("id", orden.id).eq("fase", "entregada").select("id");
      if (error) throw new Error(`Orden ${orden.numero}: ${error.message}`);
      if (!hecho?.length) continue;
      await supabase.from("ven_orden_eventos").insert({ orden_id: orden.id, tipo: "fase", fase_antes: "entregada", fase_despues: c.fase, detalle: c.detalle, usuario: AUTOR_MONDAY });
      hechas++;
    }
  }
  return hechas;
}

/** Quien firma en la cronología lo que dice Servientrega. */
const AUTOR_SERVIENTREGA = "Servientrega (SISCORE)";

export interface OrdenParaCorregir {
  fase: string | null;
  fecha: string;
  congelada: boolean | null;
  etiquetas: string | null;
  /** Para reabrir una devuelta: la fase que tenía cuando Servientrega la dio por devuelta; null si otra cosa la movió después. */
  faseAntes: string | null;
  tieneRemesa: boolean;
}

/**
 * Servientrega corrige lo que ya se cerró (14 dic 2026, pedido de Jhokser). (1) Una orden **devuelta** por Servientrega cuya guía volvió a la ruta o a
 * confirmación (SISCORE: «Ingreso a Confirmacion CPL», «Asignado a Ruta») se reabre a despachada: sigue en novedad, no en devueltos. (2) Una orden
 * **entregada** (a mano o por otra fuente) cuya guía hoy dice «DEVOLUCION ENTREGADA» o cualquier devolución pasa a devuelta; no si ya hay remesa de efectivo
 * ni si Finanzas confirmó el pago («acreditado»: ahí lo decide una persona y la ficha lo avisa). Nunca en una orden congelada o de un mes cerrado.
 * Devuelve lo que cambia, o null. Pura, con prueba.
 */
export function correccionPorServientrega(o: OrdenParaCorregir, guia: DatoGuia | null, mesesCerrados: Set<string>): { fase: Fase; set: Record<string, unknown>; detalle: string } | null {
  if (!guia || o.congelada || mesesCerrados.has(String(o.fecha).slice(0, 7))) return null;
  if (o.fase === "devuelta") {
    if (!o.faseAntes || !(FASES_ABIERTAS as readonly string[]).includes(o.faseAntes)) return null;
    if (guia.estado_grupo !== "en_ruta" && guia.estado_grupo !== "novedad") return null;
    const set: Record<string, unknown> = { fase: "despachada", estado_entrega: ESTADO_DE_FASE.despachada, motivo_cancelacion: null, fecha_devolucion: null };
    // La devolución le quitó el contra entrega esperado: vuelve con lo que Servientrega dice que debe cobrar.
    if (guia.recaudo !== null && guia.recaudo > 0) set.cod_esperado = Math.round(guia.recaudo * 100) / 100;
    return { fase: "despachada", set, detalle: `Servientrega la sacó otra vez a ruta (${guia.estado ?? "en ruta"}, guía ${guia.guia}): vuelve a despachada` .slice(0, 300) };
  }
  if (o.fase === "entregada") {
    if (guia.estado_grupo !== "devuelto" || o.tieneRemesa) return null;
    if (String(o.etiquetas ?? "").split(",").some((e) => e.trim().toLowerCase() === "acreditado")) return null;
    const motivo = `Servientrega: ${guia.estado ?? "devuelta"}${guia.ultimo_motivo ? ` (${guia.ultimo_motivo})` : ""} · guía ${guia.guia}`.slice(0, 300);
    return {
      fase: "devuelta",
      set: { fase: "devuelta", estado_entrega: "devuelta", motivo_cancelacion: motivo, cod_esperado: null, cod_cobrado: null, entregada_en: null, fecha_devolucion: guia.fecha_estado },
      detalle: `Estaba entregada y ${motivo}`.slice(0, 300),
    };
  }
  return null;
}

/** Hasta cuántos días atrás se revisa lo que Servientrega corrigió. */
export const DIAS_PARA_CORREGIR = 60;

/** Aplica `correccionPorServientrega` a las órdenes devueltas por Servientrega que volvieron a ruta y a las entregadas que Servientrega dice devueltas. Devuelve cuántas movió. */
export async function corregirPorServientrega(supabase: SupabaseClient, limite = Number.POSITIVE_INFINITY): Promise<{ reabiertas: number; devueltas: number }> {
  const desde = new Date(Date.now() - DIAS_PARA_CORREGIR * 86_400_000).toISOString();
  // Las que Servientrega dio por devueltas: su evento (la fase de antes) …
  const devolvio = new Map<string, { faseAntes: string | null; en: string }>();
  for (let d = 0; ; d += 1000) {
    const { data, error } = await supabase.from("ven_orden_eventos").select("orden_id, fase_antes, creado_en").eq("tipo", "fase").eq("fase_despues", "devuelta").eq("usuario", AUTOR_SERVIENTREGA).gte("creado_en", desde).order("creado_en").order("orden_id").range(d, d + 999);
    if (error) return { reabiertas: 0, devueltas: 0 };
    for (const e of (data ?? []) as { orden_id: string; fase_antes: string | null; creado_en: string }[]) devolvio.set(e.orden_id, { faseAntes: e.fase_antes, en: e.creado_en });
    if ((data ?? []).length < 1000) break;
  }
  // … y las guías que hoy dicen devuelto (para las entregadas).
  const conGuiaDevuelta = new Set<string>();
  for (let d = 0; ; d += 1000) {
    const { data, error } = await supabase.from("tienda_guias").select("orden_id").eq("estado_grupo", "devuelto").not("orden_id", "is", null).gte("fecha_estado", desde.slice(0, 10)).order("orden_id").range(d, d + 999);
    if (error) break;
    for (const x of (data ?? []) as { orden_id: string }[]) conGuiaDevuelta.add(String(x.orden_id));
    if ((data ?? []).length < 1000) break;
  }
  const candidatos = [...new Set([...devolvio.keys(), ...conGuiaDevuelta])];
  if (!candidatos.length) return { reabiertas: 0, devueltas: 0 };
  const { data: cierres } = await supabase.from("ven_cierres").select("periodo");
  const cerrados = new Set(((cierres ?? []) as { periodo: string }[]).map((c) => String(c.periodo).slice(0, 7)));
  let reabiertas = 0;
  let devueltas = 0;
  for (let i = 0; i < candidatos.length && Date.now() <= limite; i += 200) {
    const parte = candidatos.slice(i, i + 200);
    const [o, g, r, ev] = await Promise.all([
      supabase.from("ven_ordenes").select("id, numero, fase, fecha, congelada, etiquetas").in("id", parte).in("fase", ["devuelta", "entregada"]),
      guiasPorOrdenes(supabase, "orden_id, guia, estado, estado_grupo, fecha_estado, fecha_emision, recaudo, ultimo_motivo", parte),
      supabase.from("ven_cod_remesa_ordenes").select("orden_id").in("orden_id", parte),
      supabase.from("ven_orden_eventos").select("orden_id, creado_en").eq("tipo", "fase").in("orden_id", parte),
    ]);
    // Ante la duda (una consulta que falla), no se mueve nada.
    if (o.error || g.error || r.error || ev.error) continue;
    const ordenes = (o.data ?? []) as { id: string; numero: string; fase: string; fecha: string; congelada: boolean | null; etiquetas: string | null }[];
    const fechaDe = new Map(ordenes.map((x) => [x.id, x.fecha]));
    const guias = new Map<string, DatoGuia & { clave: string }>();
    for (const x of (g.data ?? []) as Record<string, unknown>[]) {
      if (guiaAntesDelPedido(x.fecha_emision as string | null, fechaDe.get(String(x.orden_id)))) continue;
      const clave = `${x.fecha_emision ?? ""}|${x.fecha_estado ?? ""}`;
      const previa = guias.get(String(x.orden_id));
      if (previa && previa.clave >= clave) continue;
      guias.set(String(x.orden_id), {
        clave,
        guia: String(x.guia),
        estado_grupo: String(x.estado_grupo),
        estado: (x.estado as string | null) ?? null,
        fecha_estado: (x.fecha_estado as string | null) ?? null,
        recaudo: x.recaudo === null || x.recaudo === undefined ? null : Number(x.recaudo),
        ultimo_motivo: (x.ultimo_motivo as string | null) ?? null,
      });
    }
    const conRemesa = new Set((r.data ?? []).map((x) => String(x.orden_id)));
    for (const orden of ordenes) {
      const previo = devolvio.get(orden.id);
      // Si otra cosa la movió después de lo de Servientrega, no se reabre.
      const despues = !!previo && (ev.data ?? []).some((x) => x.orden_id === orden.id && String(x.creado_en) > previo.en);
      const c = correccionPorServientrega({ ...orden, faseAntes: despues ? null : (previo?.faseAntes ?? null), tieneRemesa: conRemesa.has(orden.id) }, guias.get(orden.id) ?? null, cerrados);
      if (!c) continue;
      const { data: hecho, error } = await supabase.from("ven_ordenes").update({ ...c.set, actualizado_en: new Date().toISOString() }).eq("id", orden.id).eq("fase", orden.fase).select("id");
      if (error) throw new Error(`Orden ${orden.numero}: ${error.message}`);
      if (!hecho?.length) continue;
      await supabase.from("ven_orden_eventos").insert({ orden_id: orden.id, tipo: "fase", fase_antes: orden.fase, fase_despues: c.fase, detalle: c.detalle, usuario: AUTOR_SERVIENTREGA });
      if (c.fase === "despachada") reabiertas++;
      else devueltas++;
    }
  }
  return { reabiertas, devueltas };
}

/**
 * Pasa a entregadas o devueltas las órdenes despachadas que Monday o Servientrega ya cerraron. Lee todas las órdenes despachadas (de todas las
 * tiendas), lo último de Monday y de SISCORE de cada una y aplica `cambioDeEntrega`. Cada cambio deja su evento en la orden. Si otra persona la movió
 * a la vez, no se pisa (la condición es que siga despachada).
 */
export async function actualizarEntregas(supabase: SupabaseClient, quien = "Sistema", limite = Number.POSITIVE_INFINITY): Promise<{ entregadas: number; devueltas: number; resumen: string; pendientes: number }> {
  // Primero se deshacen las entregas que Monday quitó, así las que ahora dice devueltas se mueven en esta misma pasada.
  const deshechas = await deshacerEntregasDeMonday(supabase, limite);
  const textoDeshechas = deshechas ? ` ${deshechas} entregas se deshicieron porque Monday ya no las registra.` : "";
  // Y lo que Servientrega corrigió: una devuelta que volvió a ruta se reabre y una entregada que ya dice devolución pasa a devuelta.
  const corregidas = await corregirPorServientrega(supabase, limite);
  const textoCorregidas = `${corregidas.reabiertas ? ` ${corregidas.reabiertas} devueltas volvieron a ruta en Servientrega.` : ""}${corregidas.devueltas ? ` ${corregidas.devueltas} entregadas pasaron a devueltas porque Servientrega dice devolución.` : ""}`;
  const ordenes: OrdenParaEntrega[] = [];
  for (let d = 0; ; d += 1000) {
    const { data, error } = await supabase
      .from("ven_ordenes")
      .select("id, numero, fase, fecha, congelada, cod_esperado, transportista, guia")
      .in("fase", [...FASES_ABIERTAS])
      .order("id")
      .range(d, d + 999);
    if (error) throw new Error(`Órdenes abiertas: ${error.message}`);
    ordenes.push(...((data ?? []) as OrdenParaEntrega[]));
    if ((data ?? []).length < 1000) break;
  }
  if (!ordenes.length) return { entregadas: 0, devueltas: 0, pendientes: 0, resumen: `No hay órdenes despachadas.${textoDeshechas}${textoCorregidas}` };
  const ids = ordenes.map((o) => o.id);
  const fechaDe = new Map(ordenes.map((o) => [o.id, o.fecha]));
  const monday = new Map<string, DatoMonday & { clave: string }>();
  const guias = new Map<string, DatoGuia & { clave: string }>();
  for (let i = 0; i < ids.length; i += 200) {
    const parte = ids.slice(i, i + 200);
    const [m, g] = await Promise.all([
      // Con las filas que traen varios pedidos (`filasMondayDe`, 0369).
      filasMondayDe(supabase, parte, "orden_id, estado, estado_grupo, courier, causa_rechazo, fecha_despacho, fecha_entrega, actualizado_monday, estado_asesores, observaciones_asesores, forma_pago, monto_cobrado").then((r) =>
        // Sin la migración 0295, sin la forma de pago (Monday sigue contando).
        r.error && /forma_pago|monto_cobrado/.test(r.error.message)
          ? filasMondayDe(supabase, parte, "orden_id, estado, estado_grupo, courier, causa_rechazo, fecha_despacho, fecha_entrega, actualizado_monday, estado_asesores, observaciones_asesores")
          : r,
      ),
      guiasPorOrdenes(supabase, "orden_id, guia, estado, estado_grupo, fecha_estado, fecha_emision, recaudo, ultimo_motivo", parte),
    ]);
    // Sin la tabla de una fuente (migración sin correr), esa fuente no cuenta.
    for (const x of (m.error ? [] : (m.data ?? [])) as Record<string, string | null>[]) {
      const fecha = x.fecha_entrega ?? x.fecha_despacho;
      // Manda un ENTREGADO, luego un DESINTEGRADO de los asesores y, entre lo demás, lo más reciente (`prioridadDespacho`).
      const clave = `${prioridadDespacho(x.estado_grupo, x.estado_asesores)}|${fecha ?? ""}|${x.actualizado_monday ?? ""}`;
      const previa = monday.get(String(x.orden_id));
      if (previa && previa.clave >= clave) continue;
      // El tablero de devoluciones no tiene fecha: la de su última actualización en Monday (cuando los asesores decidieron).
      const dia = fecha ?? (x.estado_asesores ? (x.actualizado_monday?.slice(0, 10) ?? null) : null);
      monday.set(String(x.orden_id), {
        clave,
        estado_grupo: String(x.estado_grupo),
        estado: x.estado,
        courier: x.courier,
        causa_rechazo: x.causa_rechazo,
        fecha: dia,
        estado_asesores: x.estado_asesores,
        observaciones_asesores: x.observaciones_asesores,
        forma_pago: x.forma_pago ?? null,
        monto_cobrado: x.monto_cobrado === null || x.monto_cobrado === undefined ? null : Number(x.monto_cobrado),
      });
    }
    for (const x of (g.error ? [] : (g.data ?? [])) as Record<string, unknown>[]) {
      // Una guía emitida antes que el pedido es de otro pedido (factura mal escrita en SISCORE, 24 nov 2026): no lo mueve.
      if (guiaAntesDelPedido(x.fecha_emision as string | null, fechaDe.get(String(x.orden_id)))) continue;
      const clave = `${x.fecha_emision ?? ""}|${x.fecha_estado ?? ""}`;
      const previa = guias.get(String(x.orden_id));
      if (previa && previa.clave >= clave) continue;
      guias.set(String(x.orden_id), {
        clave,
        guia: String(x.guia),
        estado_grupo: String(x.estado_grupo),
        estado: (x.estado as string | null) ?? null,
        fecha_estado: (x.fecha_estado as string | null) ?? null,
        recaudo: x.recaudo === null || x.recaudo === undefined ? null : Number(x.recaudo),
        ultimo_motivo: (x.ultimo_motivo as string | null) ?? null,
      });
    }
  }
  const { data: cierres } = await supabase.from("ven_cierres").select("periodo");
  const cerrados = new Set(((cierres ?? []) as { periodo: string }[]).map((c) => String(c.periodo).slice(0, 7)));

  let entregadas = 0;
  let devueltas = 0;
  let canceladas = 0;
  const ahora = new Date().toISOString();
  // De 15 en 15 en paralelo y mirando el reloj (14 nov 2026: al unirse cientos de pedidos de Oferfy a la vez, uno por uno no cabía en los 60 s de
  // Vercel y la lectura quedaba cortada). Lo que no alcanza queda abierto y lo toma la próxima lectura.
  const cambios = ordenes.flatMap((o) => {
    const c = cambioDeEntrega(o, monday.get(o.id) ?? null, guias.get(o.id) ?? null, cerrados);
    return c ? [{ o, c }] : [];
  });
  let pendientes = 0;
  for (let i = 0; i < cambios.length; i += 15) {
    if (Date.now() > limite) {
      pendientes = cambios.length - i;
      break;
    }
    const hechos = await Promise.all(
      cambios.slice(i, i + 15).map(async ({ o, c }) => {
        const { data: hecho, error } = await supabase.from("ven_ordenes").update({ ...c.set, actualizado_en: ahora }).eq("id", o.id).eq("fase", String(o.fase)).select("id");
        if (error) throw new Error(`Orden ${o.numero}: ${error.message}`);
        if (!hecho?.length) return null;
        await supabase.from("ven_orden_eventos").insert({ orden_id: o.id, tipo: "fase", fase_antes: o.fase, fase_despues: c.fase, detalle: c.detalle, usuario: c.fuente === "monday" ? "Monday (entregas de ciudad)" : "Servientrega (SISCORE)" });
        return c.fase;
      }),
    );
    for (const f of hechos) {
      if (f === "entregada") entregadas++;
      else if (f === "cancelada") canceladas++;
      else if (f) devueltas++;
    }
  }
  const resumen = `${entregadas} órdenes pasaron a entregadas y ${devueltas} a devueltas según Monday y Servientrega.${canceladas ? ` ${canceladas} sin despachar se cancelaron (Monday las cerró).` : ""}${pendientes ? ` Faltan ${pendientes}: siguen en la próxima lectura.` : ""}${textoDeshechas}${textoCorregidas}`;
  // WMS (21 dic 2026): lo que Monday o Servientrega movieron a entregado o devuelto ya salió: se descuenta si la tienda tiene bodega.
  await conciliarSalidasVenta(supabase).catch(() => undefined);
  if (entregadas + devueltas + canceladas + deshechas + corregidas.reabiertas + corregidas.devueltas > 0)
    await supabase.from("historial_auditoria").insert({ usuario_nombre: quien, accion: "entregas_monday_servientrega", entidad: "ven_ordenes", entidad_id: null, detalle: resumen });
  return { entregadas, devueltas, resumen, pendientes };
}

/**
 * Completa en los pedidos lo que Monday y Servientrega saben y el pedido no tiene (14 nov 2026, al comparar con el Excel Matriz): la forma de pago y lo
 * cobrado de un ENTREGADO de Monday, y la fecha de despacho (el día del reparto en Monday o la emisión de la guía de Servientrega) de los que salieron
 * sin la fecha de Shopify. Solo las tiendas creadas en el sistema. Nunca cambia la fase ni pisa un dato que ya está. Devuelve cuántos pedidos tocó.
 * Parte de lo que Monday o Servientrega movieron en los últimos `dias` (no de todos los pedidos: con 23 mil no cabía en la lectura); lo de antes se
 * completó una vez el 14 nov 2026.
 */
export async function completarDatosEntrega(supabase: SupabaseClient, limite = Number.POSITIVE_INFINITY, dias = 30): Promise<number> {
  const [{ data: tiendas }, { data: unidades }] = await Promise.all([supabase.from("tiendas").select("nombre"), supabase.from("fin_unidades").select("id, nombre").eq("clase", "tienda")]);
  const mias = ((unidades ?? []) as { id: string; nombre: string }[]).filter((u) => ((tiendas ?? []) as { nombre: string }[]).some((t) => mismaTiendaUnidad(t.nombre, u.nombre))).map((u) => u.id);
  if (!mias.length) return 0;
  const desde = new Date(Date.now() - dias * 86_400_000).toISOString();
  // Los pedidos que Monday o Servientrega tocaron hace poco.
  const candidatos = new Set<string>();
  for (const [tabla, columna] of [
    ["mon_despachos", "actualizado_monday"],
    ["tienda_guias", "fecha_emision"],
  ] as const) {
    for (let d = 0; ; d += 1000) {
      const { data, error } = await supabase.from(tabla).select("orden_id").not("orden_id", "is", null).gte(columna, columna === "fecha_emision" ? desde.slice(0, 10) : desde).order("orden_id").range(d, d + 999);
      if (error) break;
      for (const x of (data ?? []) as { orden_id: string }[]) candidatos.add(String(x.orden_id));
      if ((data ?? []).length < 1000) break;
    }
  }
  type Falta = { id: string; fase: string; cod_esperado: number | null; cod_cobrado: number | null; forma_pago_entrega: string | null; despachada_en: string | null; fecha_envio: string | null };
  const faltan: Falta[] = [];
  const ids = [...candidatos];
  for (let i = 0; i < ids.length; i += 200) {
    const { data, error } = await supabase
      .from("ven_ordenes")
      .select("id, fase, cod_esperado, cod_cobrado, forma_pago_entrega, despachada_en, fecha_envio")
      .in("id", ids.slice(i, i + 200))
      .in("unidad_id", mias)
      .in("fase", ["despachada", "entregada", "devuelta"])
      .or("despachada_en.is.null,and(fase.eq.entregada,forma_pago_entrega.is.null)");
    if (error) return 0; // sin la migración 0295
    faltan.push(...((data ?? []) as Falta[]));
  }
  const cambios: { id: string; set: Record<string, unknown> }[] = [];
  for (let i = 0; i < faltan.length; i += 200) {
    const parte = faltan.slice(i, i + 200);
    const ids = parte.map((o) => o.id);
    const [m, g] = await Promise.all([
      filasMondayDe(supabase, ids, "orden_id, estado_grupo, fecha_despacho, forma_pago, monto_cobrado, actualizado_monday"),
      supabase.from("tienda_guias").select("orden_id, fecha_emision").in("orden_id", ids),
    ]);
    const monday = new Map<string, Record<string, unknown>[]>();
    for (const x of (m.data ?? []) as Record<string, unknown>[]) monday.set(String(x.orden_id), [...(monday.get(String(x.orden_id)) ?? []), x]);
    const emision = new Map<string, string>();
    for (const x of (g.data ?? []) as Record<string, unknown>[]) {
      const f = x.fecha_emision as string | null;
      const previa = emision.get(String(x.orden_id));
      if (f && (!previa || f < previa)) emision.set(String(x.orden_id), f);
    }
    for (const o of parte) {
      const set = datosQueFaltan(o, monday.get(o.id) ?? [], emision.get(o.id) ?? null);
      if (set) cambios.push({ id: o.id, set });
    }
  }
  let hechos = 0;
  for (let i = 0; i < cambios.length; i += 15) {
    if (i > 0 && Date.now() > limite) break; // el primer grupo siempre va
    const r = await Promise.all(cambios.slice(i, i + 15).map(({ id, set }) => supabase.from("ven_ordenes").update(set).eq("id", id)));
    hechos += r.filter((x) => !x.error).length;
  }
  return hechos;
}

/** Lo que se le completa a un pedido (pura): forma de pago y cobrado de su ENTREGADO más reciente en Monday; la fecha de despacho más temprana. */
export function datosQueFaltan(
  o: { fase: string; cod_esperado: number | null; cod_cobrado: number | null; forma_pago_entrega: string | null; despachada_en: string | null; fecha_envio: string | null },
  filasMonday: Record<string, unknown>[],
  emisionGuia: string | null,
): Record<string, unknown> | null {
  const set: Record<string, unknown> = {};
  if (o.fase === "entregada" && !o.forma_pago_entrega) {
    const entregado = filasMonday.filter((x) => x.estado_grupo === "entregado").sort((a, b) => String(b.actualizado_monday ?? "").localeCompare(String(a.actualizado_monday ?? "")))[0];
    const pago = formaDePago((entregado?.forma_pago as string | null) ?? null);
    if (pago) set.forma_pago_entrega = pago;
    const cobrado = entregado?.monto_cobrado === null || entregado?.monto_cobrado === undefined ? null : Number(entregado.monto_cobrado);
    if (Number(o.cod_esperado ?? 0) > 0 && o.cod_cobrado === null && cobrado) set.cod_cobrado = cobrado;
  }
  if (!o.despachada_en) {
    const dias = [emisionGuia, ...filasMonday.map((x) => x.fecha_despacho as string | null)].filter((d): d is string => !!d && /^[0-9]{4}-[0-9]{2}-[0-9]{2}$/.test(d)).sort();
    if (dias[0]) {
      set.despachada_en = mediodia(dias[0]);
      if (!o.fecha_envio) set.fecha_envio = dias[0];
    }
  }
  return Object.keys(set).length ? set : null;
}
