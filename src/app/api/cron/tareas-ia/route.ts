import { NextResponse } from "next/server";
import { crearTareasPendientes } from "@/lib/crm/tareas-ia-servidor";
import { esPeticionDeCron } from "@/lib/seguridad/cron";
import { createServiceClient } from "@/lib/supabase/server";
import { avisarBandeja } from "@/lib/whatsapp/aviso-bandeja";
import { enEspacioPrincipal } from "@/lib/espacios/actual";

export const dynamic = "force-dynamic";
export const maxDuration = 60;

/** Lee los chats que se quedaron quietos y crea las tareas que quedaron pendientes (3 dic 2026). Solo lo acepta el cron de Vercel (`CRON_SECRET`). */
async function atenderGet(request: Request) {
  if (!esPeticionDeCron(request)) return new NextResponse("Unauthorized", { status: 401 });
  const r = await crearTareasPendientes(createServiceClient());
  if ("creadas" in r && r.creadas) await avisarBandeja();
  return NextResponse.json(r);
}

export const GET = enEspacioPrincipal(atenderGet);
