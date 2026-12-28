"use server";

import { revalidatePath } from "next/cache";
import { registrarAuditoria } from "@/lib/auditoria";
import { esZona, lunesDe, NOMBRE_ZONA } from "@/lib/jornada/zona";
import { cargarDetalleDia, type DetalleDia } from "@/lib/jornada/detalle";
import { cargarReglas } from "@/lib/jornada/datos";
import { DESDE_SIEMPRE, tiendasDelDia } from "@/lib/jornada/tiendas";
import { esAdministrador } from "@/lib/permisos/acceso";
import { exigirAcceso } from "@/lib/seguridad/exigir-acceso";
import { createServiceClient } from "@/lib/supabase/server";
import { sinAccesoATiendas } from "@/lib/tienda/acceso";
import { mismaTiendaUnidad } from "@/lib/tienda/ordenes-finanzas";
import { zonaElegida } from "@/lib/zona-horaria";

// Pedidos de tienda › Jornada de asesores (módulo `tienda-jornada`, migración 1023). Cada acción revisa módulo y tienda en el servidor y devuelve `{ error }` como valor.

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const FECHA = /^\d{4}-\d{2}-\d{2}$/;
const RUTA = "/tienda-pedidos/jornada";
const entero = (v: unknown, min: number, max: number) => (typeof v === "number" && Number.isInteger(v) && v >= min && v <= max ? v : null);

const MIGRACION = "Falta correr la migración 1023 (Jornada de asesores).";

/**
 * La tienda de un asesor de la jornada, comprobada contra las tiendas de la persona: basta con poder ver una de las tiendas donde trabaja hoy (una persona con dos tiendas la ve quien
 * supervisa cualquiera de las dos). Sin la migración 1240, su tienda de siempre.
 */
async function tiendaDelAsesor(usuarioId: string): Promise<{ error: string } | { tiendaId: string }> {
  if (!UUID.test(usuarioId)) return { error: "No se reconoce al asesor." };
  const supabase = createServiceClient();
  const { data, error } = await supabase.from("jornada_asesores").select("tienda_id").eq("usuario_id", usuarioId).maybeSingle();
  if (error) return { error: MIGRACION };
  if (!data) return { error: "Ese asesor no está en la jornada." };
  const hoy = await supabase.from("jornada_tiendas").select("tienda_id").eq("usuario_id", usuarioId).is("hasta", null);
  const candidatas = [...new Set([data.tienda_id as string, ...(hoy.error ? [] : (hoy.data ?? []).map((v) => v.tienda_id as string))])];
  let ultimo: string | null = null;
  for (const id of candidatas) {
    const sin = await sinAccesoATiendas(supabase, [id]);
    if (!sin) return { tiendaId: id };
    ultimo = sin;
  }
  return { error: ultimo ?? "No tienes acceso a esa tienda." };
}

/** Lo que hizo un asesor en un día, hora por hora (lectura). */
export async function detalleDelDia(usuarioId: string, fecha: string, tiendaId?: string): Promise<{ error: string } | { detalle: DetalleDia }> {
  const acceso = await exigirAcceso({ modulo: "tienda-jornada" });
  if (acceso.error) return { error: acceso.error };
  if (!FECHA.test(fecha)) return { error: "La fecha no es válida." };
  const t = await tiendaDelAsesor(usuarioId);
  if ("error" in t) return t;
  const supabase = createServiceClient();
  const config = await cargarReglas(supabase);
  if (!config) return { error: MIGRACION };
  // Un día con dos tiendas abiertas: solo lo que la persona hizo con la tienda que se está mirando (la tienda se comprueba contra las de quien pregunta).
  let soloDeTienda: string | null = null;
  if (tiendaId) {
    if (!UUID.test(tiendaId)) return { error: "No se reconoce la tienda." };
    const sin = await sinAccesoATiendas(supabase, [tiendaId]);
    if (sin) return { error: sin };
    const { data: temporadas } = await supabase.from("jornada_tiendas").select("tienda_id, desde, hasta").eq("usuario_id", usuarioId);
    const deDos = tiendasDelDia((temporadas ?? []).map((v) => ({ tiendaId: v.tienda_id as string, desde: v.desde as string, hasta: (v.hasta as string | null) ?? null })), fecha);
    if (deDos.length > 1 && deDos.includes(tiendaId)) soloDeTienda = tiendaId;
  }
  const detalle = await cargarDetalleDia(supabase, usuarioId, fecha, (await zonaElegida()) ?? config.zona, soloDeTienda);
  return detalle ? { detalle } : { error: "No se pudo leer lo que hizo ese día." };
}

