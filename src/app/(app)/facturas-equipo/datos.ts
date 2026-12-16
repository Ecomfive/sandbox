// Facturas del equipo: lo que leen las tres pestañas (servidor; cada página revisa antes el permiso).

import type { SupabaseClient } from "@supabase/supabase-js";
import { traerTodasConError } from "@/lib/supabase/paginar";

export interface FilaFactura {
  id: string;
  usuarioId: string;
  usuarioNombre: string;
  correoCuenta: string | null;
  remitente: string | null;
  asunto: string | null;
  servicio: string | null;
  proveedor: string | null;
  fecha: string | null;
  total: number | null;
  moneda: string;
  itbms: number | null;
  numero: string | null;
  concepto: string | null;
  tarjeta4: string | null;
  tienePdf: boolean;
  estado: "por_revisar" | "en_libro" | "devuelta" | "descartada";
  automatica: boolean;
  suscripcionId: string | null;
  movimientoId: string | null;
  revisadoPor: string | null;
  nota: string | null;
}

export interface FilaSuscripcion {
  id: string;
  servicio: string;
  proveedor: string | null;
  correoCuenta: string;
  responsableId: string | null;
  responsable: string | null;
  tarjeta4: string | null;
  moneda: string;
  montoHabitual: number | null;
  periodicidad: "mensual" | "anual" | "semanal" | "irregular" | null;
  diaCobro: number | null;
  ultimoCobro: string | null;
  proximoCobro: string | null;
  unidadId: string | null;
  tipoId: string | null;
  cuentaId: string | null;
  enEerr: boolean;
  enFlujo: boolean;
  registrarSolo: boolean;
  activa: boolean;
  notas: string | null;
  facturas: number;
}

const num = (v: unknown) => (v === null || v === undefined || v === "" ? null : Number(v));

export async function leerFacturas(supabase: SupabaseClient, soloDe: string | null): Promise<FilaFactura[] | null> {
  const r = await traerTodasConError<Record<string, unknown>>((d, h) => {
    let q = supabase
      .from("fac_facturas")
      .select("id, usuario_id, usuario_nombre, correo_cuenta, remitente, asunto, servicio, proveedor, fecha, total, moneda, itbms, numero, concepto, tarjeta4, archivo_ruta, estado, automatica, suscripcion_id, movimiento_id, revisado_por_nombre, nota")
      .order("fecha", { ascending: false, nullsFirst: false })
      .order("id")
      .range(d, h);
    if (soloDe) q = q.eq("usuario_id", soloDe);
    return q;
  });
  if (r.error) return null;
  return (r.data ?? []).map((f) => ({
    id: String(f.id),
    usuarioId: String(f.usuario_id),
    usuarioNombre: String(f.usuario_nombre ?? ""),
    correoCuenta: (f.correo_cuenta as string | null) ?? null,
    remitente: (f.remitente as string | null) ?? null,
    asunto: (f.asunto as string | null) ?? null,
    servicio: (f.servicio as string | null) ?? null,
    proveedor: (f.proveedor as string | null) ?? null,
    fecha: f.fecha ? String(f.fecha).slice(0, 10) : null,
    total: num(f.total),
    moneda: String(f.moneda ?? "USD"),
    itbms: num(f.itbms),
    numero: (f.numero as string | null) ?? null,
    concepto: (f.concepto as string | null) ?? null,
    tarjeta4: (f.tarjeta4 as string | null) ?? null,
    tienePdf: !!f.archivo_ruta,
    estado: f.estado as FilaFactura["estado"],
    automatica: f.automatica === true,
    suscripcionId: (f.suscripcion_id as string | null) ?? null,
    movimientoId: (f.movimiento_id as string | null) ?? null,
    revisadoPor: (f.revisado_por_nombre as string | null) ?? null,
    nota: (f.nota as string | null) ?? null,
  }));
}

export async function leerSuscripciones(supabase: SupabaseClient): Promise<FilaSuscripcion[] | null> {
  const [s, f] = await Promise.all([
    supabase
      .from("fac_suscripciones")
      .select("id, servicio, proveedor, correo_cuenta, responsable_id, responsable_nombre, tarjeta4, moneda, monto_habitual, periodicidad, dia_cobro, ultimo_cobro, proximo_cobro, unidad_id, tipo_id, cuenta_id, en_eerr, en_flujo, registrar_solo, activa, notas")
      .order("servicio")
      .limit(2000),
    traerTodasConError<{ suscripcion_id: string | null }>((d, h) => supabase.from("fac_facturas").select("suscripcion_id").neq("estado", "descartada").order("id").range(d, h)),
  ]);
  if (s.error) return null;
  const cuenta = new Map<string, number>();
  for (const x of f.data ?? []) if (x.suscripcion_id) cuenta.set(x.suscripcion_id, (cuenta.get(x.suscripcion_id) ?? 0) + 1);
  return (s.data ?? []).map((x) => ({
    id: String(x.id),
    servicio: String(x.servicio),
    proveedor: (x.proveedor as string | null) ?? null,
    correoCuenta: String(x.correo_cuenta),
    responsableId: (x.responsable_id as string | null) ?? null,
    responsable: (x.responsable_nombre as string | null) ?? null,
    tarjeta4: (x.tarjeta4 as string | null) ?? null,
    moneda: String(x.moneda ?? "USD"),
    montoHabitual: num(x.monto_habitual),
    periodicidad: (x.periodicidad as FilaSuscripcion["periodicidad"]) ?? null,
    diaCobro: num(x.dia_cobro),
    ultimoCobro: x.ultimo_cobro ? String(x.ultimo_cobro).slice(0, 10) : null,
    proximoCobro: x.proximo_cobro ? String(x.proximo_cobro).slice(0, 10) : null,
    unidadId: (x.unidad_id as string | null) ?? null,
    tipoId: (x.tipo_id as string | null) ?? null,
    cuentaId: (x.cuenta_id as string | null) ?? null,
    enEerr: x.en_eerr !== false,
    enFlujo: x.en_flujo !== false,
    registrarSolo: x.registrar_solo === true,
    activa: x.activa !== false,
    notas: (x.notas as string | null) ?? null,
    facturas: cuenta.get(String(x.id)) ?? 0,
  }));
}

/** Lo que cuesta al mes: mensual tal cual, anual entre 12, semanal por 52/12. Solo activas en dólares. */
export function costoMensual(s: Pick<FilaSuscripcion, "montoHabitual" | "periodicidad" | "activa" | "moneda">): number {
  if (!s.activa || s.montoHabitual === null || s.moneda !== "USD") return 0;
  if (s.periodicidad === "mensual") return s.montoHabitual;
  if (s.periodicidad === "anual") return s.montoHabitual / 12;
  if (s.periodicidad === "semanal") return (s.montoHabitual * 52) / 12;
  return 0;
}

export const ETIQUETA_ESTADO: Record<FilaFactura["estado"], string> = {
  por_revisar: "Por revisar",
  en_libro: "En el libro",
  devuelta: "Devuelta",
  descartada: "Descartada",
};

export const ETIQUETA_PERIODICIDAD: Record<NonNullable<FilaSuscripcion["periodicidad"]>, string> = {
  mensual: "Mensual",
  anual: "Anual",
  semanal: "Semanal",
  irregular: "Irregular",
};
