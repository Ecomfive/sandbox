import { NextResponse } from "next/server";
import { esPeticionDeCron } from "@/lib/seguridad/cron";
import { rellenarPrecios } from "@/lib/finanzas/precios-lineas";
import { tiendasConfiguradas } from "@/lib/finanzas/sincronizar-shopify";
import { sincronizarMonday } from "@/lib/monday/sincronizar";
import { sincronizarTablerosExtra } from "@/lib/monday/tableros-extra";
import { createServiceClient } from "@/lib/supabase/server";
import { actualizarEntregas } from "@/lib/tienda/actualizar-entregas";
import { marcarEntregadosEnShopify, quitarEntregadosDeshechos } from "@/lib/tienda/entregados-shopify";
import { sincronizarConIcomflyDeLasTiendas } from "@/lib/tienda/drop-icomfly";
import { repasarAdelantados } from "@/lib/tienda/adelantado-servidor";
import { reintentarEsperas } from "@/lib/tienda/espera-al-entrar";
import { cargarGuiasSolas, type ResultadoGuiasSolas } from "@/lib/tienda/guias-solas";
import { avisarNovedadesServientrega } from "@/lib/tienda/novedades-servientrega-datos";
import { vincularGuiasSueltas, unidadesDeLaTienda } from "@/lib/tienda/guias-sueltas-datos";
import { enCadaEspacio } from "@/lib/espacios/rutas-sin-persona";
import { tiendasDeTodosLosPaises } from "@/lib/tienda/procesar-siscore";

export const dynamic = "force-dynamic";
export const maxDuration = 300;

/** Une a su pedido, tienda por tienda, las guías de SISCORE que no encontraron el suyo por la factura (28 dic 2026). Devuelve cuántas unió. */
async function uneGuiasSueltas(supabase: ReturnType<typeof createServiceClient>, hasta: number): Promise<string> {
  const tiendas = await tiendasDeTodosLosPaises(supabase, null);
  let unidas = 0;
  let sueltas = 0;
  for (const { tienda, codigoPais } of tiendas) {
    if (Date.now() > hasta) break;
    const unidades = await unidadesDeLaTienda(supabase, tienda.nombre, codigoPais);
    const r = await vincularGuiasSueltas(supabase, tienda.id, unidades);
    unidas += r.unidas;
    sueltas += r.sueltas;
  }
  return `${unidas} unidas, ${sueltas} siguen sueltas.`;
}

/** Quien firma los WhatsApp de la guía que manda la carga programada (no hay una persona detrás). */
const SISTEMA = { id: null, nombre: "Sistema (carga automática)" };

/**
 * La carga programada de las guías y las entregas en Shopify (28 nov 2026, pedido de Hernán por lo que vio Beatriz). Vercel la corre cada 30 minutos;
 * solo la acepta con el secreto de los crons (`CRON_SECRET`). Lee lo que cambió en Monday y, con eso y lo guardado de SISCORE:
 *  1. pasa a «entregado» o «devuelto» los pedidos que Servientrega o Monday ya registraron (lo mismo que al terminar cada lectura);
 *  2. carga en Shopify las guías que faltan en cada tienda con «Escribir en Shopify» (las de los pedidos en camino, con aviso al cliente; las ya
 *     entregadas, sin aviso), sin el minuto de tope que tiene la lectura;
 *  3. marca «Entregado» en Shopify los pedidos **con el pago confirmado** que Servientrega o Monday dan por entregados, y lo quita en los que el sistema
 *     deshizo. Sin el pago confirmado, la entrega y el pago previo quedan solo en el sistema (1 dic 2026);
 *  4. avisa las novedades nuevas de Servientrega a las personas marcadas (1 dic 2026, migración 0382);
 *  5. pasa a «entregado» o «cancelado» en el sistema (Costa Rica) lo que iComfly ya cerró por Drop (16 dic 2026);
 *  6. deja «En espera» los pagados por adelantado que Conciliación todavía no acredita, y reintenta levantar la de los ya acreditados (27 dic 2026);
 *  7. completa una sola vez el precio de las líneas de los pedidos de diciembre (24 dic 2026; después, cada tienda se salta con una lectura).
 */
