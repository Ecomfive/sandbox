// Prueba una conexión recién guardada con la consulta más liviana de cada plataforma. Solo lee. Corre con las claves del espacio de la petición. Solo servidor.
import { credenciales } from "@/lib/espacios/credenciales";
import type { ServicioConexion } from "@/lib/espacios/catalogo-conexiones";

type Prueba = { ok: true; detalle?: string } | { ok: false; error: string };
const TIEMPO = 15_000;

async function pedir(url: string, init: RequestInit, nombre: string): Promise<Prueba & { cuerpo?: unknown }> {
  let r: Response;
  try {
    r = await fetch(url, { ...init, cache: "no-store", signal: AbortSignal.timeout(TIEMPO) });
  } catch {
    return { ok: false, error: `${nombre} no contestó. Inténtalo de nuevo.` };
  }
  const cuerpo = (await r.json().catch(() => null)) as unknown;
  if (r.ok) return { ok: true, cuerpo };
  // Con el límite de uso agotado la clave igual es buena.
  if (r.status === 429) return { ok: true, cuerpo };
  return { ok: false, error: r.status === 400 || r.status === 401 || r.status === 403 ? `${nombre} no aceptó la clave.` : `${nombre} respondió con un error (${r.status}).` };
}

/** `null` = ese servicio no tiene cómo probarse sin mandar algo. */
export async function probarConexion(servicio: ServicioConexion, cual: string): Promise<Prueba | null> {
  const env = await credenciales();
  const v = (n: string) => env[n]?.trim() ?? "";
  switch (servicio.clave) {
    case "shopify": {
      const { accesoDeApp, appsDeEntorno, olvidarAcceso } = await import("@/lib/tienda/shopify-app");
      const app = appsDeEntorno(env).find((a) => a.dominio === v(`SHOPIFY_${cual}_DOMINIO`));
      if (!app) return { ok: false, error: "Faltan datos de la tienda." };
      olvidarAcceso(app);
      return accesoDeApp(app).then(() => ({ ok: true, detalle: app.dominio }) as const, (e: Error) => ({ ok: false, error: e.message }) as const);
    }
    case "landings": {
      const { shopifyGraphql } = await import("@/lib/landings/shopify-api");
      const r = await shopifyGraphql<{ shop: { name: string } }>("{ shop { name } }");
      return "error" in r ? { ok: false, error: r.error } : { ok: true, detalle: r.data.shop.name };
    }
    case "whatsapp": {
      const { config360, urlWebhook360 } = await import("@/lib/whatsapp/proveedor");
      const c = await config360(cual);
      return c ? pedir(urlWebhook360(c), { headers: { "D360-API-KEY": c.clave } }, "360dialog") : { ok: false, error: "Falta la clave de ese número." };
    }
    case "meta-ads": {
      const { VERSION_API } = await import("@/lib/meta-ads/api");
      return pedir(`https://graph.facebook.com/${VERSION_API}/me?fields=id`, { headers: { Authorization: `Bearer ${v("META_ADS_ACCESS_TOKEN")}` } }, "Meta");
    }
    case "monday": {
      const r = await pedir("https://api.monday.com/v2", { method: "POST", headers: { "Content-Type": "application/json", Authorization: v("MONDAY_API_TOKEN") }, body: JSON.stringify({ query: "{ me { id } }" }) }, "Monday");
      return r.ok && !(r.cuerpo as { data?: { me?: unknown } } | null)?.data?.me ? { ok: false, error: "Monday no aceptó la clave." } : r;
    }
    case "effi": {
      const { consultarEffi } = await import("@/lib/effi/api");
      const r = await consultarEffi("bodega", { pagina: 1, por_pagina: 1 });
      return r.ok ? { ok: true } : { ok: false, error: r.error };
    }
    case "claude":
      return pedir("https://api.anthropic.com/v1/models?limit=1", { headers: { "x-api-key": v("ANTHROPIC_API_KEY"), "anthropic-version": "2023-06-01" } }, "Claude");
    case "openai":
      return pedir("https://api.openai.com/v1/models", { headers: { Authorization: `Bearer ${v("OPENAI_API_KEY")}` } }, "OpenAI");
    case "gemini":
      return pedir("https://generativelanguage.googleapis.com/v1beta/models?pageSize=1", { headers: { "x-goog-api-key": v("GEMINI_API_KEY") } }, "Gemini");
    case "zadarma": {
      const { apiZadarma, cuentaZadarma } = await import("@/lib/llamadas/zadarma");
      const c = await cuentaZadarma(cual);
      if (!c) return { ok: false, error: "Faltan datos de la cuenta." };
      return apiZadarma(c, "/v1/info/balance/").then(() => ({ ok: true }) as const, () => ({ ok: false, error: "Zadarma no aceptó la clave." }) as const);
    }
    case "correo-gmail": {
      const nodemailer = await import("nodemailer");
      const t = nodemailer.createTransport({ host: "smtp.gmail.com", port: 465, secure: true, auth: { user: v("SMTP_USER"), pass: v("SMTP_PASS").replace(/\s+/g, "") }, connectionTimeout: TIEMPO, socketTimeout: TIEMPO });
      try {
        await t.verify();
        return { ok: true };
      } catch {
        return { ok: false, error: "Google no aceptó la cuenta o la contraseña de aplicación." };
      } finally {
        t.close();
      }
    }
    case "instagram":
      return pedir("https://graph.instagram.com/me?fields=user_id", { headers: { Authorization: `Bearer ${v("INSTAGRAM_ACCESS_TOKEN")}` } }, "Instagram");
    default:
      return null;
  }
}
