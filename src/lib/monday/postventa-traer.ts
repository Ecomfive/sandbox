// Cambios y reembolsos › desde Monday (10 dic 2026, pedido de Jhokser: «todo lo que se cambie en Monday también se debe mostrar en el sistema»). Una
// solicitud creada o cambiada en el sistema ya no se pisa entera con la lectura: se junta campo por campo con las reglas de `postventa-sync.ts`. También
// entran sus actualizaciones y los archivos nuevos de la columna Adjunto. Un Estado cambiado en Monday hace aquí lo mismo que cambiado a mano (grupo,
// Notificar al cliente y avisos).

import type { SupabaseClient } from "@supabase/supabase-js";
import { normalizar } from "../finanzas/clasificacion";
import { aplicarEstado, registrarCaso } from "../postventa/servidor";
import { casoDeItem, extrasDeItem, notaSinDatos, sincronizarPostventa, type ItemPostventa } from "./postventa";
import { reflejarCasoEnMonday } from "./postventa-escribir";
import { archivosNuevos, fusion, valoresDeFila, valoresDeItem, type BaseMonday, type CampoSincronizado } from "./postventa-sync";

type Obj = Record<string, unknown>;
const AUTOR = { id: null, nombre: "Monday" };
const NOMBRES: Record<CampoSincronizado, string> = {
  nombre: "Solicitud",
  grupo: "Grupo",
  estado: "Estado",
  reembolso: "Valor reembolso",
  valor_envio: "Valor de envío",
  fecha: "Fecha",
  seguimiento: "Seguimiento",
  notificar: "Notificar al cliente",
  fecha_notificacion: "Fecha notificación",
  responsable: "Encargado",
  cuenta: "Datos para el reembolso",
};

/** Lo que se parece a una actualización que escribió el propio sistema antes de recordarlas. */
const delSistema = (texto: string) => /Creada en el sistema|^Unida con la solicitud del sistema/i.test(texto);
const plano = (t: string) => normalizar(t).replace(/\s+/g, " ").trim();

/** Las actualizaciones de Monday que el sistema no tiene (ni las escribió él). */
async function traerNotas(supabase: SupabaseClient, itemId: string, item: ItemPostventa, base: BaseMonday) {
  const candidatas = item.comentarios.filter((c) => c.id && !(base.propias ?? []).includes(c.id) && !delSistema(c.texto));
  if (!candidatas.length) return;
  const { data: ya } = await supabase.from("postventa_notas").select("monday_id, texto, autor_nombre").eq("item_id", itemId).limit(500);
  const ids = new Set((ya ?? []).map((n) => n.monday_id as string | null).filter(Boolean));
  const textos = new Set((ya ?? []).map((n) => plano(`${n.autor_nombre ?? ""}: ${n.texto}`)));
  const nuevas = candidatas
    .filter((c) => !ids.has(c.id!) && !textos.has(plano(c.texto)))
    .map((c) => ({ item_id: itemId, monday_id: c.id!, texto: notaSinDatos(c.texto).slice(0, 3000), autor_nombre: c.autor?.slice(0, 120) || "Monday", creado_en: c.creado || new Date().toISOString() }))
    .filter((n) => n.texto);
  if (nuevas.length) await supabase.from("postventa_notas").upsert(nuevas, { onConflict: "monday_id", ignoreDuplicates: true });
}