async function atenderGet(request: Request) {
  if (!esPeticionDeCron(request)) return new NextResponse("Unauthorized", { status: 401 });
  const inicio = Date.now();
  const fin = inicio + 280_000;
  const supabase = createServiceClient();
  // Costa Rica (16 dic 2026): se pone al día con iComfly mientras corre lo demás (es independiente y tiene su propio tiempo: hasta ~110 s de consultas pedido por pedido).
  const iComflyEnMarcha = sincronizarConIcomflyDeLasTiendas(supabase, inicio + 110_000).catch((e: unknown) => ({ error: e instanceof Error ? e.message : "falló" }));
  try {
    // Primero lo que cambió en Monday (1 dic 2026): antes se leía solo a las 5:30 a. m. y una entrega, o su corrección, tardaba hasta un día en verse.
    const monday = await sincronizarMonday(supabase, inicio + 40_000, null)
      .then(async (x) => [x.resumen, await sincronizarTablerosExtra(supabase, inicio + 55_000)].filter(Boolean).join(" "))
      .catch((e: unknown) => `Monday: ${e instanceof Error ? e.message : "falló"}`);
    // Las guías de SISCORE sin pedido (28 dic 2026): se unen solas por el cobro y la fecha, antes de pasar las entregas.
    const sueltas = await uneGuiasSueltas(supabase, Date.now() + 15_000).catch((e: unknown) => `Guías sueltas: ${e instanceof Error ? e.message : "falló"}`);
    const entregas = await actualizarEntregas(supabase, "Carga programada", inicio + 80_000).then((x) => x.resumen).catch((e: unknown) => `Entregas: ${e instanceof Error ? e.message : "falló"}`);
    // Antes que las guías: un pedido sin confirmar que no quedó «En espera» se puede estar preparando.
    const esperas = await reintentarEsperas(supabase, Date.now() + 40_000).catch((e: unknown) => ({ error: e instanceof Error ? e.message : "falló" }));
    const adelantados = await repasarAdelantados(supabase, Date.now() + 25_000).catch((e: unknown) => ({ error: e instanceof Error ? e.message : "falló" }));
    const { data: tiendas } = await supabase.from("tiendas").select("id, nombre, estado, escribe_shopify").eq("estado", "conectada").eq("escribe_shopify", true).order("nombre");
    const guias: Record<string, ResultadoGuiasSolas | { error: string }> = {};
    // Las guías se llevan hasta 3/4 del tiempo que queda, repartido entre las tiendas; el resto es para «Entregado».
    const lista = tiendas ?? [];
    for (let i = 0; i < lista.length; i++) {
      const parte = Math.max(20_000, ((fin - Date.now()) * 0.75) / (lista.length - i));
      guias[lista[i].nombre as string] = await cargarGuiasSolas(supabase, lista[i].id as string, SISTEMA, Date.now() + parte).catch((e: unknown) => ({ error: e instanceof Error ? e.message : "falló" }));
    }
    const falla = (e: unknown) => ({ error: e instanceof Error ? e.message : "falló" });
    const novedades = await avisarNovedadesServientrega(supabase).catch(falla);
    const precios = await tiendasConfiguradas(supabase)
      .then((t) => rellenarPrecios(supabase, t, Math.min(Date.now() + 40_000, fin - 60_000)))
      .catch(falla);
    // Cada paso deja tiempo a los siguientes: lo que no alcance va en la próxima pasada.
    const queda = Math.max(0, fin - Date.now());
    const deshechos = await quitarEntregadosDeshechos(supabase, Date.now() + queda * 0.2).catch(falla);
    const entregados = await marcarEntregadosEnShopify(supabase, fin).catch(falla);
    // Costa Rica (16 dic 2026): lo que iComfly (Drop) da por entregado pasa a entregado en el sistema (solo el sistema, no Shopify).
    const entregadosDrop = await iComflyEnMarcha;
    const resumen = { monday, sueltas, entregas, esperas, adelantados, guias, novedades, precios, deshechos, entregados, entregadosDrop, segundos: Math.round((Date.now() - inicio) / 1000) };
    console.log("guias-shopify", JSON.stringify(resumen));
    return NextResponse.json({ ok: true, ...resumen });
  } catch (e) {
    return NextResponse.json({ ok: false, error: e instanceof Error ? e.message : "falló" }, { status: 500 });
  }
}

export const GET = enCadaEspacio("guias-shopify", atenderGet);
