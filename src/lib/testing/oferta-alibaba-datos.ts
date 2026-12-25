// Creación de ofertas › lo que hace falta de la base para sacar el precio del costo de Alibaba (solo servidor): los costos de operación del país, la tasa de entrega de los productos de
// su tipo y cuánto encarece traer la mercancía. Lo que no se pueda leer queda sin dato y la pantalla lo dice.

import type { SupabaseClient } from "@supabase/supabase-js";
import { leerCostos, type CostosOperacion } from "@/lib/meta-ads/costos-operacion";
import { factorDeImportacion } from "./oferta-alibaba";
import { tipoDeProducto } from "./senales-ventas";
import { cargarSenalesDeVentas } from "./senales-ventas-datos";
import { esSuplemento } from "./suplementos";

export interface DatosParaPrecio {
  costos: CostosOperacion;
  entrega: number | null;
  factor: number | null;
  suplemento: boolean;
}

/** Las últimas compras de la hoja de Costos de producto (es solo de Panamá, por donde entra la mercancía). */
async function leerFactor(supabase: SupabaseClient): Promise<number | null> {
  const { data, error } = await supabase
    .from("fin_costos_lotes")
    .select("costo_unitario, costo_total, asoc_envio, asoc_impuesto, costo_final_manual")
    .eq("en_hoja_costos", true)
    .lte("fecha_llegada", new Date().toISOString().slice(0, 10))
    .order("fecha_llegada", { ascending: false })
    .limit(200);
  return error ? null : factorDeImportacion((data ?? []).map((f) => ({ compra: Number(f.costo_unitario), puesto: Number(f.costo_total), conGastos: [f.asoc_envio, f.asoc_impuesto, f.costo_final_manual].some((x) => Number(x) > 0) })));
}

export async function datosParaPrecio(supabase: SupabaseClient, paisId: string, nombre: string, categoria: string | null): Promise<DatosParaPrecio> {
  const suplemento = esSuplemento(nombre, categoria);
  const tipo = suplemento ? "suplemento" : tipoDeProducto(nombre);
  const [{ costos }, senales, factor] = await Promise.all([leerCostos(supabase, paisId), cargarSenalesDeVentas(supabase, paisId).catch(() => null), leerFactor(supabase).catch(() => null)]);
  const r = senales?.resumenPorTipo.find((x) => x.tipo === tipo);
  return { costos, entrega: r?.hoy?.tasaEntrega ?? r?.historial?.tasaEntrega ?? null, factor, suplemento };
}
