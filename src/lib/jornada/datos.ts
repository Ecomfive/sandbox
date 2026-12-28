// Pedidos de tienda › Jornada de asesores: lo que la pantalla lee de la base (migración 1023): quién es asesor de qué tienda, su horario, los ratos de trabajo
// de `actividad_minutos` (sumados en la base con `jornada_tramos`) y lo que cada asesor reportó de hora extra. Solo servidor.

import type { SupabaseClient } from "@supabase/supabase-js";
import { traerTodasConError } from "@/lib/supabase/paginar";
import { sincronizarAsesores } from "./automaticos";
import { REGLAS_POR_DEFECTO, type DatosDia, type Horario, type Reglas } from "./calculo";
import { diaEnTienda, tiendasDelDia, tocaElPeriodo, type Ventana } from "./tiendas";
import { cicloDelDia, esZona, fechaEnZona, horaEnOtraZona, inicioDelDia, lunesDe, minutoDelDia, partirTramos, sumarDias, ZONA_POR_DEFECTO, type ZonaHorarios } from "./zona";

export interface AsesorJornada {
  id: string;
  nombre: string;
  tiendaId: string;
  tienda: string;
  ciclos: 1 | 2;
  ancla: string | null;
  /** Desde qué día rige el horario actual; antes se usa el «horario anterior» (ciclo 2). Null = siempre. */
  cambioDesde: string | null;
  /** [ciclo 0 o 1 de la rotación, 2 = horario anterior al cambio][día 0–6]. */
  horarios: Horario[][];
  /** 14 días: los 7 de la semana anterior y los 7 de la elegida. */
  dias: DatosDia[];
  /** No tiene ningún horario escrito (entró sola a la jornada y falta ponérselo en «Horarios y reglas»). */
  sinHorario: boolean;
}

export interface DatosJornada {
  /** La hora en que se muestra todo (la que eligió la persona con el interruptor o, si no, la de los horarios). */
  zona: ZonaHorarios;
  /** La hora en que están escritos los horarios guardados (`jornada_reglas.zona`): la que se ve y se cambia en «Horarios y reglas». */
  zonaBase: ZonaHorarios;
  reglas: Reglas;
  /** AAAA-MM-DD de hoy en la zona. */
  hoy: string;
  /** El lunes de la semana elegida y el de la anterior. */
  semana: string;
  anterior: string;
  /** Las últimas semanas para elegir, la de hoy primero. */
  semanas: string[];
  tiendas: { id: string; nombre: string }[];
  asesores: AsesorJornada[];
}

export const SEMANAS_PARA_ELEGIR = 12;

const LIBRE: Horario = { entra: null, sale: null, almuerzo: null };
const uno = <T,>(v: T | T[] | null | undefined): T | null => (Array.isArray(v) ? (v[0] ?? null) : (v ?? null));

/** Las reglas y la zona guardadas (o las de siempre, si la tabla todavía no existe). `null` = falta la migración. */
export async function cargarReglas(supabase: SupabaseClient): Promise<{ reglas: Reglas; zona: ZonaHorarios } | null> {
  const { data, error } = await supabase.from("jornada_reglas").select("leve, moderada, grave, extra, zona").eq("id", 1).maybeSingle();
  if (error) return null;
  if (!data) return { reglas: REGLAS_POR_DEFECTO, zona: ZONA_POR_DEFECTO };
  return { reglas: { leve: data.leve, moderada: data.moderada, grave: data.grave, extra: data.extra }, zona: esZona(data.zona) ? data.zona : ZONA_POR_DEFECTO };
}

/** La semana (lunes) válida: la pedida, si es un lunes de las últimas semanas; si no, la de hoy. */
export function semanaValida(pedida: string | null | undefined, hoy: string): string {
  const actual = lunesDe(hoy);
  if (!pedida || !/^\d{4}-\d{2}-\d{2}$/.test(pedida)) return actual;
  const lunes = lunesDe(pedida);
  const limite = sumarDias(actual, -7 * (SEMANAS_PARA_ELEGIR - 1));
  return lunes > actual || lunes < limite ? actual : lunes;
}

