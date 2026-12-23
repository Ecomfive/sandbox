import { NextResponse } from "next/server";
import { traerCambiosDeMonday } from "@/lib/monday/postventa-traer";
import { mondayConfigurado } from "@/lib/monday/sincronizar";
import { exigirAcceso } from "@/lib/seguridad/exigir-acceso";
import { createServiceClient } from "@/lib/supabase/server";

export const dynamic = "force-dynamic";
export const maxDuration = 60;

/**
 * Trae lo nuevo del tablero de Monday al abrir Cambios y reembolsos (10 dic 2026), como mucho cada 2 minutos entre todas las personas. Va por una ruta
 * y no por una acción para no hacer esperar lo que se esté editando en la pantalla (Next.js corre las acciones en fila).
 */
export async function POST() {
  const acceso = await exigirAcceso({ modulo: "despacho-cambios" });
  if (acceso.error) return NextResponse.json({ error: acceso.error }, { status: 403 });
  if (!(await mondayConfigurado())) return NextResponse.json({ cambio: false });
  const supabase = createServiceClient();
  const hace2 = new Date(Date.now() - 2 * 60_000).toISOString();
  // El que logra poner la hora es el que lee.
  const { data } = await supabase
    .from("mon_tableros_extra")
    .update({ ultima_lectura: new Date().toISOString() })
    .eq("activo", true)
    .eq("clase", "postventa")
    .or(`ultima_lectura.is.null,ultima_lectura.lt.${hace2}`)
    .select("tablero_id");
  if (!data?.length) return NextResponse.json({ cambio: false });
  await traerCambiosDeMonday(supabase, Date.now() + 40_000);
  return NextResponse.json({ cambio: true });
}