/** Desde cuántos minutos una falta es leve, moderada o grave, desde cuántos cuenta la hora extra y la hora en que están escritos los horarios. */
export async function guardarReglas(entrada: { leve: number; moderada: number; grave: number; extra: number; zona: string }): Promise<{ error?: string }> {
  const acceso = await exigirAcceso({ modulo: "tienda-jornada", escritura: true, todaLaEmpresa: true });
  if (acceso.error) return { error: acceso.error };
  const leve = entero(entrada.leve, 1, 120);
  const moderada = entero(entrada.moderada, 1, 240);
  const grave = entero(entrada.grave, 1, 480);
  const extra = entero(entrada.extra, 1, 240);
  if (leve === null || moderada === null || grave === null || extra === null) return { error: "Escribe minutos enteros: leve hasta 120, moderada hasta 240, grave hasta 480 y la hora extra hasta 240." };
  if (!(leve <= moderada && moderada <= grave)) return { error: "Leve, moderada y grave deben ir de menor a mayor." };
  if (!esZona(entrada.zona)) return { error: "No se reconoce esa hora." };
  const supabase = createServiceClient();
  const antes = await cargarReglas(supabase);
  const { error } = await supabase.from("jornada_reglas").upsert({ id: 1, leve, moderada, grave, extra, zona: entrada.zona, actualizado_en: new Date().toISOString() });
  if (error) return { error: error.code === "42P01" ? MIGRACION : "No se pudieron guardar las reglas." };
  await registrarAuditoria({
    accion: "editar_reglas_jornada",
    entidad: "jornada_asesores",
    detalle: `Reglas de la jornada: leve ${leve}, moderada ${moderada}, grave ${grave}, hora extra ${extra} min; horarios en hora de ${NOMBRE_ZONA[entrada.zona]}`,
    antes: antes ? { leve: String(antes.reglas.leve), moderada: String(antes.reglas.moderada), grave: String(antes.reglas.grave), extra: String(antes.reglas.extra), zona: antes.zona } : undefined,
    despues: { leve: String(leve), moderada: String(moderada), grave: String(grave), extra: String(extra), zona: entrada.zona },
  });
  revalidatePath(RUTA);
  return {};
}

/** Pone a una persona entre los asesores de una tienda. */
export async function agregarAsesor(usuarioId: string, tiendaId: string): Promise<{ error?: string }> {
  const acceso = await exigirAcceso({ modulo: "tienda-jornada", escritura: true });
  if (acceso.error) return { error: acceso.error };
  if (!UUID.test(usuarioId) || !UUID.test(tiendaId)) return { error: "Elige a la persona y la tienda." };
  const supabase = createServiceClient();
  const sin = await sinAccesoATiendas(supabase, [tiendaId]);
  if (sin) return { error: sin };
  const [{ data: perfil }, { data: tienda }] = await Promise.all([supabase.from("perfiles").select("id, nombre, activo, tiendas_permitidas").eq("id", usuarioId).maybeSingle(), supabase.from("tiendas").select("id, nombre").eq("id", tiendaId).maybeSingle()]);
  if (!perfil?.activo || !tienda) return { error: "No se encontró a esa persona o esa tienda." };
  // Seguridad (19 dic 2026): estar en la jornada deja ver lo que la persona hace (su auditoría y sus chats). Quien no es administrador solo
  // agrega a gente de esa tienda: limitada a sus tiendas y con esta entre ellas. Un administrador puede agregar a cualquiera.
  if (!acceso.usuario || !esAdministrador(acceso.usuario)) {
    const unidades = Array.isArray(perfil.tiendas_permitidas) ? (perfil.tiendas_permitidas as string[]) : [];
    const { data: suyas } = unidades.length ? await supabase.from("fin_unidades").select("nombre").in("id", unidades) : { data: [] };
    if (!(suyas ?? []).some((u) => mismaTiendaUnidad(tienda.nombre as string, u.nombre as string)))
      return { error: `Solo puedes agregar a alguien que trabaje en ${tienda.nombre} (limitado a esa tienda). Para otra persona, pídeselo a un administrador.` };
  }
  const { error } = await supabase.from("jornada_asesores").insert({ usuario_id: usuarioId, tienda_id: tiendaId });
  if (error) return { error: error.code === "23505" ? "Esa persona ya está en la jornada." : error.code === "42P01" ? MIGRACION : "No se pudo agregar." };
  // Su tienda con fechas (migración 1240); sin ella, la jornada sigue con la tienda de siempre.
  await supabase.from("jornada_tiendas").insert({ usuario_id: usuarioId, tienda_id: tiendaId, desde: DESDE_SIEMPRE });
  await registrarAuditoria({ accion: "agregar_asesor_jornada", entidad: "jornada_asesores", entidadId: usuarioId, detalle: `${perfil.nombre ?? "Una persona"} entra a la jornada de ${tienda.nombre}` });
  revalidatePath(RUTA);
  return {};
}

