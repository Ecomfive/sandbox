import { NextResponse } from "next/server";
import { repasarAdelantosDelivery } from "@/lib/despacho/adelanto-delivery-servidor";
import { enCadaEspacio } from "@/lib/espacios/rutas-sin-persona";
import { esPeticionDeCron } from "@/lib/seguridad/cron";
import { createServiceClient } from "@/lib/supabase/server";

export const dynamic = "force-dynamic";
export const maxDuration = 60;

/**
 * «El cliente pagó por adelantado» desde la app del delivery (31 dic 2026): cada 5 minutos, de lunes a viernes de 7:00 a 16:59 de Panamá, avisa al respaldo
 * (Gabriela) los pagos que nadie respondió en 12 minutos y, a primera hora del lunes, los del fin de semana por validar. Con el interruptor apagado no hace nada.
 * Solo lo acepta el cron de Vercel (`CRON_SECRET`).
 */
async function atenderGet(request: Request) {
  if (!esPeticionDeCron(request)) return new NextResponse("Unauthorized", { status: 401 });
  try {
    const r = await repasarAdelantosDelivery(createServiceClient());
    if ("error" in r) return NextResponse.json({ error: r.error }, { status: 500 });
    if (r.respaldo || r.finDeSemana) console.log("adelantos-delivery", JSON.stringify(r));
    return NextResponse.json(r);
  } catch (e) {
    return NextResponse.json({ error: e instanceof Error ? e.message : "No se pudo repasar." }, { status: 500 });
  }
}

export const GET = enCadaEspacio("adelantos-delivery", atenderGet);
