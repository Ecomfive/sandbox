import { NextResponse } from "next/server";
import { esPeticionDeCron } from "@/lib/seguridad/cron";
import { createServiceClient } from "@/lib/supabase/server";
import { enCadaEspacio } from "@/lib/espacios/rutas-sin-persona";
import { actualizarTasaBcv } from "@/lib/moneda/bcv";

export const dynamic = "force-dynamic";
export const maxDuration = 60;

/**
 * Tasa del dólar del BCV (28 dic 2026): cada dos horas lee la página pública del Banco Central de Venezuela y guarda la tasa nueva cuando trae una fecha valor que todavía no está
 * (publica una por día hábil, la víspera). Una tasa que se mueve más de 30 % de un día para otro no se guarda sola. Solo lo acepta el cron de Vercel (`CRON_SECRET`).
 */
async function atenderGet(request: Request) {
  if (!esPeticionDeCron(request)) return new NextResponse("Unauthorized", { status: 401 });
  const r = await actualizarTasaBcv(createServiceClient());
  if (r.estado === "error" || r.estado === "sospechosa") console.error("bcv-tasa", JSON.stringify(r));
  return NextResponse.json(r);
}

export const GET = enCadaEspacio("bcv-tasa", atenderGet);
