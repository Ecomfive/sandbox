// Lo que lee de la base el aviso de los bancos (30 dic 2026) y su envío. Las reglas están en `avisos-bancos.ts`. Lo corre `/api/cron/bancos`.

import type { SupabaseClient } from "@supabase/supabase-js";
import { diaEnPanama } from "@/lib/dia-panama";
import { estadoDeFuentes, leerAjustesAvisos, lecturasConFalla, TAREAS_VIGILADAS, textoDelAviso, tocaAvisar, type AjustesAvisos, type CorridaTarea, type EstadoFuente, type FuenteBanco } from "./avisos-bancos";
import { tiendasYCuentas } from "./cobros-tiendas-contexto";
import { MODULO_CONTROL, personasDeBancos } from "./personas-bancos";

export const CLAVE_AVISOS = "conc_avisos_bancos";
const CLAVE_DIA = "conc_avisos_bancos_dia";

export interface EstadoBancos {
  fuentes: EstadoFuente[];
  fallas: string[];
  ajustes: AjustesAvisos;
}

/** null si el espacio no tiene las tiendas ni las cuentas que se concilian. */
export async function cargarEstadoBancos(supabase: SupabaseClient, ahora = Date.now()): Promise<EstadoBancos | null> {
  const { tiendas, cuentas } = await tiendasYCuentas(supabase);
  if (!tiendas.length || !cuentas.length) return null;
  const hoy = diaEnPanama(ahora);
  const fuente = (f: string, columna: "fecha" | "informe_fecha") => supabase.from("conc_fuentes_cobro").select(columna).eq("fuente", f).not(columna, "is", null).lte(columna, hoy).order(columna, { ascending: false }).limit(1);
  const [config, buzon, deCuentas, yappy, mipos, servientrega, corridas] = await Promise.all([
    supabase.from("fin_config").select("valor").eq("clave", CLAVE_AVISOS).maybeSingle(),
    supabase.from("conc_buzon").select("ultimo_error").maybeSingle(),
    Promise.all(cuentas.map((c) => supabase.from("conc_lineas").select("fecha").eq("cuenta_id", c.id).lte("fecha", hoy).order("fecha", { ascending: false }).limit(1))),
    fuente("yappy", "fecha"),
    fuente("mipos", "fecha"),
    fuente("servientrega", "informe_fecha"),
    Promise.all(Object.keys(TAREAS_VIGILADAS).map((t) => supabase.from("fin_tareas_ejecuciones").select("tarea, inicio, fin, ok").eq("tarea", t).order("inicio", { ascending: false }).limit(1))),
  ]);
  for (const r of [config, ...deCuentas, yappy, mipos, servientrega]) if (r.error) throw new Error(r.error.message);
  const dia = (r: { data: unknown }, columna: string) => {
    const v = (r.data as Record<string, unknown>[] | null)?.[0]?.[columna];
    return v ? String(v).slice(0, 10) : null;
  };
  const ultimas: Partial<Record<FuenteBanco, string | null>> = { yappy: dia(yappy, "fecha"), mipos_detalle: dia(mipos, "fecha"), servientrega: dia(servientrega, "informe_fecha") };
  cuentas.forEach((c, i) => (ultimas[c.clave] = dia(deCuentas[i], "fecha")));
  const ajustes = leerAjustesAvisos(config.data?.valor);
  const fallas = lecturasConFalla(corridas.flatMap((r) => (r.data ?? []) as CorridaTarea[]), ahora);
  if (buzon.data?.ultimo_error) fallas.push(`Correo de los bancos: ${buzon.data.ultimo_error}`);
  // Una cuenta que no existe en Finanzas no es un archivo que falte.
  const fuentes = estadoDeFuentes(ultimas, ajustes, hoy).filter((f) => f.fuente in ultimas);
  return { fuentes, fallas, ajustes };
}

/** Manda el aviso del día si falta algo. Se marca antes de mandarlo: dos ejecuciones juntas no lo repiten. */
export async function avisarBancos(supabase: SupabaseClient, ahora = Date.now()): Promise<{ avisados: number; motivo?: string }> {
  const hoy = diaEnPanama(ahora);
  const { data: marca, error } = await supabase.from("fin_config").select("valor").eq("clave", CLAVE_DIA).maybeSingle();
  if (error) throw new Error(error.message);
  if (!tocaAvisar(typeof marca?.valor === "string" ? marca.valor : null, hoy, ahora)) return { avisados: 0, motivo: "no toca" };
  const estado = await cargarEstadoBancos(supabase, ahora);
  if (!estado) return { avisados: 0, motivo: "sin cuentas" };
  const { error: e } = await supabase.from("fin_config").upsert([{ clave: CLAVE_DIA, valor: hoy, actualizado_en: new Date(ahora).toISOString() }]);
  if (e) throw new Error(e.message);
  const aviso = textoDelAviso(estado.fuentes, estado.fallas);
  if (!aviso) return { avisados: 0, motivo: "todo al día" };
  // Quien perdió el acceso o la cuenta deja de recibirlo.
  const personas = (await personasDeBancos(supabase)).filter((p) => estado.ajustes.personas.includes(p.id));
  if (!personas.length) return { avisados: 0, motivo: "nadie lo recibe" };
  const { error: ea } = await supabase.from("notificaciones_usuario").insert(
    personas.map((p) => ({
      usuario_id: p.id,
      tipo: "banco",
      ...aviso,
      href: p.modulos[MODULO_CONTROL] ? "/conciliacion-bancaria/control" : p.modulos["cobros-tiendas"] ? "/conciliacion-bancaria/cobros-tiendas" : p.modulos["conciliacion-bancaria"] ? "/conciliacion-bancaria" : "/extractos",
    })),
  );
  if (ea) throw new Error(ea.message);
  return { avisados: personas.length };
}
