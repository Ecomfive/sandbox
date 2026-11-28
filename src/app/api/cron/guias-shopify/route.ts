import { NextResponse } from "next/server";
import { esPeticionDeCron } from "@/lib/seguridad/cron";
import { createServiceClient } from "@/lib/supabase/server";
import { actualizarEntregas } from "@/lib/tienda/actualizar-entregas";
import { marcarEntregadosEnShopify } from "@/lib/tienda/entregados-shopify";
import { cargarGuiasSolas, type ResultadoGuiasSolas } from "@/lib/tienda/guias-solas";

export const dynamic = "force-dynamic";
export const maxDuration = 300;

/** Quien firma los WhatsApp de la guía que manda la carga programada (no hay una persona detrás). */
const SISTEMA = { id: null, nombre: "Sistema (carga automática)" };

/**
 * La carga programada de las guías y las entregas en Shopify (28 nov 2026, pedido de Hernán por lo que vio Beatriz). Vercel la corre cada 30 minutos;
 * solo la acepta con el secreto de los crons (`CRON_SECRET`). Con lo que ya está guardado de SISCORE y Monday, sin leer nada nuevo:
 *  1. pasa a «entregado» o «devuelto» los pedidos que Servientrega o Monday ya registraron (lo mismo que al terminar cada lectura);
 *  2. carga en Shopify las guías que faltan en cada tienda con «Escribir en Shopify» (las de los pedidos en camino, con aviso al cliente; las ya
 *     entregadas, sin aviso), sin el minuto de tope que tiene la lectura;
 *  3. marca «Entregado» en Shopify los pedidos que Servientrega o Monday dan por entregados.
 */
export async function GET(request: Request) {
  if (!esPeticionDeCron(request)) return new NextResponse("Unauthorized", { status: 401 });
  const inicio = Date.now();
  const fin = inicio + 280_000;
  const supabase = createServiceClient();
  try {
    const entregas = await actualizarEntregas(supabase, "Carga programada", inicio + 30_000).then((x) => x.resumen).catch((e: unknown) => `Entregas: ${e instanceof Error ? e.message : "falló"}`);
    const { data: tiendas } = await supabase.from("tiendas").select("id, nombre, estado, escribe_shopify").eq("estado", "conectada").eq("escribe_shopify", true).order("nombre");
    const guias: Record<string, ResultadoGuiasSolas | { error: string }> = {};
    // Las guías se llevan hasta 3/4 del tiempo que queda, repartido entre las tiendas; el resto es para «Entregado».
    const lista = tiendas ?? [];
    for (let i = 0; i < lista.length; i++) {
      const parte = Math.max(20_000, ((fin - Date.now()) * 0.75) / (lista.length - i));
      guias[lista[i].nombre as string] = await cargarGuiasSolas(supabase, lista[i].id as string, SISTEMA, Date.now() + parte).catch((e: unknown) => ({ error: e instanceof Error ? e.message : "falló" }));
    }
    const entregados = await marcarEntregadosEnShopify(supabase, fin).catch((e: unknown) => ({ error: e instanceof Error ? e.message : "falló" }));
    const resumen = { entregas, guias, entregados, segundos: Math.round((Date.now() - inicio) / 1000) };
    console.log("guias-shopify", JSON.stringify(resumen));
    return NextResponse.json({ ok: true, ...resumen });
  } catch (e) {
    return NextResponse.json({ ok: false, error: e instanceof Error ? e.message : "falló" }, { status: 500 });
  }
}
