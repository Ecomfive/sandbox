import { credenciales } from "@/lib/espacios/credenciales";
import { after, NextResponse } from "next/server";
import { dispararDesdeWebhook } from "@/lib/confirmacion-ia/servidor";
import { procesarNotaDelBot } from "@/lib/tienda/nota-bot-servidor";
import { vigilarAdelantadoAlAvisar } from "@/lib/tienda/adelantado-servidor";
import { ponerEnEsperaAlEntrar } from "@/lib/tienda/espera-al-entrar";
import { createServiceClient } from "@/lib/supabase/server";
import { guardarOrdenesShopify } from "@/lib/finanzas/sincronizar-shopify";
import { ordenDeShopify } from "@/lib/finanzas/shopify";
import { pedidoActual } from "@/lib/finanzas/pedido-actual";
import { TEMAS_ORDEN, appDelAviso } from "@/lib/ventas/shopify-webhook";
import { appsDeEntorno, tokenDeApp } from "@/lib/tienda/shopify-app";
import { enEspacioDelAviso, espacioDeLaTienda } from "@/lib/espacios/rutas-sin-persona";

export const dynamic = "force-dynamic";
// 60 s: después de responder a Shopify, la confirmación con IA analiza la dirección con dos IA (puede tardar unos segundos).
export const maxDuration = 60;
const MAX_CUERPO = 2_000_000;

/**
 * Webhook de Shopify: la orden entra (o se actualiza) al instante, con la misma ruta de guardado que la lectura programada.
 * No hay sesión: la puerta es la firma `X-Shopify-Hmac-Sha256` con el secreto de la app propia de la tienda
 * (`SHOPIFY_<TIENDA>_CLIENT_SECRET`, fijada a su dominio por `SHOPIFY_<TIENDA>_DOMINIO`). Auditoría de seguridad, 7 dic 2026: ya no
 * hay secreto compartido (`SHOPIFY_WEBHOOK_SECRET`) ni se usa el de landings (`SHOPIFY_CLIENT_SECRET`); un dominio sin app propia,
 * o una firma que no es de la app de ese dominio, se rechaza con 401 sin procesar nada, y la orden se guarda siempre en la tienda
 * de esa app (`appDelAviso`). Es idempotente por `X-Shopify-Webhook-Id`; si falla el guardado se borra la marca y se responde 500
 * para que Shopify reintente. El cron sigue rellenando lo que un webhook pierda.
 */
async function atenderPost(request: Request) {
  if (Number(request.headers.get("content-length") ?? 0) > MAX_CUERPO) return new NextResponse("Payload Too Large", { status: 413 });
  const cuerpo = await request.text();
  if (cuerpo.length > MAX_CUERPO) return new NextResponse("Payload Too Large", { status: 413 });
  const dominio = (request.headers.get("x-shopify-shop-domain") ?? "").trim().toLowerCase();
  // Cada tienda tiene su app del Dev Dashboard (12 nov 2026, Kenku) y firma con el secreto de esa app. El dominio solo elige qué app probar, y la tienda
  // donde se escribe es la de esa misma app (auditoría de seguridad, 7 dic 2026): sin app propia para el dominio o sin su firma, no entra nada.
  const aviso = appDelAviso(dominio, cuerpo, request.headers.get("x-shopify-hmac-sha256"), appsDeEntorno(await credenciales()));
  if (!aviso.ok) {
    // Solo el motivo y el dominio (nunca el cuerpo ni la firma), para ver en los registros de Vercel si a una tienda le faltan sus variables.
    console.warn(`[shopify-webhook] aviso rechazado (${aviso.motivo}) de ${aviso.motivo === "dominio_invalido" ? "(dominio no válido)" : dominio}`);
    return new NextResponse("Unauthorized", { status: 401 });
  }
  const app = aviso.app;

  const tema = request.headers.get("x-shopify-topic") ?? "";
  const id = (request.headers.get("x-shopify-webhook-id") ?? "").slice(0, 120);
  if (!(TEMAS_ORDEN as readonly string[]).includes(tema)) return NextResponse.json({ ok: true, ignorado: true });
  if (!id) return new NextResponse("Bad Request", { status: 400 });
  let orden: Record<string, unknown>;
  try { orden = JSON.parse(cuerpo); } catch { return new NextResponse("Bad Request", { status: 400 }); }

  const supabase = createServiceClient();
  let marcada = false;
  try {
    const { error: dup } = await supabase.from("ven_shopify_webhooks").insert({ webhook_id: id, tema, dominio: app.dominio });
    if (dup) return NextResponse.json({ ok: true, repetido: true });
    marcada = true;
    // La tienda es siempre la de la app que firmó (nunca otra buscada por la cabecera del dominio).
    // Lo que se guarda es el pedido como está ahora, no la foto del aviso: los avisos pueden llegar en desorden (22 dic 2026).
    const actual = await pedidoActual(app.dominio, orden, () => tokenDeApp(app));
    const o = ordenDeShopify(app.tienda, actual);
    if (o) await guardarOrdenesShopify(supabase, [o]);
    // Confirmación con IA (16 nov 2026): si iComfly dejó el pedido «Confirmada», se analiza su dirección sin hacer esperar a Shopify.
    if (o) after(() => dispararDesdeWebhook(createServiceClient(), o.origen_clave, o.etiquetas));
    // Pagado por adelantado sin acreditar (30 dic 2026): si en Shopify le quitaron la espera o lo prepararon, vuelve a esperar en el momento.
    if (o) after(() => vigilarAdelantadoAlAvisar(createServiceClient(), app, o.origen_clave));
    // La nota que el bot de iComfly deja al crear el pedido estorba los tickets de Despacho: se detecta y, con la escritura encendida, se quita (automatización interna, sin pantalla).
    after(() => procesarNotaDelBot(createServiceClient(), { dominio: app.dominio, orden }));
    // Manual ATC (26 nov 2026): el pedido nuevo queda «En espera» y con «por confirmar datos» si la tienda lo tiene encendido (Tiendas Shopify).
    if (tema === "orders/create") after(() => ponerEnEsperaAlEntrar(createServiceClient(), { dominio: app.dominio, orden, origenClave: o?.origen_clave ?? null }));
    // Gestión de tienda: la hora del último aviso, para la pantalla Tiendas (si la tienda es una de las del sistema).
    await supabase.from("tiendas").update({ ultimo_aviso_en: new Date().toISOString() }).eq("dominio", app.dominio);
    return NextResponse.json({ ok: true });
  } catch {
    if (marcada) await supabase.from("ven_shopify_webhooks").delete().eq("webhook_id", id);
    return new NextResponse("Error", { status: 500 });
  }
}

export const POST = enEspacioDelAviso(espacioDeLaTienda, atenderPost);
