import { NextResponse, type NextRequest } from "next/server";
import { requireAlgunModulo } from "@/lib/auth";
import { getPaisActual } from "@/lib/pais";
import { createServiceClient } from "@/lib/supabase/server";
import { sinAccesoATiendas } from "@/lib/tienda/acceso";
import { herramientaIcomfly, herramientasIcomfly } from "@/lib/tienda/icomfly";

export const dynamic = "force-dynamic";

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export async function GET(req: NextRequest) {
  await requireAlgunModulo(["tienda-pedidos", "tienda-confirmacion"], false);
  const tiendaId = req.nextUrl.searchParams.get("tienda") ?? "";
  if (!UUID.test(tiendaId)) return NextResponse.json({ error: "Tienda no válida." }, { status: 400 });

  const supabase = createServiceClient();
  const pais = await getPaisActual(supabase);
  const { data: tienda } = await supabase
    .from("tiendas")
    .select("id, nombre")
    .eq("id", tiendaId)
    .eq("pais_id", pais.id)
    .maybeSingle();
  if (!tienda || (await sinAccesoATiendas(supabase, [tienda.id as string]))) {
    return NextResponse.json({ error: "No tienes acceso a esa tienda." }, { status: 403 });
  }

  const hs = await herramientasIcomfly(supabase, tiendaId);
  if ("error" in hs) return NextResponse.json({ error: hs.error }, { status: 502 });

  const dePlantillas = hs.herramientas.filter((h) => /plantilla|template|borrador/i.test(h.name));
  const [borradores, estados] = await Promise.all([
    herramientaIcomfly(supabase, tiendaId, "listar_borradores_plantilla", {}),
    herramientaIcomfly(supabase, tiendaId, "estado_plantillas_enviadas", {}),
  ]);

  return NextResponse.json({
    tienda: tienda.nombre,
    herramientas: dePlantillas.map((h) => ({
      name: h.name,
      description: h.description,
      inputSchema: h.inputSchema,
    })),
    listar_borradores_plantilla: borradores,
    estado_plantillas_enviadas: estados,
  });
}
