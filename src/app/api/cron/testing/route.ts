import { NextResponse } from "next/server";
import { leerTestsEnMeta } from "@/lib/productos-test/leer-meta";
import { avanzarBusquedasPendientes } from "@/lib/testing/buscar-videos-servidor";
import { leerFotosTuWinner } from "@/lib/tuwinner/leer-fotos";
import { esPeticionDeCron } from "@/lib/seguridad/cron";
import { createServiceClient } from "@/lib/supabase/server";
import { enCadaEspacio } from "@/lib/espacios/rutas-sin-persona";

export const dynamic = "force-dynamic";
export const maxDuration = 300;

/**
 * Los tests en curso de Test productos (14 dic 2026): cada 15 minutos lee de Meta lo que lleva cada test en «Testeando»,
 * escribe sus métricas y, al terminar, lo pasa a Winner o Fallido. Solo consulta Meta. Si no hay tests en curso, termina
 * en un segundo sin llamar a Meta. Con el tiempo que sobra lee la etiqueta de las fotos nuevas de Tu Winner (24 dic 2026) y retoma las búsquedas de videos de
 * Selección que quedaron a medias. Solo lo acepta el cron de Vercel (`CRON_SECRET`).
 */
async function atenderGet(request: Request) {
  if (!esPeticionDeCron(request)) return new NextResponse("Unauthorized", { status: 401 });
  const inicio = Date.now();
  try {
    const resumen = await leerTestsEnMeta(createServiceClient(), { limiteMs: 100_000 });
    if (resumen.tests) console.log("testing", JSON.stringify({ tests: resumen.tests, leidos: resumen.leidos, decididos: resumen.decididos.length, errores: resumen.errores.length }));
    const fotos = await leerFotosTuWinner(createServiceClient(), { limiteMs: Math.min(80_000, 110_000 - (Date.now() - inicio)) });
    if (fotos.leidas || fotos.error) console.log("tuwinner fotos", JSON.stringify(fotos));
    const videos = await avanzarBusquedasPendientes(createServiceClient(), { limiteMs: 250_000 - (Date.now() - inicio) });
    if (videos.videos) console.log("busqueda de videos", JSON.stringify(videos));
    return NextResponse.json({ ...resumen, fotos, videos });
  } catch (e) {
    return NextResponse.json({ error: e instanceof Error ? e.message : "No se pudieron leer los tests." }, { status: 500 });
  }
}

export const GET = enCadaEspacio("testing", atenderGet);
