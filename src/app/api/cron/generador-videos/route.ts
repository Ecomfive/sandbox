import { NextResponse } from "next/server";
import { enCadaEspacio } from "@/lib/espacios/rutas-sin-persona";
import { esPeticionDeCron } from "@/lib/seguridad/cron";
import { createServiceClient } from "@/lib/supabase/server";
import { avanzarVideos } from "@/lib/videos/servidor";

export const dynamic = "force-dynamic";
export const maxDuration = 300;

/**
 * Generador de videos (27 dic 2026): cada 5 minutos recoge los videos que terminó la nube de Claude y empieza los que están en cola, sin pasar los topes de
 * gasto. Sin nada pendiente termina con tres consultas y no llama a Claude. Solo lo acepta el cron de Vercel (`CRON_SECRET`).
 */
async function atenderGet(request: Request) {
  if (!esPeticionDeCron(request)) return new NextResponse("Unauthorized", { status: 401 });
  try {
    const r = await avanzarVideos(createServiceClient(), 240_000);
    if (r.terminados || r.empezados || r.aviso) console.log("generador-videos", JSON.stringify(r));
    return NextResponse.json(r);
  } catch (e) {
    return NextResponse.json({ error: e instanceof Error ? e.message : "No se pudieron revisar los videos." }, { status: 500 });
  }
}

export const GET = enCadaEspacio("generador-videos", atenderGet);
