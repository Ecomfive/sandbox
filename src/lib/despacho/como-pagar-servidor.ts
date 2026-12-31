// App del delivery › Cómo pagar (28 dic 2026): lo que se lee de la base. Las cuentas salen de `despacho_como_pagar` (migración 1244) y, sin ella, de
// las de siempre (`CUENTAS_BASE`). Los QR subidos por Administración están en el almacén privado de Envíos Delivery: se muestran con un enlace firmado.
// Solo servidor.

import type { SupabaseClient } from "@supabase/supabase-js";
import { esEspacioPrincipal } from "@/lib/espacios/listas-servidor";
import { CUENTA_ESPACIO_NUEVO, GRUPO_ESPACIO_NUEVO, GRUPOS_PAGO, cuentasDeInicio, esGrupoPago, leerCuenta, type CuentaPago, type GrupoPago } from "./como-pagar";
import { nombreRepartidor } from "./panel-repartidor";

export const BUCKET_COMO_PAGAR = "despacho-comprobantes";
export const COLUMNAS_COMO_PAGAR = "grupo, nombre, yappy, yappy_usuario, qr_ruta, banco, tipo_cuenta, numero, titular, aviso, actualizado_en, actualizado_por_nombre";

export interface CuentasPago {
  cuentas: Record<GrupoPago, CuentaPago>;
  /** Los que se muestran: los tres del Espacio 1; en otro espacio, uno solo para todas sus tiendas. */
  grupos: GrupoPago[];
  /** Sin la migración 1244: se ven las de siempre y no se pueden cambiar. */
  faltaMigracion: boolean;
  actualizado: { en: string; por: string | null } | null;
}

/** Las cuentas de cada grupo de tiendas. */
export async function cargarCuentasPago(supabase: SupabaseClient): Promise<CuentasPago> {
  const [principal, { data, error }] = await Promise.all([esEspacioPrincipal(), supabase.from("despacho_como_pagar").select(COLUMNAS_COMO_PAGAR)]);
  const cuentas = cuentasDeInicio(principal);
  const grupos = principal ? GRUPOS_PAGO : [GRUPO_ESPACIO_NUEVO];
  if (error) return { cuentas, grupos, faltaMigracion: true, actualizado: null };
  let actualizado: CuentasPago["actualizado"] = null;
  for (const r of (data ?? []) as Record<string, unknown>[]) {
    if (!esGrupoPago(r.grupo) || !grupos.includes(r.grupo)) continue;
    if (principal) cuentas[r.grupo] = leerCuenta(r.grupo, r);
    else for (const g of GRUPOS_PAGO) cuentas[g] = leerCuenta(r.grupo, r, CUENTA_ESPACIO_NUEVO);
    const en = String(r.actualizado_en ?? "");
    if (en && (!actualizado || en > actualizado.en)) actualizado = { en, por: (r.actualizado_por_nombre as string | null) ?? null };
  }
  return { cuentas, grupos, faltaMigracion: false, actualizado };
}

/** La dirección de la imagen del QR para mostrarla: un archivo del sistema tal cual; uno subido, con enlace firmado por una hora. */
export async function urlDelQr(supabase: SupabaseClient, ruta: string | null): Promise<string | null> {
  if (!ruta) return null;
  if (ruta.startsWith("publico:/")) return ruta.slice("publico:".length);
  if (!ruta.startsWith("storage:")) return null;
  const { data } = await supabase.storage.from(BUCKET_COMO_PAGAR).createSignedUrl(ruta.slice("storage:".length), 3600);
  return data?.signedUrl ?? null;
}

/** Las cuentas con la dirección de cada QR, para la pantalla «Cómo pagar». */
export async function cuentasConQr(supabase: SupabaseClient): Promise<(CuentaPago & { qrUrl: string | null })[]> {
  const { cuentas, grupos } = await cargarCuentasPago(supabase);
  return Promise.all(grupos.map(async (g) => ({ ...cuentas[g], qrUrl: cuentas[g].yappy ? await urlDelQr(supabase, cuentas[g].qrRuta) : null })));
}

/**
 * Si al repartidor le sale MiPOS (su delivery en Envíos Delivery tiene `usa_mipos`, migración 1244). Sin la migración, sí (como antes); si no está
 * registrado como delivery, no.
 */
export async function usaMiposDe(supabase: SupabaseClient, courier: string): Promise<boolean> {
  const { data, error } = await supabase.from("despacho_deliverys").select("couriers, usa_mipos");
  if (error) return true;
  const clave = nombreRepartidor(courier);
  return ((data ?? []) as { couriers: string[] | null; usa_mipos: boolean | null }[]).some((d) => d.usa_mipos === true && (d.couriers ?? []).some((c) => nombreRepartidor(c) === clave));
}
