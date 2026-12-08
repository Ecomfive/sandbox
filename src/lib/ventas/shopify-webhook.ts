// Webhooks de Shopify (orders/create, orders/updated, orders/cancelled, orders/paid): firma, temas y salud de la conexión.
// Prueba en `shopify-webhook.test.ts`.

import { createHmac, timingSafeEqual } from "node:crypto";
import { unidadDeTienda } from "./matriz";

export const TEMAS_ORDEN = ["orders/create", "orders/updated", "orders/cancelled", "orders/paid", "orders/edited"] as const;

/** `X-Shopify-Hmac-Sha256`: HMAC-SHA256 del cuerpo crudo con el secreto de la app, en base64. Sin secreto, nada pasa. */
export function firmaShopifyValida(cuerpo: string, cabecera: string | null, secreto: string | undefined): boolean {
  if (!secreto || !cabecera) return false;
  const esperado = createHmac("sha256", secreto).update(cuerpo, "utf8").digest();
  let recibido: Buffer;
  try { recibido = Buffer.from(cabecera.trim(), "base64"); } catch { return false; }
  return recibido.length === esperado.length && timingSafeEqual(recibido, esperado);
}

/** Lo mínimo de una app de tienda que hace falta para atar un aviso a su tienda (`AppTienda` de `src/lib/tienda/shopify-app.ts`). */
export interface AppFirmante { tienda: string; dominio: string; clientSecret: string }

const DOMINIO_AVISO = /^[a-z0-9][a-z0-9-]{0,60}\.myshopify\.com$/;

export type AppDelAviso<A extends AppFirmante> =
  | { ok: true; app: A }
  | { ok: false; motivo: "dominio_invalido" | "dominio_desconocido" | "dominio_ambiguo" | "firma_invalida" };

/**
 * Qué app (y por lo tanto qué tienda) manda un aviso de Shopify (auditoría de seguridad, 7 dic 2026).
 * Cada tienda tiene su propia app y sus variables `SHOPIFY_<TIENDA>_CLIENT_ID|_CLIENT_SECRET|_DOMINIO`: un dominio solo se acepta
 * si la firma vale con el secreto de una app fijada a ese dominio. La tienda en la que se escribe es la de esa app, nunca otra elegida
 * por la cabecera. Ya no hay secreto compartido (`SHOPIFY_WEBHOOK_SECRET`) ni se usa el de landings (`SHOPIFY_CLIENT_SECRET`): un
 * dominio sin app propia se rechaza sin procesar nada.
 * Dos apps fijadas al mismo dominio (por ejemplo, la app vieja y la nueva mientras se cambia): entra si la firma vale con cualquiera de
 * ellas y todas son de la misma unidad de la tienda; si son de tiendas distintas no se sabe dónde escribir y no entra (`dominio_ambiguo`).
 */
export function appDelAviso<A extends AppFirmante>(dominio: string, cuerpo: string, firma: string | null, apps: readonly A[]): AppDelAviso<A> {
  const d = dominio.trim().toLowerCase();
  if (!DOMINIO_AVISO.test(d)) return { ok: false, motivo: "dominio_invalido" };
  const deEseDominio = apps.filter((a) => a.dominio.trim().toLowerCase() === d && a.clientSecret);
  if (deEseDominio.length === 0) return { ok: false, motivo: "dominio_desconocido" };
  if (new Set(deEseDominio.map((a) => unidadDeTienda(a.tienda))).size > 1) return { ok: false, motivo: "dominio_ambiguo" };
  const app = deEseDominio.find((a) => firmaShopifyValida(cuerpo, firma, a.clientSecret));
  if (!app) return { ok: false, motivo: "firma_invalida" };
  return { ok: true, app };
}

export type TonoSalud = "ok" | "aviso" | "error";
export interface SaludConexion { tono: TonoSalud; texto: string }

const HORAS = 3_600_000;

/**
 * Cómo está la conexión de una tienda: error del último intento > sin lecturas > lectura vieja.
 * Con webhooks vivos la lectura puede ser más espaciada (el cron la rellena), así que se tolera más.
 */
export function saludConexion(c: { activa: boolean; error: string | null; ultimaLectura: string | null; ultimoWebhook: string | null }, ahoraMs: number = Date.now()): SaludConexion {
  if (!c.activa) return { tono: "aviso", texto: "Sin conectar" };
  if (c.error) return { tono: "error", texto: "Falló la última lectura" };
  const t = (v: string | null) => (v ? Date.parse(v) : NaN);
  const lectura = t(c.ultimaLectura);
  const hook = t(c.ultimoWebhook);
  if (Number.isNaN(lectura) && Number.isNaN(hook)) return { tono: "aviso", texto: "Sin lecturas todavía" };
  const reciente = Math.max(Number.isNaN(lectura) ? 0 : lectura, Number.isNaN(hook) ? 0 : hook);
  const horas = (ahoraMs - reciente) / HORAS;
  if (horas > 12) return { tono: "error", texto: `Sin datos hace ${Math.floor(horas)} h` };
  if (horas > 3) return { tono: "aviso", texto: `Sin datos hace ${Math.floor(horas)} h` };
  return { tono: "ok", texto: Number.isNaN(hook) ? "Al día" : "Al día · webhooks activos" };
}

/** Días hacia atrás permitidos al rellenar huecos. */
export function diasRelleno(v: unknown): number {
  const n = Math.floor(Number(v));
  return Number.isFinite(n) ? Math.min(Math.max(n, 1), 60) : 7;
}
