// El pedido como está AHORA en Shopify (22 dic 2026). Shopify no garantiza el orden de sus avisos: uno atrasado traía las etiquetas o el «Preparado» de antes y
// pisaba lo recién hecho en el sistema (las asesoras veían quitarse el motivo y volver «al rato»). El aviso dice qué pedido cambió; los datos se leen en ese momento.

export const VERSION_API = "2024-10";
export const CAMPOS = "name,created_at,updated_at,cancelled_at,cancel_reason,financial_status,fulfillment_status,fulfillments,total_price,subtotal_price,total_discounts,total_shipping_price_set,line_items,refunds,payment_gateway_names,gateway,tags,note,phone,shipping_address,billing_address";

/** Shopify espera la respuesta unos 5 s: si la lectura no llega a tiempo se usa lo que trae el aviso. */
export const ESPERA_PEDIDO_MS = 2_000;

export async function pedidoActual(
  dominio: string,
  aviso: Record<string, unknown>,
  token: () => Promise<string>,
  pedir: typeof fetch = fetch,
  esperaMs: number = ESPERA_PEDIDO_MS,
): Promise<Record<string, unknown>> {
  const id = aviso.id;
  // Solo un aviso de pedido (con su id y su nombre): «orders/edited» trae otra cosa.
  if (typeof id !== "number" || !Number.isSafeInteger(id) || id <= 0 || !aviso.name) return aviso;
  let reloj: ReturnType<typeof setTimeout> | undefined;
  const leer = async (): Promise<Record<string, unknown>> => {
    const r = await pedir(`https://${dominio}/admin/api/${VERSION_API}/orders/${id}.json?fields=${CAMPOS}`, {
      headers: { "X-Shopify-Access-Token": await token(), Accept: "application/json" },
      signal: AbortSignal.timeout(esperaMs),
    });
    if (!r.ok) return aviso;
    const o = ((await r.json()) as { order?: Record<string, unknown> }).order;
    return o && o.name === aviso.name ? o : aviso;
  };
  try {
    return await Promise.race([leer(), new Promise<Record<string, unknown>>((listo) => (reloj = setTimeout(() => listo(aviso), esperaMs)))]);
  } catch {
    return aviso;
  } finally {
    clearTimeout(reloj);
  }
}
