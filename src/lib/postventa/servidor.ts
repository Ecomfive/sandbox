// Cambios y reembolsos (migración 0972), del lado del servidor: aplicar un estado con sus automatizaciones (cambiar de grupo, Notificar al cliente,
// borrar los datos del reembolso al terminar, avisos en la campana), pasar a Hecho la solicitud cuando su reparto se entrega en Envíos Delivery y las
// reglas de cada mañana. Las decisiones son puras (`reglas.ts`); aquí solo se lee y se escribe.

import type { SupabaseClient } from "@supabase/supabase-js";
import { camposReflejados, despues, reflejarCasoEnMonday } from "../monday/postventa-escribir";
import { efectosDeEstado, GRUPO_ABIERTOS, GRUPO_FINANZAS, GRUPO_REALIZADOS, reembolsoSinPagar, reglasDelDia, type Aviso } from "./reglas";
import { esEtapa, estadoMondayDe, etapaDeEstado, listaParaHecho, nombreEtapa, seccionDe, tipoDeSolicitud, type Etapa } from "./flujo";
import { numeroDiferencia } from "../wms/diferencias";
import { esEstadoSinRetiro, registrarSinRetiroDeSolicitud } from "../wms/reembolso-sin-retiro";
import { hoyPanama } from "./datos";

export interface Autor {
  id: string | null;
  nombre: string;
}

const HREF = "/despacho-ciudad/cambios";

/** Un sello de edición: desde aquí la lectura de Monday no pisa la solicitud. */
export const selloCaso = (autor: Autor) => {
  const ahora = new Date().toISOString();
  return { editado_en: ahora, editado_por: autor.id, actualizado_monday: ahora };
};

export async function registrarCaso(supabase: SupabaseClient, itemId: string, autor: Autor, texto: string) {
  await supabase.from("postventa_actividad").insert({ item_id: itemId, texto: texto.slice(0, 500), autor_id: autor.id, autor_nombre: autor.nombre });
}

/** Los avisos a la campana: al responsable o a quien creó la solicitud (si no es quien hizo el cambio). */
export async function avisarCaso(supabase: SupabaseClient, fila: Record<string, unknown>, avisos: Aviso[], autor: Autor) {
  const filas = avisos
    .map((a) => ({ a, usuario: (a.a === "responsable" ? fila.responsable_id : fila.creado_por) as string | null }))
    .filter((x) => x.usuario && x.usuario !== autor.id)
    .map((x) => ({ usuario_id: x.usuario, tipo: "tarea", titulo: x.a.titulo.slice(0, 300), texto: x.a.texto.slice(0, 600), href: `${HREF}?caso=${fila.item_id}`, autor_id: autor.id, autor_nombre: autor.nombre }));
  if (filas.length) await supabase.from("notificaciones_usuario").insert(filas);
}

/** Cambia el Estado con las automatizaciones de Monday. `fila` es la fila completa de `mon_postventa`. */
export async function aplicarEstado(supabase: SupabaseClient, fila: Record<string, unknown>, nuevo: string | null, autor: Autor, extra: Record<string, unknown> = {}): Promise<{ error?: string; set?: Record<string, unknown> }> {
  const itemId = String(fila.item_id);
  const antes = (fila.estado as string | null) ?? null;
  if ((antes ?? "") === (nuevo ?? "")) return {};
  const efectos = nuevo
    ? efectosDeEstado({ nombre: String(fila.nombre ?? ""), tipos: (fila.tipos as string[] | null) ?? [], grupo: (fila.grupo as string | null) ?? null, seguimiento: fila.seguimiento as string | null }, nuevo, hoyPanama())
    : { set: { estado: null }, avisos: [], borrarCuenta: false };
  const set: Record<string, unknown> = { ...efectos.set, ...extra, ...selloCaso(autor) };
  // Flujo nuevo (28 dic 2026): si la solicitud ya tiene etapa, lo que diga Monday la mueve a la que corresponde a esa etiqueta.
  if (esEtapa(fila.etapa)) set.etapa = etapaDeEstado(nuevo, fila.etapa);
  const { error } = await supabase.from("mon_postventa").update(set).eq("item_id", itemId);
  if (error) return { error: "No se pudo guardar." };
  if (efectos.borrarCuenta) await supabase.from("postventa_cuentas").delete().eq("item_id", itemId);
  await registrarCaso(supabase, itemId, autor, `Estado: ${antes ?? "vacío"} → ${nuevo ?? "vacío"}${set.grupo ? ` (pasa a ${set.grupo})` : ""}`);
  await avisarCaso(supabase, fila, efectos.avisos, autor);
  // A Monday (10 dic 2026). Los datos del reembolso que el sistema borra al terminar se quitan de allá solo si los puso el sistema.
  const campos = camposReflejados(set);
  if (efectos.borrarCuenta && fila.origen === "sistema") campos.push("cuenta");
  despues(() => reflejarCasoEnMonday(supabase, itemId, campos));
  if (esEstadoSinRetiro(nuevo)) await registrarSinRetiro(supabase, fila, autor);
  return { set };
}

