import { enDolares, tasasDeOrdenes } from "@/lib/ventas/en-dolares";
import { NextResponse } from "next/server";
import { getUsuarioActual } from "@/lib/auth";
import { createServiceClient } from "@/lib/supabase/server";
import { sinAccesoTodaLaEmpresa } from "@/lib/finanzas/acceso-tienda";
import { soloDeUnidades, unidadesDeSusPaises } from "@/lib/ventas/unidades-de-sus-paises";
import { csvProyeccion, reporteProyeccion } from "@/lib/ventas/reporte-proyeccion";
import { hoyPanama } from "@/lib/af4/fecha";

export const dynamic = "force-dynamic";

/** Caja esperada del efectivo contra entrega: lo despachado por la tasa de entrega de 90 días + lo entregado sin remesar. */
export async function GET() {
  const usuario = await getUsuarioActual();
  if (!usuario || !usuario.modulos.includes("ventas-tiendas") || (await sinAccesoTodaLaEmpresa())) {
    return new NextResponse("No autorizado", { status: 403 });
  }
  const supabase = createServiceClient();
  const unidades = await unidadesDeSusPaises(supabase, usuario.paisesPermitidos);
  const desde = new Date(Date.now() - 90 * 86400000).toISOString().slice(0, 10);
  const [ruta, saldos, ent, per, tasas] = await Promise.all([
    soloDeUnidades(supabase.from("ven_ordenes").select("id, cod_esperado").eq("fase", "despachada").gt("cod_esperado", 0), unidades).limit(20000),
    soloDeUnidades(supabase.from("ven_cod_saldo").select("orden_id, pendiente").gt("pendiente", 0), unidades).limit(20000),
    soloDeUnidades(supabase.from("ven_ordenes").select("id", { count: "exact", head: true }).eq("fase", "entregada").gte("fecha", desde), unidades),
    soloDeUnidades(supabase.from("ven_ordenes").select("id", { count: "exact", head: true }).in("fase", ["fallida", "devuelta"]).gte("fecha", desde), unidades),
    tasasDeOrdenes(supabase),
  ]);
  if (ruta.error || saldos.error) return new NextResponse("No se pudo leer el efectivo.", { status: 500 });
  const filas = reporteProyeccion({
    enRuta: (ruta.data ?? []).map((o: Record<string, unknown>) => ({ cod: enDolares(o.cod_esperado, o.id, tasas) })),
    pendientesRemesa: (saldos.data ?? []).reduce((s: number, r: Record<string, unknown>) => s + enDolares(r.pendiente, r.orden_id, tasas), 0),
    entregadas: ent.count ?? 0,
    perdidas: per.count ?? 0,
  });
  return new NextResponse(csvProyeccion(filas), {
    headers: {
      "Content-Type": "text/csv; charset=utf-8",
      "Content-Disposition": `attachment; filename="proyeccion-caja-${hoyPanama()}.csv"`,
      "Cache-Control": "no-store",
    },
  });
}
