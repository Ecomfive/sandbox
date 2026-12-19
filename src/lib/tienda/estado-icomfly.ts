// Costa Rica despacha por Drop y Drop está conectado a iComfly: el «Entregado» se marca solo en iComfly (16 dic 2026). `detalle_pedido` de iComfly trae el estado del pedido, el de la
// guía, la transportadora, el recaudo, el distrito (que Shopify no trae) y la línea de tiempo. Aquí se lee esa respuesta con tolerancia (solo lo operativo, nada de contacto) para
// mostrarla en la ficha y compararla con Shopify. Puro y con prueba: la llamada al conector vive en `orden-detalle.ts`.

export interface EstadoIcomfly {
  /** El estado del pedido en iComfly («Confirmada», «Enviado», «Entregado», «Cancelado»…). */
  estado: string | null;
  /** El estado de la guía («GUIA_GENERADA», «EN_TRANSITO», «ENTREGADO»…) en palabras. */
  guiaEstado: string | null;
  transportadora: string | null;
  guia: string | null;
  /** «con_recaudo» o «sin_recaudo» y el valor a cobrar al entregar. */
  recaudo: string | null;
  valorARecaudar: number | null;
  departamento: string | null;
  ciudad: string | null;
  /** El distrito: en Costa Rica no llega de Shopify y la asesora lo corrige en Drop. */
  distrito: string | null;
  motivoCancelacion: string | null;
  /** Lo que pasó con el pedido, del más viejo al más nuevo. */
  linea: { evento: string; fecha: string | null }[];
  /** Si iComfly lo da por entregado (estado o guía). */
  entregado: boolean;
  cancelado: boolean;
}

type Obj = Record<string, unknown>;
const esObjeto = (v: unknown): v is Obj => !!v && typeof v === "object" && !Array.isArray(v);
const texto = (v: unknown, max = 120): string | null => {
  const t = typeof v === "string" ? v.replace(/\s+/g, " ").trim() : typeof v === "number" ? String(v) : "";
  return t ? t.slice(0, max) : null;
};

/** El objeto que trae `pedido`, aunque la respuesta venga envuelta (`{ ok, data: { … } }`). */
function raiz(datos: unknown, fondo = 0): Obj | null {
  if (!esObjeto(datos) || fondo > 3) return null;
  if (esObjeto(datos.pedido)) return datos;
  for (const v of Object.values(datos)) {
    const r = raiz(v, fondo + 1);
    if (r) return r;
  }
  return null;
}

const GUIA: Record<string, string> = {
  GUIA_GENERADA: "Guía generada",
  EN_TRANSITO: "En tránsito",
  EN_REPARTO: "En reparto",
  ENTREGADO: "Entregado",
  NOVEDAD: "Con novedad",
  DEVUELTO: "Devuelto",
  DEVOLUCION: "En devolución",
  CANCELADO: "Cancelado",
};

/** Una guía en palabras: «EN_TRANSITO» → «En tránsito»; lo que no se conoce se deja legible. */
function guiaEnPalabras(v: string | null): string | null {
  if (!v) return null;
  const clave = v.toUpperCase().trim();
  return GUIA[clave] ?? (v.replace(/_/g, " ").toLowerCase().replace(/^./, (c) => c.toUpperCase()));
}

/** El estado de iComfly de un pedido a partir de la respuesta de `detalle_pedido`; null si no encontró el pedido o la forma no es la esperada. */
export function estadoDeIcomfly(datos: unknown): EstadoIcomfly | null {
  const r = raiz(datos);
  if (!r || r.encontrado === false) return null;
  const p = r.pedido as Obj;
  const envio = esObjeto(r.envio) ? r.envio : {};
  const estado = texto(p.status, 60);
  const guiaClave = texto(p.tracking_status, 60);
  const valor = Number(p.valor_a_recaudar);
  const linea = (Array.isArray(r.linea_de_tiempo) ? r.linea_de_tiempo : [])
    .filter(esObjeto)
    .map((e) => ({ evento: texto(e.evento ?? e.estado ?? e.status, 80) ?? "", fecha: texto(e.fecha ?? e.created_at, 40) }))
    .filter((e) => e.evento)
    .sort((a, b) => String(a.fecha ?? "").localeCompare(String(b.fecha ?? "")))
    .slice(0, 30);
  const bajo = (estado ?? "").toLowerCase();
  return {
    estado,
    guiaEstado: guiaEnPalabras(guiaClave),
    transportadora: texto(p.carrier_name, 60),
    guia: texto(p.tracking_number, 60),
    recaudo: texto(p.tipo_recaudo, 30),
    valorARecaudar: Number.isFinite(valor) && valor > 0 ? valor : null,
    departamento: texto(envio.departamento, 60),
    ciudad: texto(envio.ciudad, 60),
    distrito: texto(envio.distrito, 60),
    motivoCancelacion: texto(p.motivo_cancelacion, 160),
    linea,
    entregado: /entregad/.test(bajo) || (guiaClave ?? "").toUpperCase() === "ENTREGADO",
    cancelado: /cancel/.test(bajo),
  };
}

/** El id interno del pedido en iComfly (el `order_id` que pide `actualizar_pedido`), a partir de la respuesta de `detalle_pedido` (19 dic 2026). */
export function idPedidoIcomfly(datos: unknown): string | null {
  const r = raiz(datos);
  if (!r || r.encontrado === false) return null;
  const p = r.pedido as Obj;
  for (const k of ["id", "order_id", "id_interno", "pedido_id"]) {
    const v = p[k];
    if (typeof v === "number" && Number.isFinite(v)) return String(v);
    if (typeof v === "string" && v.trim()) return v.trim().slice(0, 80);
  }
  return null;
}

/** Si una respuesta de escritura de iComfly dice que no se hizo (`{ ok: false }` o `{ error }`): el motivo en palabras; si no, null. */
export function errorDeIcomfly(datos: unknown): string | null {
  if (!esObjeto(datos)) return null;
  if (typeof datos.error === "string" && datos.error.trim()) return datos.error.trim().slice(0, 300);
  if (datos.ok === false || datos.success === false) return texto(datos.mensaje ?? datos.message ?? datos.detalle, 300) ?? "iComfly no lo hizo.";
  return null;
}