/**
 * «No se retira aprobado por Administración» (23 dic 2026): el reembolso sin retiro llega solo a Defectuosos → Mermas por aprobar, sin mover inventario, para
 * no registrarlo dos veces. Si no se puede (pedido con varios productos, sin vincular…) se avisa a quien creó la solicitud para que lo registre a mano.
 */
export async function registrarSinRetiro(supabase: SupabaseClient, fila: Record<string, unknown>, autor: Autor) {
  const itemId = String(fila.item_id);
  const r = await registrarSinRetiroDeSolicitud(supabase, fila, autor);
  if (r.creado) await registrarCaso(supabase, itemId, autor, `Reembolso sin retiro registrado en Defectuosos (${numeroDiferencia(r.numero ?? 0)}); llega a Mermas por aprobar.`);
  else if (r.pendiente) {
    await registrarCaso(supabase, itemId, autor, `Reembolso sin retiro: no se registró solo en Defectuosos (${r.pendiente}). Regístralo a mano.`);
    await avisarCaso(supabase, fila, [{ a: "creador", titulo: `Registra el reembolso sin retiro: ${String(fila.nombre ?? "")}`, texto: `No se pudo registrar solo (${r.pendiente}). Regístralo en Inventario › Defectuosos › Registrar, origen «Reembolso sin retiro».` }], autor);
  }
}

const GRUPO_DE_SECCION = { reembolsos: GRUPO_FINANZAS, solicitudes: GRUPO_ABIERTOS, realizados: GRUPO_REALIZADOS } as const;

/**
 * Flujo nuevo (28 dic 2026): pasa la solicitud a otra etapa. Escribe la etapa, la etiqueta y el grupo de Monday que le corresponden (el tablero de Monday
 * no cambia), lo anota en el registro y avisa. Al quedar Hecho se borran los datos de pago, nunca de un reembolso sin pagar.
 */
export async function aplicarEtapa(supabase: SupabaseClient, fila: Record<string, unknown>, etapa: Etapa, autor: Autor, extra: Record<string, unknown> = {}, avisos: Aviso[] = []): Promise<{ error?: string }> {
  const itemId = String(fila.item_id);
  const antes = esEtapa(fila.etapa) ? fila.etapa : etapaDeEstado(fila.estado as string | null);
  const tipos = (fila.tipos as string[] | null) ?? [];
  const sinPagar = !fila.reembolsado_en && !extra.reembolsado_en && reembolsoSinPagar({ tipos, estado: estadoMondayDe(antes), comprobante: extra.comprobante ?? fila.comprobante });
  if (etapa === "hecho" && sinPagar) return { error: "Un reembolso queda Hecho solo cuando está pagado." };
  const grupo = GRUPO_DE_SECCION[seccionDe(etapa)];
  const set: Record<string, unknown> = { etapa, estado: estadoMondayDe(etapa), grupo, ...extra, ...selloCaso(autor) };
  // Un cambio, retiro o complemento terminado: atención al cliente le avisa al cliente (en un reembolso ya se le mandó el comprobante).
  if (etapa === "hecho" && tipoDeSolicitud(tipos) !== "reembolso" && fila.notificar !== "Hecho") {
    set.notificar = "Notificar";
    set.fecha_notificacion = hoyPanama();
  }
  const { error } = await supabase.from("mon_postventa").update(set).eq("item_id", itemId);
  if (error) return { error: /column|schema cache/.test(error.message) ? "Falta correr en Supabase la migración 1249 (Cambios y reembolsos con plantilla única)." : "No se pudo guardar." };
  if (etapa === "hecho") await supabase.from("postventa_cuentas").delete().eq("item_id", itemId);
  if (antes !== etapa) await registrarCaso(supabase, itemId, autor, `Estado: ${nombreEtapa(antes)} → ${nombreEtapa(etapa)}`);
  await avisarCaso(supabase, fila, avisos, autor);
  const campos = camposReflejados(set);
  if (etapa === "hecho" && fila.origen === "sistema") campos.push("cuenta");
  despues(() => reflejarCasoEnMonday(supabase, itemId, campos));
  return {};
}

/** Si el reparto de la solicitud ya se entregó (ENTREGADO en Envíos Delivery). */
async function repartoEntregado(supabase: SupabaseClient, despachoItemId: unknown, entregadoEn: unknown): Promise<boolean> {
  if (entregadoEn) return true;
  if (typeof despachoItemId !== "string" || !despachoItemId) return false;
  const { data } = await supabase.from("mon_despachos").select("estado").eq("item_id", despachoItemId).maybeSingle();
  return String(data?.estado ?? "").toUpperCase() === "ENTREGADO";
}

/**
 * Flujo nuevo: cierra la solicitud (Hecho) si ya se entregó lo que salía, llegó lo que volvía y, en un reembolso, se pagó y se le mandó el comprobante.
 * Se llama después de cada paso que puede terminarla. Devuelve si quedó Hecho.
 */
