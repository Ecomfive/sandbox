import { NextResponse } from "next/server";
import { ejecutarAgenteCompras } from "@/lib/agentes/compras/ejecutar";
import { esPeticionDeCron } from "@/lib/seguridad/cron";
import { createServiceClient } from "@/lib/supabase/server";
import { enCadaEspacio } from "@/lib/espacios/rutas-sin-persona";

export const dynamic = "force-dynamic";
export const maxDuration = 120;

/**
 * El agente de Compras (19 dic 2026): cada mañana a las 7:00 de Panamá compara lo que se vende en Dropi con el stock y con lo que viene
 * en compras abiertas, y avisa qué pedir antes de que se agote. Solo observa y reporta (no escribe en Compras). Solo lo acepta el cron de
 * Vercel (`CRON_SECRET`).
 */
async function atenderGet(request: Request) {
  if (!esPeticionDeCron(request)) return new NextResponse("Unauthorized", { status: 401 });
  try {
    const r = await ejecutarAgenteCompras(createServiceClient(), { origen: "cron" });
    if ("error" in r) return NextResponse.json({ error: r.error }, { status: 500 });
    console.log("agente-compras", JSON.stringify(r.resultados.map((x) => ({ pais: x.pais, estado: x.estado, urgentes: x.urgentes, pedir: x.pedir, nuevos: x.nuevos }))));
    return NextResponse.json(r);
  } catch (e) {
    return NextResponse.json({ error: e instanceof Error ? e.message : "No se pudo correr el agente." }, { status: 500 });
  }
}

export const GET = enCadaEspacio("agente-compras", atenderGet);