/** Saca a una persona de la jornada (se borran su horario y lo que se anotó de ella). */
export async function quitarAsesor(usuarioId: string): Promise<{ error?: string }> {
  const acceso = await exigirAcceso({ modulo: "tienda-jornada", escritura: true });
  if (acceso.error) return { error: acceso.error };
  const t = await tiendaDelAsesor(usuarioId);
  if ("error" in t) return t;
  const supabase = createServiceClient();
  const { error } = await supabase.from("jornada_asesores").delete().eq("usuario_id", usuarioId);
  if (error) return { error: "No se pudo quitar." };
  await supabase.from("jornada_reportes").delete().eq("usuario_id", usuarioId);
  // Sus temporadas en las tiendas (migración 1240); sin la migración no hay nada que borrar.
  await supabase.from("jornada_tiendas").delete().eq("usuario_id", usuarioId);
  await registrarAuditoria({ accion: "quitar_asesor_jornada", entidad: "jornada_asesores", entidadId: usuarioId, detalle: "Salió de la jornada de asesores" });
  revalidatePath(RUTA);
  return {};
}

export interface HorarioDia {
  dia: number;
  /** Minutos desde la medianoche; todos null = día libre. */
  entra: number | null;
  sale: number | null;
  almuerzo: number | null;
}

/** Guarda el horario de uno o varios días de un ciclo (entrada, salida y almuerzo). */
export async function guardarHorarios(usuarioId: string, ciclo: number, dias: HorarioDia[]): Promise<{ error?: string }> {
  const acceso = await exigirAcceso({ modulo: "tienda-jornada", escritura: true });
  if (acceso.error) return { error: acceso.error };
  if (entero(ciclo, 0, 2) === null || !Array.isArray(dias) || dias.length < 1 || dias.length > 7) return { error: "El horario no es válido." };
  const filas: { usuario_id: string; ciclo: number; dia: number; entra: number | null; sale: number | null; almuerzo: number | null }[] = [];
  for (const d of dias) {
    const dia = entero(d?.dia, 0, 6);
    if (dia === null) return { error: "El día no es válido." };
    if (d.entra === null && d.sale === null && d.almuerzo === null) {
      filas.push({ usuario_id: usuarioId, ciclo, dia, entra: null, sale: null, almuerzo: null });
      continue;
    }
    const entra = entero(d.entra, 0, 1439);
    const sale = entero(d.sale, 1, 1440);
    const almuerzo = d.almuerzo === null ? null : entero(d.almuerzo, 0, 1439);
    if (entra === null || sale === null) return { error: "Escribe la hora de entrada y la de salida." };
    if (sale <= entra) return { error: "La salida tiene que ser después de la entrada." };
    if (almuerzo !== null && (almuerzo < entra || almuerzo + 60 > sale)) return { error: "El almuerzo tiene que caer dentro del turno." };
    filas.push({ usuario_id: usuarioId, ciclo, dia, entra, sale, almuerzo });
  }
  const t = await tiendaDelAsesor(usuarioId);
  if ("error" in t) return t;
  const supabase = createServiceClient();
  const { error } = await supabase.from("jornada_horarios").upsert(filas, { onConflict: "usuario_id,ciclo,dia" });
  if (error) return { error: "No se pudo guardar el horario." };
  await registrarAuditoria({ accion: "editar_horario_jornada", entidad: "jornada_asesores", entidadId: usuarioId, detalle: `Cambió el horario de ${filas.length} día${filas.length === 1 ? "" : "s"} (${ciclo === 0 ? "semana A" : ciclo === 1 ? "semana B" : "horario anterior"})` });
  revalidatePath(RUTA);
  return {};
}

