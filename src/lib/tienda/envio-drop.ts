// Costa Rica despacha todo por Drop (16 dic 2026, Nuvo Costa Rica): Drop elige la transportadora (hoy Win; Moving en prueba), y cuando le carga la guía a un pedido esa
// guía llega sola a Shopify (y a iComfly) como un «envío» (fulfillment) con su empresa, su número y su estado. Mientras la tienda esté en solo lectura, de ahí sale lo
// que se muestra en la ficha del pedido: no hay Monday ni SISCORE. Puro y con prueba: la consulta a Shopify vive en `escribir-shopify.ts`.

/** Un envío de Shopify tal como lo devuelve la consulta de la ficha. */
export interface EnvioShopify {
  status: string;
  displayStatus: string | null;
  createdAt: string | null;
  inTransitAt?: string | null;
  deliveredAt?: string | null;
  trackingInfo: { company: string | null; number: string | null; url: string | null }[];
}

/** Lo que la ficha muestra del envío de Drop. */
export interface EnvioDrop {
  /** La transportadora que eligió Drop («Win», «Moving»…); null si Shopify no la trae. */
  transportadora: string | null;
  guia: string | null;
  /** El enlace de rastreo, solo si es https. */
  url: string | null;
  /** El estado en palabras de la gente. */
  estado: string;
  /** El estado a grandes rasgos, para el color de la pastilla. */
  situacion: "entregado" | "en_camino" | "fallido" | "preparado";
  /** Cuándo se cargó la guía (o se entregó, si ya se entregó). */
  fecha: string | null;
  /** Cuántos envíos tiene el pedido (un pedido partido en dos guías). */
  envios: number;
}

const ESTADOS: Record<string, { estado: string; situacion: EnvioDrop["situacion"] }> = {
  DELIVERED: { estado: "Entregado", situacion: "entregado" },
  OUT_FOR_DELIVERY: { estado: "En reparto", situacion: "en_camino" },
  IN_TRANSIT: { estado: "En tránsito", situacion: "en_camino" },
  CONFIRMED: { estado: "Guía confirmada", situacion: "en_camino" },
  READY_FOR_PICKUP: { estado: "Listo para recoger", situacion: "en_camino" },
  PICKED_UP: { estado: "Recogido", situacion: "en_camino" },
  ATTEMPTED_DELIVERY: { estado: "Intento de entrega fallido", situacion: "fallido" },
  FAILURE: { estado: "Entrega fallida", situacion: "fallido" },
  NOT_DELIVERED: { estado: "No entregado", situacion: "fallido" },
  DELAYED: { estado: "Retrasado", situacion: "en_camino" },
  CARRIER_PICKED_UP: { estado: "Recogido por la transportadora", situacion: "en_camino" },
  LABEL_PRINTED: { estado: "Guía creada", situacion: "preparado" },
  LABEL_PURCHASED: { estado: "Guía creada", situacion: "preparado" },
};

/** Una URL de rastreo solo si es https (nunca `javascript:` ni otro esquema). */
function urlSegura(v: string | null | undefined): string | null {
  const t = String(v ?? "").trim();
  return /^https:\/\/[^\s]+$/i.test(t) ? t : null;
}

/**
 * El envío de Drop de un pedido: el más nuevo que no se canceló. null si Shopify todavía no tiene ninguno (despacho no lo preparó o Drop no cargó la guía).
 * Si el pedido tiene varios envíos, gana el más nuevo y `envios` dice cuántos son.
 */
export function envioDeDrop(envios: EnvioShopify[]): EnvioDrop | null {
  const vivos = envios.filter((e) => e && e.status !== "CANCELLED" && e.status !== "ERROR").sort((a, b) => String(b.createdAt ?? "").localeCompare(String(a.createdAt ?? "")));
  const e = vivos[0];
  if (!e) return null;
  const guia = (e.trackingInfo ?? []).find((t) => String(t?.number ?? "").trim());
  const visto = ESTADOS[String(e.displayStatus ?? "").toUpperCase()];
  // Sin estado de rastreo, un envío con guía ya salió; sin guía, solo está preparado.
  const estado = visto ?? (guia ? { estado: "Enviado", situacion: "en_camino" as const } : { estado: "Preparado, sin guía", situacion: "preparado" as const });
  return {
    transportadora: String(guia?.company ?? "").trim().slice(0, 60) || null,
    guia: String(guia?.number ?? "").trim().slice(0, 60) || null,
    url: urlSegura(guia?.url),
    estado: estado.estado,
    situacion: estado.situacion,
    fecha: (estado.situacion === "entregado" ? e.deliveredAt : null) ?? e.createdAt ?? null,
    envios: vivos.length,
  };
}
