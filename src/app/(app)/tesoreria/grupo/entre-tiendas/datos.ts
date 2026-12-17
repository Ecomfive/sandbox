// Lo que lee la pestaña «Entre tiendas» (migración 1036): las tiendas de cada empresa, sus cuentas y los renglones.

import type { SupabaseClient } from "@supabase/supabase-js";
import { traerTodasConError } from "@/lib/supabase/paginar";
import { esTipoTiendas, type MovTiendas } from "@/lib/finanzas/cuentas-tiendas";

export const SIN_MIGRACION_1036 = "Falta correr la migración 1036 (cuentas entre tiendas) en Supabase.";

export interface TiendaCuenta {
  id: string;
  nombre: string;
  entidadId: string;
}

export interface FilaMovTiendas extends MovTiendas {
  origen: string;
  creadoPor: string | null;
  movSale: string | null;
  movEntra: string | null;
}

export interface DatosEntreTiendas {
  tiendas: TiendaCuenta[];
  empresas: { id: string; nombre: string }[];
  cuentas: { id: string; nombre: string; entidadId: string | null }[];
  movs: FilaMovTiendas[];
}

export async function cargarEntreTiendas(supabase: SupabaseClient): Promise<DatosEntreTiendas | { error: string }> {
  const [u, e, c, m] = await Promise.all([
    supabase.from("fin_unidades").select("id, nombre, entidad_id").eq("clase", "tienda").eq("activo", true).order("orden").order("nombre"),
    supabase.from("fin_entidades").select("id, razon_social, codigo"),
    supabase.from("fin_cuentas").select("id, nombre, entidad_id, clase").eq("activo", true).order("nombre"),
    traerTodasConError<Record<string, unknown>>((d, h) =>
      supabase
        .from("fin_tiendas_cuentas")
        .select("id, acreedor_unidad_id, deudor_unidad_id, tipo, fecha, monto, concepto, movimiento_id, mov_sale_id, mov_entra_id, grupo, origen, creado_por_nombre")
        .order("fecha", { ascending: false })
        .order("creado_en", { ascending: false })
        .range(d, h),
    ),
  ]);
  if (m.error) return { error: SIN_MIGRACION_1036 };
  if (u.error) return { error: "No se pudieron leer las tiendas." };
  const tiendas = (u.data ?? [])
    .filter((x) => x.entidad_id && !String(x.nombre).toUpperCase().startsWith("SIN ASIGNAR"))
    .map((x) => ({ id: String(x.id), nombre: String(x.nombre), entidadId: String(x.entidad_id) }));
  const conTiendas = new Set(tiendas.map((t) => t.entidadId));
  const empresas = (e.data ?? []).filter((x) => conTiendas.has(String(x.id))).map((x) => ({ id: String(x.id), nombre: String(x.razon_social ?? x.codigo ?? "Empresa") }));
  const cuentas = (c.data ?? []).filter((x) => x.clase !== "tarjeta").map((x) => ({ id: String(x.id), nombre: String(x.nombre), entidadId: (x.entidad_id as string | null) ?? null }));
  const movs: FilaMovTiendas[] = [];
  for (const r of m.data ?? []) {
    if (!esTipoTiendas(r.tipo)) continue;
    movs.push({
      id: String(r.id),
      acreedor: String(r.acreedor_unidad_id),
      deudor: String(r.deudor_unidad_id),
      tipo: r.tipo,
      fecha: String(r.fecha).slice(0, 10),
      monto: Number(r.monto),
      concepto: (r.concepto as string | null) ?? null,
      movimientoId: (r.movimiento_id as string | null) ?? null,
      grupo: (r.grupo as string | null) ?? null,
      origen: String(r.origen ?? "manual"),
      creadoPor: (r.creado_por_nombre as string | null) ?? null,
      movSale: (r.mov_sale_id as string | null) ?? null,
      movEntra: (r.mov_entra_id as string | null) ?? null,
    });
  }
  return { tiendas, empresas, cuentas, movs };
}