export async function revisarCierre(supabase: SupabaseClient, itemId: string, autor: Autor): Promise<boolean> {
  const { data: fila } = await supabase.from("mon_postventa").select("*").eq("item_id", itemId).maybeSingle();
  // Solo las creadas con la plantilla (con código): las de antes siguen como estaban, con su Estado a mano.
  if (!fila || fila.archivado_en || !fila.codigo) return false;
  const etapa = esEtapa(fila.etapa) ? fila.etapa : etapaDeEstado(fila.estado as string | null);
  const tipos = (fila.tipos as string[] | null) ?? [];
  const tipo = tipoDeSolicitud(tipos);
  if (!tipo || etapa === "hecho" || etapa === "por_validar" || etapa === "falta_informacion") return false;
  const lista = listaParaHecho({
    tipo,
    seRetira: (fila.se_retira as boolean | null) ?? (tipos.includes("retiro") ? true : null),
    repartoEntregado: await repartoEntregado(supabase, fila.despacho_item_id, fila.entregado_en),
    pagado: !!fila.reembolsado_en || !!fila.comprobante || etapa === "pagado",
    enviado: fila.notificar === "Hecho",
  });
  if (!lista) return false;
  const r = await aplicarEtapa(supabase, fila, "hecho", autor);
  return !r.error;
}

/**
 * Cuando el reparto de una solicitud se marca ENTREGADO en Envíos Delivery, la solicitud pasa a Hecho (con sus automatizaciones). Un reembolso sin pagar no
 * (28 dic 2026): sigue abierto, con los datos de pago del cliente, y queda anotado que el retiro ya se entregó. Las del flujo nuevo se cierran solo si
 * ya está todo (`revisarCierre`).
 */
export async function hechoDesdeDespacho(supabase: SupabaseClient, despachoItemId: string, autor: Autor): Promise<void> {
  const { data } = await supabase.from("mon_postventa").select("*").eq("despacho_item_id", despachoItemId).is("archivado_en", null);
  for (const fila of (data ?? []) as Record<string, unknown>[]) {
    if (fila.estado === "Hecho") continue;
    if (esEtapa(fila.etapa)) {
      const quien = { ...autor, nombre: `${autor.nombre} (entregado en Envíos Delivery)` };
      await supabase.from("mon_postventa").update({ entregado_en: new Date().toISOString() }).eq("item_id", String(fila.item_id)).is("entregado_en", null);
      const cerrada = await revisarCierre(supabase, String(fila.item_id), quien);
      if (!cerrada) await registrarCaso(supabase, String(fila.item_id), quien, fila.etapa === "por_reembolsar" ? "El retiro se entregó. Falta pagar el reembolso: no pasa a Hecho y se guardan los datos de pago." : "El reparto se entregó.");
      continue;
    }
    if (reembolsoSinPagar({ tipos: (fila.tipos as string[] | null) ?? [], estado: (fila.estado as string | null) ?? null, comprobante: fila.comprobante })) {
      await registrarCaso(supabase, String(fila.item_id), autor, "El retiro se entregó en Envíos Delivery. El reembolso sigue sin pagar: no pasa a Hecho y se guardan los datos de pago hasta que se pague.");
      continue;
    }
    await aplicarEstado(supabase, fila, "Hecho", { ...autor, nombre: `${autor.nombre} (entregado en Envíos Delivery)` });
  }
}

/** Las reglas de cada mañana sobre las solicitudes de los últimos 60 días. Devuelve cuántas cambió. Sin la migración 0972, no hace nada. */
export async function correrReglasDelDia(supabase: SupabaseClient): Promise<number> {
  const desde = new Date(Date.now() - 60 * 86_400_000).toISOString();
  const { data, error } = await supabase
    .from("mon_postventa")
    .select("*")
    .is("archivado_en", null)
    .gte("creado_monday", desde)
    .or("estado.eq.Asignado,notificar.eq.Notificar");
  if (error || !data?.length) return 0;
  const filas = data as Record<string, unknown>[];
  const cambios = reglasDelDia(
    filas.map((f) => ({
      itemId: String(f.item_id),
      nombre: String(f.nombre ?? ""),
      tipos: (f.tipos as string[] | null) ?? [],
      estado: (f.estado as string | null) ?? null,
      fecha: (f.fecha as string | null) ?? null,
      notificar: (f.notificar as string | null) ?? null,
      fechaNotificacion: (f.fecha_notificacion as string | null) ?? null,
      etapa: (f.etapa as string | null) ?? null,
    })),
    hoyPanama(),
  );
  const autor: Autor = { id: null, nombre: "Regla diaria" };
  for (const c of cambios) {
    const fila = filas.find((f) => f.item_id === c.itemId)!;
    const { error: e } = await supabase.from("mon_postventa").update({ ...c.set, ...selloCaso(autor) }).eq("item_id", c.itemId);
    if (e) continue;
    await registrarCaso(supabase, c.itemId, autor, c.texto);
    await avisarCaso(supabase, fila, c.avisos, autor);
    despues(() => reflejarCasoEnMonday(supabase, c.itemId, camposReflejados(c.set)));
  }
  return cambios.length;
}