/** Junta una solicitud con su ítem de Monday. */
async function juntar(supabase: SupabaseClient, fila: Obj, item: ItemPostventa, personas: { id: string; nombre: string }[]) {
  const itemId = String(fila.item_id);
  const base = ((fila.monday_valores as BaseMonday | null) ?? {}) as BaseMonday;
  const { data: cuenta } = await supabase.from("postventa_cuentas").select("datos").eq("item_id", itemId).maybeSingle();
  const encargado = personas.find((p) => p.id === fila.responsable_id)?.nombre ?? (fila.responsable_texto as string | null) ?? null;
  const sistema = valoresDeFila(fila, { responsable: encargado, cuenta: (cuenta?.datos as string | undefined) ?? null });
  const monday = valoresDeItem(item);
  const { aplicar, enviar } = fusion(sistema, base.campos, monday, {
    mondayDespues: Date.parse(item.updated_at ?? "") > Date.parse(String(fila.editado_en ?? "")),
    delSistema: fila.origen === "sistema",
  });

  // Primero se recuerda lo que dice Monday: lo que se escriba al aplicarlo ya parte de ahí.
  await supabase.from("mon_postventa").update({ monday_valores: { ...base, campos: monday } }).eq("item_id", itemId);

  const caso = casoDeItem(item);
  const mas = extrasDeItem(item);
  const set: Obj = {};
  const dichos: string[] = [];
  let estado: string | null | undefined;
  for (const campo of aplicar) {
    if (campo === "estado") {
      estado = (monday.estado as string | null) ?? null;
      continue;
    }
    if (campo === "cuenta") {
      // Terminada la solicitud, la cuenta no vuelve (se borra sola al pasar a Hecho).
      if (normalizar(String(monday.estado ?? "")) === "HECHO") continue;
      const datos = item.otras?.cuenta?.trim().slice(0, 1000);
      if (datos) await supabase.from("postventa_cuentas").upsert({ item_id: itemId, datos }, { onConflict: "item_id" });
      else await supabase.from("postventa_cuentas").delete().eq("item_id", itemId);
      dichos.push(`${NOMBRES.cuenta} actualizados`);
      continue;
    }
    if (campo === "responsable") {
      const texto = item.otras?.responsable?.trim() ?? "";
      const persona = personas.find((p) => texto.split(",").some((t) => normalizar(t.trim()) === normalizar(p.nombre)));
      set.responsable_id = persona?.id ?? null;
      set.responsable_texto = persona ? null : texto.slice(0, 120) || null;
    } else if (campo === "grupo") set.grupo = monday.grupo;
    else if (campo === "nombre") set.nombre = caso.nombre;
    else if (campo === "seguimiento") set.seguimiento = mas.seguimiento;
    else set[campo] = monday[campo] ?? null;
    dichos.push(`${NOMBRES[campo]}: ${campo === "responsable" ? (item.otras?.responsable?.trim() || "vacío") : (monday[campo] ?? "vacío")}`);
  }
  const adjuntos = (fila.adjuntos as string[] | null) ?? [];
  const nuevos = archivosNuevos(mas.adjuntos, adjuntos);
  if (nuevos.length) {
    set.adjuntos = [...adjuntos, ...nuevos].slice(-20);
    dichos.push(nuevos.length === 1 ? "Un archivo nuevo" : `${nuevos.length} archivos nuevos`);
  }
  if (Object.keys(set).length) await supabase.from("mon_postventa").update({ ...set, actualizado_monday: item.updated_at }).eq("item_id", itemId);
  if (dichos.length) await registrarCaso(supabase, itemId, AUTOR, `Cambiado en Monday. ${dichos.join("; ")}`);
  if (estado !== undefined) await aplicarEstado(supabase, { ...fila, ...set }, estado, AUTOR, set.grupo ? { grupo: set.grupo } : {});
  await traerNotas(supabase, itemId, item, base);
  if (enviar.length) await reflejarCasoEnMonday(supabase, itemId, enviar);
}

/** Junta con Monday las solicitudes cambiadas o creadas en el sistema que vinieron en una página de la lectura. Sin la migración 1014, nada. */
export async function fusionarConMonday(supabase: SupabaseClient, items: ItemPostventa[], inicio: number): Promise<void> {
  const porMonday = new Map(items.map((i) => [i.id, i]));
  const ids = [...porMonday.keys()];
  const filas: { fila: Obj; item: ItemPostventa }[] = [];
  for (let i = 0; i < ids.length; i += 200) {
    const parte = ids.slice(i, i + 200);
    const [propias, enviadas] = await Promise.all([
      supabase.from("mon_postventa").select("*").in("item_id", parte).not("editado_en", "is", null),
      supabase.from("mon_postventa").select("*").in("monday_id", parte),
    ]);
    for (const f of (propias.data ?? []) as Obj[]) filas.push({ fila: f, item: porMonday.get(String(f.item_id))! });
    for (const f of (enviadas.data ?? []) as Obj[]) filas.push({ fila: f, item: porMonday.get(String(f.monday_id))! });
  }
  // Lo que se esté cambiando en el sistema mientras llegaba la lectura se junta en la próxima: lo leído ya puede estar viejo.
  const pendientes = filas.filter(({ fila }) => "monday_valores" in fila && !fila.archivado_en && !(Date.parse(String(fila.editado_en ?? "")) > inicio));
  if (!pendientes.length) return;
  const { data: perfiles } = await supabase.from("perfiles").select("id, nombre, email").eq("activo", true);
  const personas = (perfiles ?? []).map((p) => ({ id: p.id as string, nombre: (p.nombre as string | null) ?? String(p.email).split("@")[0] }));
  for (let i = 0; i < pendientes.length; i += 5) {
    await Promise.all(pendientes.slice(i, i + 5).map(({ fila, item }) => juntar(supabase, fila, item, personas).catch((e) => console.error("[monday-postventa]", fila.item_id, e))));
  }
}

/** La lectura del tablero de cambios y reembolsos, juntando lo que cambió en los dos lados. */
export const traerCambiosDeMonday = (supabase: SupabaseClient, limite: number) => sincronizarPostventa(supabase, limite, fusionarConMonday);
