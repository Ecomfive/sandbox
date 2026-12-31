import { NextResponse } from "next/server";
import { cuentaRepartidorActual } from "@/lib/despacho/sesion-repartidor";
import { leerMondayDelRepartidor } from "@/lib/monday/leer-repartidor";
import { limitar } from "@/lib/seguridad/limite";
import { claveLimite, LIMITES } from "@/lib/seguridad/limite-reglas";
import { createServiceClient } from "@/lib/supabase/server";

export const dynamic = "force-dynamic";
export const maxDuration = 45;

/**
 * La app del delivery la llama sola al abrirla, al volver a ella y cada cinco minutos (30 dic 2026, María José: cambió la ficha en Monday y la app seguía igual). Lee en Monday
 * solo el tablero de la cuenta de la sesión, como mucho una vez por minuto; la pantalla vuelve a pedir su ruta. `leido`: si de verdad se leyó Monday.
 */
export async function POST() {
  const cuenta = await cuentaRepartidorActual();
  if (!cuenta) return NextResponse.json({ error: "Sin sesión." }, { status: 401 });
  if (!(await limitar(claveLimite("repartidor-actualizar", cuenta.id), LIMITES.actualizarRuta))) return NextResponse.json({ leido: false });
  return NextResponse.json(await leerMondayDelRepartidor(createServiceClient(), cuenta.couriers));
}
