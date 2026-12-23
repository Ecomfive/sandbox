// Conexión en vivo de una tienda de Shopify (12 nov 2026, pedido de Hernán: «si cae un pedido, nos cae a nosotros en el sistema y nos da un aviso»).
// Desde el 1 ene 2026 Shopify ya no deja crear apps propias en el admin de la tienda: se crean en el Dev Dashboard y dan un Client ID y un Client secret,
// no un token fijo. El token se pide con el «client credentials grant» (POST /admin/oauth/access_token), dura 24 horas y aquí se guarda en memoria hasta
// un rato antes de vencer. Hasta el 19 nov 2026 la app era solo de lectura; desde entonces puede tener `write_orders` (etiquetas del pedido, que un
// administrador enciende por tienda en Tiendas Shopify: `tiendas.escribe_shopify`). Cualquier otro permiso de escritura sigue sin aceptarse.
//
// Cada tienda va en Vercel con tres variables (nunca en el código ni en un chat):
//   SHOPIFY_<TIENDA>_CLIENT_ID, SHOPIFY_<TIENDA>_CLIENT_SECRET, SHOPIFY_<TIENDA>_DOMINIO (xxx.myshopify.com)
// <TIENDA> es el nombre de su unidad en Finanzas: SHOPIFY_KENKU_… es Kenku. Solo servidor.

import { createHash } from "node:crypto";
import { credenciales } from "@/lib/espacios/credenciales";
import { nombreComparable } from "./ordenes-finanzas";

export interface AppTienda {
  /** El nombre de la tienda como su unidad de Finanzas («KENKU»): con él se guardan sus órdenes. */
  tienda: string;
  dominio: string;
  clientId: string;
  clientSecret: string;
}

const DOMINIO = /^[a-z0-9][a-z0-9-]*\.myshopify\.com$/;

