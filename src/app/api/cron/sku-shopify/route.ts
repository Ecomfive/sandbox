import { NextResponse } from "next/server";
import { esPeticionDeCron } from "@/lib/seguridad/cron";
import { createServiceClient } from "@/lib/supabase/server";
import { enCadaEspacio } from "@/lib/espacios/rutas-sin-persona";
import { sincronizarSkuAutomatico } from "@/lib/tienda/sku-shopify-datos";

export const dynamic = "force-dynamic";
export const maxDuration = 300;

/**
 * SKU y código de barras en Shopify (22 dic 2026): cada 30 minutos, en las tiendas que lo tienen encendido (`tiendas.actualiza_sku`), trae sus productos y
 * escribe lo que falte o esté viejo en los activos: así un producto recién activado o creado, o un SKU cambiado aquí, se pone al día solo. Solo lo acepta el
 * cron de Vercel (`CRON_SECRET`).
 */
async function atenderGet(request: Request) {
  if (!esPeticionDeCron(request)) return new NextResponse("Unauthorized", { status: 401 });
  const fin = Date.now() + 270_000;
  const supabase = createServiceClient();
  const { data: tiendas, error } = await supabase.from("tiendas").select("id, nombre").eq("estado", "conectada").eq("actualiza_sku", true).order("nombre");
  if (error) return NextResponse.json({ omitido: "Falta la migración 1068." });
  const resultado: Record<string, string> = {};
  const lista = tiendas ?? [];
  for (let i = 0; i < lista.length; i++) {
    const parte = Math.max(20_000, (fin - Date.now()) / (lista.length - i));
    resultado[lista[i].nombre as string] = (await sincronizarSkuAutomatico(supabase, { id: lista[i].id as string, nombre: lista[i].nombre as string }, { limite: Date.now() + parte })).texto;
  }
  if (lista.length) console.log("sku-shopify", JSON.stringify(resultado));
  return NextResponse.json(resultado);
}

export const GET = enCadaEspacio("sku-shopify", atenderGet);
