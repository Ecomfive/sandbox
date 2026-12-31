import { NextResponse } from "next/server";
import { avisarBancos } from "@/lib/conciliacion/avisos-bancos-servidor";
import { leerCorreoBancos } from "@/lib/conciliacion/correo-bancos-servidor";
import { enCadaEspacio } from "@/lib/espacios/rutas-sin-persona";
import { esPeticionDeCron } from "@/lib/seguridad/cron";
import { createServiceClient } from "@/lib/supabase/server";

export const dynamic = "force-dynamic";
export const maxDuration = 120;

/**
 * Los bancos, cada hora de 7 a. m. a 7 p. m. de Panamá (30 dic 2026): guarda los archivos que llegaron por correo (si hay uno conectado) y, una vez al día desde las 9, avisa si
 * falta un archivo o falló una lectura.
 */
async function atenderGet(request: Request) {
  if (!esPeticionDeCron(request)) return new NextResponse("Unauthorized", { status: 401 });
  const supabase = createServiceClient();
  const correo = await leerCorreoBancos(supabase, Date.now() + 70_000);
  try {
    return NextResponse.json({ correo, aviso: await avisarBancos(supabase) });
  } catch (e) {
    console.error("[bancos]", e instanceof Error ? e.message : e);
    return NextResponse.json({ correo, aviso: "falló" }, { status: 500 });
  }
}

export const GET = enCadaEspacio("bancos", atenderGet);
