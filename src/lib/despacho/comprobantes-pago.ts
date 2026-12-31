// Los comprobantes del pago semanal de un delivery (31 dic 2026, pedido de María José; migración 1267): los sube Despacho o María José en Control de envíos y
// el delivery los ve en Mis pagos, en esa semana. Reglas puras, con prueba.

export interface ComprobantePago {
  /** En el almacén privado `despacho-comprobantes`. */
  ruta: string;
  nombre: string;
  por: string;
  en: string;
}

export const BUCKET_COMPROBANTES_PAGO = "despacho-comprobantes";
export const MAX_COMPROBANTES_PAGO = 6;

const CARPETA = "pagos-semana";
/** Solo rutas armadas por `rutaComprobantePago`: nada más se firma ni se abre desde aquí. */
const RUTA = /^pagos-semana\/[0-9a-f-]{36}\/\d{4}-\d{2}-\d{2}\/[0-9a-f-]{36}\.(jpg|png|webp|heic|pdf)$/;

export const rutaComprobantePago = (deliveryId: string, jueves: string, id: string, ext: string) => `${CARPETA}/${deliveryId}/${jueves}/${id}.${ext}`;

/** Los guardados en la base (jsonb), solo los que sirven. */
export function comprobantesPago(v: unknown): ComprobantePago[] {
  if (!Array.isArray(v)) return [];
  return v
    .filter((c): c is ComprobantePago => !!c && typeof c === "object" && RUTA.test(String((c as ComprobantePago).ruta ?? "")))
    .map((c) => ({ ruta: c.ruta, nombre: String(c.nombre ?? "").slice(0, 120) || "Comprobante", por: String(c.por ?? ""), en: String(c.en ?? "") }));
}
