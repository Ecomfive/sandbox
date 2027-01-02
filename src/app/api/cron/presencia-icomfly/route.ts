import { NextResponse } from "next/server";
import { esPeticionDeCron } from "@/lib/seguridad/cron";
import { createServiceClient } from "@/lib/supabase/server";
import { enCadaEspacio } from "@/lib/espacios/rutas-sin-persona";
import { minutoDeConsulta } from "@/lib/rendimiento/presencia-icomfly";
import { guardarPresenciaDeTienda, limpiarPresenciaVieja } from "@/lib/tienda/presencia-icomfly-servidor";

export const dynamic = "force-dynamic";
export const maxDuration = 60;

/**
 * Presencia en iComfly (2 ene 2027): cada 5 minutos, en cada tienda conectada a iComfly, pregunta quiénes están conectados (`empleados_conectados`, solo lectura) y anota el minuto de cada
 * persona enlazada por su correo o, si su correo en iComfly es otro, por su nombre completo. Rendimiento y la Jornada lo muestran como «Conectado en iComfly». Solo lo acepta el cron de Vercel (`CRON_SECRET`). Sin la migración 1283 no guarda nada.
 */
async function atenderGet(request: Request) {
  if (!esPeticionDeCron(request)) return new NextResponse("Unauthorized", { status: 401 });
  const supabase = createServiceClient();
  const { data: conexiones } = await supabase.from("tienda_icomfly").select("tienda_id").not("conectado_en", "is", null);
  const ids = (conexiones ?? []).map((c) => c.tienda_id as string);
  if (!ids.length) return NextResponse.json({ omitido: "Ninguna tienda conectada a iComfly." });
  const { data: tiendas } = await supabase.from("tiendas").select("id, nombre").in("id", ids).eq("estado", "conectada").order("nombre");
  const minuto = minutoDeConsulta(new Date());
  const resultado: Record<string, string> = {};
  await Promise.all(
    (tiendas ?? []).map(async (t) => {
      const r = await guardarPresenciaDeTienda(supabase, t.id as string, minuto).catch(() => ({ conectados: 0, enlazados: 0, error: "falló la consulta" }));
      resultado[t.nombre as string] = `${r.conectados} conectados, ${r.enlazados} enlazados${"porNombre" in r && r.porNombre ? ` (${r.porNombre} por el nombre)` : ""}${r.error ? ` · ${r.error}` : ""}`;
    }),
  );
  await limpiarPresenciaVieja(supabase).catch(() => undefined);
  console.log("presencia-icomfly", JSON.stringify(resultado));
  return NextResponse.json(resultado);
}

export const GET = enCadaEspacio("presencia-icomfly", atenderGet);