/** Las tiendas de unas variables (las de Vercel en el Espacio 1, las que guardó cada espacio en los demás): las que tienen las tres variables y un dominio `*.myshopify.com` válido. */
export function appsDeEntorno(env: Record<string, string | undefined> = process.env): AppTienda[] {
  const apps: AppTienda[] = [];
  for (const clave of Object.keys(env).sort()) {
    const m = /^SHOPIFY_([A-Z0-9_]+)_CLIENT_ID$/.exec(clave);
    if (!m) continue;
    const nombre = m[1];
    const clientId = (env[clave] ?? "").trim();
    const clientSecret = (env[`SHOPIFY_${nombre}_CLIENT_SECRET`] ?? "").trim();
    const dominio = (env[`SHOPIFY_${nombre}_DOMINIO`] ?? "")
      .trim()
      .toLowerCase()
      .replace(/^https?:\/\//, "")
      .replace(/\/.*$/, "");
    if (!clientId || !clientSecret || !DOMINIO.test(dominio)) continue;
    apps.push({ tienda: nombre.replace(/_/g, " "), dominio, clientId, clientSecret });
  }
  return apps;
}

/** La app de una tienda del sistema («Kenku» → la de SHOPIFY_KENKU_…), o null. */
export async function appDeTienda(nombreTienda: string, dadas?: AppTienda[]): Promise<AppTienda | null> {
  const apps = dadas ?? appsDeEntorno(await credenciales());
  const n = nombreComparable(nombreTienda);
  return apps.find((a) => nombreComparable(a.tienda) === n) ?? null;
}

/** La app que manda un aviso de Shopify, por el dominio de la cabecera `X-Shopify-Shop-Domain`. */
export async function appDeDominio(dominio: string, dadas?: AppTienda[]): Promise<AppTienda | null> {
  const apps = dadas ?? appsDeEntorno(await credenciales());
  const d = dominio.trim().toLowerCase();
  return apps.find((a) => a.dominio === d) ?? null;
}

/** El acceso guardado es de UNA app: con otras claves para el mismo dominio se pide otro. */
const llaveToken = (app: AppTienda) => `${app.dominio}|${createHash("sha256").update(`${app.clientId}|${app.clientSecret}`).digest("hex")}`;
const tokens = new Map<string, { token: string; scope: string; vence: number }>();
/** Se pide uno nuevo 30 minutos antes de que venza el anterior. */
const MARGEN_MS = 30 * 60_000;

/** El token de la app (Admin API). Lanza un error con palabras del equipo si Shopify no lo da. */
export async function tokenDeApp(app: AppTienda, ahora = Date.now()): Promise<string> {
  return (await accesoDeApp(app, ahora)).token;
}

/** El token y los permisos que la tienda le dio a la app (`scope`, separados por coma). */
export async function accesoDeApp(app: AppTienda, ahora = Date.now()): Promise<{ token: string; scope: string }> {
  const guardado = tokens.get(llaveToken(app));
  if (guardado && guardado.vence - MARGEN_MS > ahora) return guardado;
  const r = await fetch(`https://${app.dominio}/admin/oauth/access_token`, {
    method: "POST",
    headers: { "Content-Type": "application/x-www-form-urlencoded", Accept: "application/json" },
    body: new URLSearchParams({ grant_type: "client_credentials", client_id: app.clientId, client_secret: app.clientSecret }).toString(),
    signal: AbortSignal.timeout(15_000),
  });
  const cuerpo = (await r.json().catch(() => ({}))) as { access_token?: string; scope?: string; expires_in?: number; error?: string; error_description?: string };
  if (!r.ok || !cuerpo.access_token) {
    const motivo = cuerpo.error_description || cuerpo.error || `HTTP ${r.status}`;
    // Qué tienda y qué app se usaron (20 nov 2026: Nuvo con una app nueva daba «not installed» y no se sabía si fallaba el dominio o el Client ID). El Client ID
    // no es secreto (va en las direcciones de instalación de Shopify); igual solo se muestran sus primeros y últimos 4 caracteres. El secret nunca.
    const id = app.clientId.length > 10 ? `${app.clientId.slice(0, 4)}…${app.clientId.slice(-4)}` : "(muy corto)";
    throw new Error(`Shopify no dio acceso a ${app.tienda} (${motivo}). Se usó la tienda ${app.dominio} con el Client ID ${id}: revisa que esa app esté instalada en esa tienda y que el secret sea de la misma app.`);
  }
  const acceso = { token: cuerpo.access_token, scope: cuerpo.scope ?? "", vence: ahora + (Number(cuerpo.expires_in) || 86_399) * 1000 };
  tokens.set(llaveToken(app), acceso);
  return acceso;
}

/**
 * Lo único que el sistema escribe en Shopify. 19 nov 2026: etiquetas del pedido (`write_orders`, también anular y marcar pagado). 24 nov 2026, manual ATC:
 * la espera de los pedidos nuevos y levantarla al confirmar (`write_merchant_managed_fulfillment_orders`), la guía (también `write_merchant_managed_fulfillment_orders`, por `fulfillmentTrackingInfoUpdate`) y el «Entregado» (`write_fulfillments`).
 * 11 dic 2026: los comprobantes de pago que se adjuntan en la ficha (`write_files`, comprobantes-shopify.ts).
 * 22 dic 2026: el SKU y el código de barras de las variantes (`write_products`; `write_inventory` por si Shopify lo pide para el SKU). Lo demás del producto no se toca.
 * Otro `write_…` hace que la tienda no se conecte.
 */
export const ESCRITURA_PERMITIDA: readonly string[] = ["write_orders", "write_merchant_managed_fulfillment_orders", "write_fulfillments", "write_files", "write_products", "write_inventory"];

/** Los permisos de escritura que la app tiene y el sistema no usa (no deben estar: una clave filtrada podría hacer más daño). */
export function permisosNoPermitidos(scope: string | null | undefined): string[] {
  return permisosDeEscritura(scope).filter((p) => !ESCRITURA_PERMITIDA.includes(p));
}

/** ¿La tienda le dio a la app permiso para cambiar pedidos (etiquetas)? */
export function puedeEscribirPedidos(scope: string | null | undefined): boolean {
  return permisosDeEscritura(scope).includes("write_orders");
}

/** ¿La tienda le dio a la app permiso para poner y levantar la espera de los envíos (manual ATC, 24 nov 2026)? */
export function puedeManejarEspera(scope: string | null | undefined): boolean {
  return permisosDeEscritura(scope).includes("write_merchant_managed_fulfillment_orders");
}

/** Olvida el token guardado: el próximo se pide de nuevo (después de aprobar un permiso nuevo en la tienda, el guardado no lo trae). */
export function olvidarAcceso(app: AppTienda): void {
  tokens.delete(llaveToken(app));
}

/** Los permisos de escritura de la app (`write_…`). */
export function permisosDeEscritura(scope: string | null | undefined): string[] {
  return (scope ?? "")
    .split(",")
    .map((s) => s.trim())
    .filter((s) => s.startsWith("write_"));
}