/** Cuántas semanas tiene la rotación de un asesor (1 = fijo, 2 = se alterna cada lunes) y el lunes en que empieza la semana A. */
export async function guardarRotacion(usuarioId: string, ciclos: number, ancla: string | null): Promise<{ error?: string }> {
  const acceso = await exigirAcceso({ modulo: "tienda-jornada", escritura: true });
  if (acceso.error) return { error: acceso.error };
  if (ciclos !== 1 && ciclos !== 2) return { error: "La rotación es de una o de dos semanas." };
  if (ancla !== null && !FECHA.test(ancla)) return { error: "La fecha no es válida." };
  const t = await tiendaDelAsesor(usuarioId);
  if ("error" in t) return t;
  const supabase = createServiceClient();
  const { error } = await supabase.from("jornada_asesores").update({ ciclos, ancla: ancla ? lunesDe(ancla) : null }).eq("usuario_id", usuarioId);
  if (error) return { error: "No se pudo guardar la rotación." };
  await registrarAuditoria({ accion: "editar_rotacion_jornada", entidad: "jornada_asesores", entidadId: usuarioId, detalle: ciclos === 2 ? `Rota cada semana (semana A desde el ${ancla ? lunesDe(ancla) : "—"})` : "Horario fijo, sin rotación" });
  revalidatePath(RUTA);
  return {};
}

/** Anota lo que el asesor avisó de hora extra en un día (minutos); null lo borra. */
export async function guardarReporte(usuarioId: string, fecha: string, minutos: number | null): Promise<{ error?: string }> {
  const acceso = await exigirAcceso({ modulo: "tienda-jornada", escritura: true });
  if (acceso.error) return { error: acceso.error };
  if (!FECHA.test(fecha)) return { error: "La fecha no es válida." };
  const t = await tiendaDelAsesor(usuarioId);
  if ("error" in t) return t;
  const supabase = createServiceClient();
  if (minutos === null) {
    const { error } = await supabase.from("jornada_reportes").delete().eq("usuario_id", usuarioId).eq("dia", fecha);
    if (error) return { error: "No se pudo quitar lo anotado." };
  } else {
    const m = entero(minutos, 0, 1440);
    if (m === null) return { error: "Escribe las horas extra que avisó, de 0 a 24." };
    const { error } = await supabase.from("jornada_reportes").upsert({ usuario_id: usuarioId, dia: fecha, minutos: m, anotado_por: acceso.usuario?.id ?? null, actualizado_en: new Date().toISOString() });
    if (error) return { error: "No se pudo anotar." };
  }
  await registrarAuditoria({ accion: "anotar_extra_jornada", entidad: "jornada_asesores", entidadId: usuarioId, detalle: minutos === null ? `Quitó la hora extra anotada del ${fecha}` : `Anotó ${minutos} min de hora extra reportada el ${fecha}` });
  revalidatePath(RUTA);
  return {};
}

/** Desde qué día rige el horario actual de un asesor (antes de esa fecha se usa su «horario anterior»); null = siempre el mismo. */
export async function guardarCambioDeHorario(usuarioId: string, desde: string | null): Promise<{ error?: string }> {
  const acceso = await exigirAcceso({ modulo: "tienda-jornada", escritura: true });
  if (acceso.error) return { error: acceso.error };
  if (desde !== null && !FECHA.test(desde)) return { error: "La fecha no es válida." };
  const t = await tiendaDelAsesor(usuarioId);
  if ("error" in t) return t;
  const supabase = createServiceClient();
  const { error } = await supabase.from("jornada_asesores").update({ cambio_desde: desde }).eq("usuario_id", usuarioId);
  if (error) return { error: error.code === "42703" ? "Falta correr la migración 1026 (cambio de horario)." : "No se pudo guardar la fecha." };
  await registrarAuditoria({ accion: "editar_cambio_horario_jornada", entidad: "jornada_asesores", entidadId: usuarioId, detalle: desde ? `El horario actual rige desde el ${desde}; antes, el horario anterior` : "Un solo horario, sin fecha de cambio" });
  revalidatePath(RUTA);
  return {};
}
