import { NextResponse } from "next/server";
import { enviarAvisoFestivos } from "@/lib/festivos/enviar-servidor";
import { esPeticionDeCron } from "@/lib/seguridad/cron";
import { createServiceClient } from "@/lib/supabase/server";
import { enCadaEspacio } from "@/lib/espacios/rutas-sin-persona";

/**
 * Aviso de días festivos (17 dic 2026): a principio de año, desde el 2 de enero (hora de Panamá) y durante enero, le manda a cada persona marcada en Configuración › «Días festivos»
 * los de su país. Una vez por persona y año (`festivos_envios`): corre cada día, pero solo manda lo que falta. Fuera de enero no hace nada.
 */
async function atenderGet(request: Request) {
  if (!esPeticionDeCron(request)) return new NextResponse("Unauthorized", { status: 401 });
  const hoy = new Date(Date.now() - 5 * 3_600_000); // Panamá, UTC−5
  const mes = hoy.getUTCMonth() + 1;
  const dia = hoy.getUTCDate();
  if (mes !== 1 || dia < 2) return NextResponse.json({ omitido: "Fuera de la fecha del aviso (del 2 al 31 de enero)." });
  const r = await enviarAvisoFestivos(createServiceClient(), hoy.getUTCFullYear());
  console.log(`[dias-festivos] enviados ${r.enviados.length}, ya enviados ${r.yaEnviado.length}, fallos ${r.fallos.length}${r.sinDatos.length ? `, sin datos: ${r.sinDatos.join(",")}` : ""}${r.sinMigracion ? ", falta la migración 1038" : ""}`);
  return NextResponse.json({ enviados: r.enviados.length, yaEnviado: r.yaEnviado.length, fallos: r.fallos.length, sinDatos: r.sinDatos, sinMigracion: r.sinMigracion ?? false });
}

export const GET = enCadaEspacio("dias-festivos", atenderGet);
