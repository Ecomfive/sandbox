import { NextResponse } from "next/server";
import { esPeticionDeCron } from "@/lib/seguridad/cron";
import { createServiceClient } from "@/lib/supabase/server";
import { enCadaEspacio } from "@/lib/espacios/rutas-sin-persona";
import { respaldarChatsDeTienda } from "@/lib/tienda/respaldo-chats";
import { vigilarIaDeIcomfly } from "@/lib/tienda/ia-icomfly-servidor";
import { reintentarDebidas } from "@/lib/tienda/salida-servidor-datos";

export const dynamic = "force-dynamic";
export const maxDuration = 300;

/**
 * Respaldo de los chats de iComfly (28 dic 2026): cada 15 minutos, en cada tienda conectada a iComfly, vuelve a leer los chats más recientes y avanza un tramo del recorrido de los
 * antiguos, para tener todos los chats (también los sin leer más viejos). iComfly solo los entrega por páginas de 100 y no tiene un filtro de «no leídos». Solo lo acepta el cron de
 * Vercel (`CRON_SECRET`). Sin la migración 1242 no guarda nada.
 */
async function atenderGet(request: Request) {
  if (!esPeticionDeCron(request)) return new NextResponse("Unauthorized", { status: 401 });
  const fin = Date.now() + 270_000;
  const supabase = createServiceClient();
  const { data: conexiones } = await supabase.from("tienda_icomfly").select("tienda_id").not("conectado_en", "is", null);
  const ids = (conexiones ?? []).map((c) => c.tienda_id as string);
  if (!ids.length) return NextResponse.json({ omitido: "Ninguna tienda conectada a iComfly." });
  const { data: tiendas } = await supabase.from("tiendas").select("id, nombre").in("id", ids).eq("estado", "conectada").order("nombre");
  const lista = tiendas ?? [];
  const resultado: Record<string, string> = {};
  for (let i = 0; i < lista.length; i++) {
    const parte = Math.max(30_000, (fin - Date.now()) / (lista.length - i));
    const r = await respaldarChatsDeTienda(supabase, { id: lista[i].id as string, nombre: lista[i].nombre as string }, { hasta: Date.now() + parte }).catch((e: unknown) => ({ paginas: 0, guardados: 0, vueltaCompleta: false, error: e instanceof Error ? e.message : "falló" }));
    resultado[lista[i].nombre as string] = `${r.paginas} páginas, ${r.guardados} chats${r.vueltaCompleta ? ", vuelta completa" : ""}${r.error ? ` · ${r.error}` : ""}`;
  }
  // La IA de iComfly sin créditos (30 dic 2026): el saldo es uno solo para todas las tiendas, así que se mira una vez con todas.
  resultado["IA de iComfly"] = await vigilarIaDeIcomfly(supabase, lista.map((t) => ({ id: t.id as string, nombre: t.nombre as string })));
  // Los mensajes del chat que no salieron (31 dic 2026): se reintentan aunque nadie tenga el sistema abierto.
  resultado["Mensajes por enviar"] = `${await reintentarDebidas(supabase, { hastaMs: Math.max(Date.now() + 20_000, fin - 10_000), limite: 25 })} reintentados`;
  console.log("chats-icomfly", JSON.stringify(resultado));
  return NextResponse.json(resultado);
}

export const GET = enCadaEspacio("chats-icomfly", atenderGet);