export async function cargarJornada(supabase: SupabaseClient, tiendas: { id: string; nombre: string }[], semanaPedida: string | null | undefined, zonaElegida: ZonaHorarios | null = null): Promise<DatosJornada | null> {
  const config = await cargarReglas(supabase);
  if (!config) return null;
  const { reglas } = config;
  // Las asesoras nuevas entran solas a la jornada, con la tienda de su ficha (17 dic 2026).
  await sincronizarAsesores(supabase);
  // Los horarios están escritos en `zonaBase`; con el interruptor se ve todo en otra hora: lo medido se cuenta en ella y los horarios se pasan a ella (17 dic 2026).
  const zonaBase = config.zona;
  const zona = zonaElegida ?? zonaBase;
  const aLaZona = (h: Horario): Horario => (zona === zonaBase ? h : { entra: horaEnOtraZona(h.entra, zonaBase, zona), sale: horaEnOtraZona(h.sale, zonaBase, zona), almuerzo: horaEnOtraZona(h.almuerzo, zonaBase, zona) });
  const ahora = Date.now();
  const hoy = fechaEnZona(ahora, zona);
  const semana = semanaValida(semanaPedida, hoy);
  const anterior = sumarDias(semana, -7);
  const fechas = Array.from({ length: 14 }, (_, i) => sumarDias(anterior, i));
  const semanas = Array.from({ length: SEMANAS_PARA_ELEGIR }, (_, i) => sumarDias(lunesDe(hoy), -7 * i));

  const tiendaIds = tiendas.length ? tiendas.map((t) => t.id) : ["00000000-0000-0000-0000-000000000000"];
  const primerDia = fechas[0];
  const ultimoDia = fechas[13];
  // La tienda de cada asesor con fechas (migración 1240): un asesor sale en la jornada de una tienda solo los días que le tocó. Sin la migración, la tienda de siempre (una por persona).
  const ventanasDe = new Map<string, Ventana[]>();
  const ventanasEnVista = await supabase.from("jornada_tiendas").select("usuario_id, tienda_id").in("tienda_id", tiendaIds).lte("desde", ultimoDia).or(`hasta.is.null,hasta.gte.${primerDia}`);
  const conVentanas = !ventanasEnVista.error;
  let usuariosEnVista: string[] = [];
  if (conVentanas) {
    usuariosEnVista = [...new Set((ventanasEnVista.data ?? []).map((v) => v.usuario_id as string))];
    // Todas sus temporadas (también las de tiendas que no se ven): hacen falta para saber qué días trabajó en dos tiendas a la vez.
    const todas = usuariosEnVista.length ? await supabase.from("jornada_tiendas").select("usuario_id, tienda_id, desde, hasta").in("usuario_id", usuariosEnVista).lte("desde", ultimoDia).or(`hasta.is.null,hasta.gte.${primerDia}`) : { data: [], error: null };
    if (todas.error) return null;
    for (const v of todas.data ?? []) (ventanasDe.get(v.usuario_id as string) ?? ventanasDe.set(v.usuario_id as string, []).get(v.usuario_id as string)!).push({ tiendaId: v.tienda_id as string, desde: v.desde as string, hasta: (v.hasta as string | null) ?? null });
  }
  let consulta = supabase
    .from("jornada_asesores")
    .select("usuario_id, tienda_id, ciclos, ancla, cambio_desde, perfiles!inner(nombre, email, activo), tiendas(nombre)")
    // Una cuenta suspendida o eliminada ya no es asesora de la jornada: no debe salir ni sumar «no se conectó».
    .eq("perfiles.activo", true);
  consulta = conVentanas ? consulta.in("usuario_id", usuariosEnVista.length ? usuariosEnVista : ["00000000-0000-0000-0000-000000000000"]) : consulta.in("tienda_id", tiendaIds);
  const { data: filas, error } = await consulta;
  if (error) return null;
  // Una entrada por persona y tienda: quien trabajó en dos tiendas en la semana elegida sale en las dos, cada una con sus días. Quien ya se fue de una tienda deja de salir en ella desde la semana
  // siguiente a su último día (la semana anterior solo se usa para comparar a quienes siguen; no basta para aparecer).
  const ultimoDeLaSemana = sumarDias(semana, 6);
  const filasPorTienda = (filas ?? []).flatMap((f) =>
    conVentanas
      ? tiendas.filter((t) => tocaElPeriodo(ventanasDe.get(f.usuario_id as string) ?? [], t.id, semana, ultimoDeLaSemana)).map((t) => ({ f, tiendaId: t.id, tiendaNombre: t.nombre }))
      : [{ f, tiendaId: f.tienda_id as string, tiendaNombre: null as string | null }],
  );
  const lista = filasPorTienda.map(({ f, tiendaId, tiendaNombre }) => ({
    id: f.usuario_id as string,
    tiendaId,
    ciclos: (f.ciclos === 2 ? 2 : 1) as 1 | 2,
    ancla: (f.ancla as string | null) ?? null,
    cambioDesde: (f.cambio_desde as string | null) ?? null,
    nombre: uno(f.perfiles as { nombre: string | null; email: string } | { nombre: string | null; email: string }[] | null)?.nombre || uno(f.perfiles as { nombre: string | null; email: string } | { nombre: string | null; email: string }[] | null)?.email || "Sin nombre",
    tienda: tiendaNombre ?? uno(f.tiendas as { nombre: string } | { nombre: string }[] | null)?.nombre ?? "—",
  }));
  if (!lista.length) return { zona, zonaBase, reglas, hoy, semana, anterior, semanas, tiendas, asesores: [] };
  const ids = [...new Set(lista.map((a) => a.id))];

  const desde = new Date(inicioDelDia(fechas[0], zona)).toISOString();
  const hasta = new Date(inicioDelDia(sumarDias(fechas[13], 1), zona)).toISOString();
  const [horarios, reportes, tramos] = await Promise.all([
    supabase.from("jornada_horarios").select("usuario_id, ciclo, dia, entra, sale, almuerzo").in("usuario_id", ids),
    supabase.from("jornada_reportes").select("usuario_id, dia, minutos").in("usuario_id", ids).gte("dia", fechas[0]).lte("dia", fechas[13]),
    traerTodasConError<{ usuario_id: string; desde: string; hasta: string }>(
      (a, b) => supabase.rpc("jornada_tramos", { p_usuarios: ids, p_desde: desde, p_hasta: hasta }).range(a, b) as unknown as PromiseLike<{ data: { usuario_id: string; desde: string; hasta: string }[] | null; error: unknown }>,
    ),
  ]);
  if (horarios.error || reportes.error || tramos.error) return null;

  const horarioDe = new Map<string, Horario>();
  for (const h of horarios.data ?? []) horarioDe.set(`${h.usuario_id}|${h.ciclo}|${h.dia}`, { entra: h.entra, sale: h.sale, almuerzo: h.almuerzo });
  const reportadoDe = new Map<string, number>();
  for (const r of reportes.data ?? []) reportadoDe.set(`${r.usuario_id}|${r.dia}`, r.minutos);
  const tramosDe = new Map<string, { desde: string; hasta: string }[]>();
  for (const t of tramos.data ?? []) (tramosDe.get(t.usuario_id) ?? tramosDe.set(t.usuario_id, []).get(t.usuario_id)!).push(t);

  // Quien trabajó en dos tiendas a la vez: lo que hizo con cada una abierta (el minuto lleva la tienda que tenía en pantalla). Sin la migración 1240, se queda con todos sus minutos en cada tienda.
  const tramosDeTienda = new Map<string, Map<string, { desde: string; hasta: string }[]>>();
  const usuariosDeDos = new Map<string, Set<string>>();
  for (const a of lista) {
    const vs = ventanasDe.get(a.id) ?? [];
    if (conVentanas && fechas.some((f) => tiendasDelDia(vs, f).length > 1)) (usuariosDeDos.get(a.tiendaId) ?? usuariosDeDos.set(a.tiendaId, new Set()).get(a.tiendaId)!).add(a.id);
  }
  for (const [tiendaId, usuarios] of usuariosDeDos) {
    const lectura = await traerTodasConError<{ usuario_id: string; desde: string; hasta: string }>(
      (a, b) => supabase.rpc("jornada_tramos_tienda", { p_usuarios: [...usuarios], p_desde: desde, p_hasta: hasta, p_tienda: tiendaId }).range(a, b) as unknown as PromiseLike<{ data: { usuario_id: string; desde: string; hasta: string }[] | null; error: unknown }>,
    );
    if (lectura.error) continue;
    const porUsuario = new Map<string, { desde: string; hasta: string }[]>();
    for (const t of lectura.data ?? []) (porUsuario.get(t.usuario_id) ?? porUsuario.set(t.usuario_id, []).get(t.usuario_id)!).push(t);
    tramosDeTienda.set(tiendaId, porUsuario);
  }

  const ahoraMin = minutoDelDia(ahora, zona);
  const asesores = lista
    .map((a): AsesorJornada => {
      const vs = ventanasDe.get(a.id) ?? [];
      const porDia = partirTramos(tramosDe.get(a.id) ?? [], zona);
      const tramosEstaTienda = tramosDeTienda.get(a.tiendaId)?.get(a.id);
      const porDiaDeTienda = tramosEstaTienda ? partirTramos(tramosEstaTienda, zona) : null;
      const dias = fechas.map((fecha, i): DatosDia => {
        const lunes = i < 7 ? anterior : semana;
        const dia = i % 7;
        const ciclo = cicloDelDia(fecha, lunes, a.ancla, a.ciclos, a.cambioDesde);
        // Un día que no le tocó a esta tienda no cuenta aquí: ni horario, ni lo trabajado, ni la hora extra anotada.
        if (conVentanas && !diaEnTienda(vs, a.tiendaId, fecha)) {
          return { fecha, horario: LIBRE, tramos: [], reportado: null, momento: fecha < hoy ? "pasado" : fecha === hoy ? "hoy" : "futuro", ahora: fecha === hoy ? ahoraMin : null };
        }
        // Un día con dos tiendas abiertas cuenta, en cada una, lo que hizo con ella en pantalla (más lo que no es de ninguna tienda).
        const deDos = conVentanas && tiendasDelDia(vs, fecha).length > 1 && porDiaDeTienda !== null;
        return {
          fecha,
          horario: aLaZona(horarioDe.get(`${a.id}|${ciclo}|${dia}`) ?? LIBRE),
          tramos: (deDos ? porDiaDeTienda : porDia).get(fecha) ?? [],
          reportado: reportadoDe.get(`${a.id}|${fecha}`) ?? null,
          momento: fecha < hoy ? "pasado" : fecha === hoy ? "hoy" : "futuro",
          ahora: fecha === hoy ? ahoraMin : null,
        };
      });
      const horarios = [0, 1, 2].map((c) => Array.from({ length: 7 }, (_, d) => horarioDe.get(`${a.id}|${c}|${d}`) ?? LIBRE));
      return { ...a, horarios, dias, sinHorario: horarios.every((ciclo) => ciclo.every((h) => h.entra === null)) };
    })
    .sort((x, y) => x.tienda.localeCompare(y.tienda) || x.nombre.localeCompare(y.nombre));
  return { zona, zonaBase, reglas, hoy, semana, anterior, semanas, tiendas, asesores };
}
