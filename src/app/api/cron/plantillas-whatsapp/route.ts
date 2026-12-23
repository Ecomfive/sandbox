import { NextResponse } from "next/server";
import { esPeticionDeCron } from "@/lib/seguridad/cron";
import { createServiceClient } from "@/lib/supabase/server";
import { revisarSaludDeNumeros } from "@/lib/whatsapp/cuenta-bloqueada-servidor";
import { revisarPlantillasEnRevision } from "@/lib/whatsapp/revision-plantillas";
import { enCadaEspacio } from "@/lib/espacios/rutas-sin-persona";

export const dynamic = "force-dynamic";
export const maxDuration = 60;

/**
 * Revisa con Meta las plantillas de WhatsApp que siguen «en revisión» y pone al día su estado (30 oct 2026). Es el respaldo del aviso de aprobación o rechazo, que con 360dialog no está confirmado
 * que llegue. Sin plantillas en revisión no llama a Meta. También pregunta a 360dialog si algún número está bloqueado o limitado. Solo lo acepta el cron de Vercel (`CRON_SECRET`).
 */
async function atenderGet(request: Request) {
  if (!esPeticionDeCron(request)) return new NextResponse("Unauthorized", { status: 401 });
  const supabase = createServiceClient();
  // De paso se revisa si Meta bloqueó o limitó algún número (17 dic 2026): avisa antes de que el equipo lo descubra con un mensaje fallido.
  const salud = await revisarSaludDeNumeros(supabase).catch(() => []);
  const r = await revisarPlantillasEnRevision(supabase);
  if ("error" in r) return NextResponse.json({ error: r.error, salud }, { status: 500 });
  return NextResponse.json({ ...r, salud });
}

export const GET = enCadaEspacio("plantillas-whatsapp", atenderGet);
