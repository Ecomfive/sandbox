// «En Servientrega sin entregar» de Pedidos de tienda (11 dic 2026, pedido de Jhokser): los pedidos que ya tienen guía en SISCORE y todavía no se han
// entregado, del que lleva más tiempo al que menos, para que las asesoras los gestionen. Lógica pura, con prueba; lo que se lee de la base está en
// en-servientrega-datos.ts.

/** Una guía de `tienda_guias` con lo que hace falta aquí. */
export interface GuiaDePedido {
  orden_id: string;
  guia: string;
  estado: string | null;
  estado_grupo: string;
  fecha_estado: string | null;
  fecha_emision: string | null;
  ultimo_motivo: string | null;
  visitas_sin_entregar: number | null;
  leida_en: string | null;
}

export interface FilaServientrega {
  /** El id del pedido. */
  id: string;
  tiendaId: string;
  numero: string;
  cliente: string | null;
  /** Los 4 últimos dígitos del teléfono: para cruzar los chats sin responder. */
  colaTel: string | null;
  producto: string | null;
  total: number | null;
  guia: string;
  /** El día en que se emitió la guía (AAAA-MM-DD). */
  desde: string | null;
  dias: number | null;
  estado: string | null;
  fechaEstado: string | null;
  /** La última visita sin entregar y cuántas van. */
  motivo: string | null;
  visitas: number;
  /** Servientrega dice hoy que hay un problema (no solo en una visita anterior). */
  novedad: boolean;
  /** La última nota del pedido en el sistema. */
  nota: { texto: string; autor: string | null; en: string } | null;
  /** Cuándo se leyó la guía en SISCORE. */
  leidaEn: string | null;
}

const ABIERTA = (g: GuiaDePedido) => (g.estado_grupo === "en_ruta" || g.estado_grupo === "novedad") && !/ANULAD/i.test(g.estado ?? "");

/** De cada pedido, su guía más nueva; solo los pedidos en que esa guía sigue sin entregar (ni devuelta ni anulada). */
export function guiasSinEntregar<G extends GuiaDePedido>(guias: readonly G[]): Map<string, G> {
  const clave = (g: G) => `${g.fecha_emision ?? ""}|${g.fecha_estado ?? ""}`;
  const masNueva = new Map<string, G>();
  for (const g of guias) {
    const previa = masNueva.get(g.orden_id);
    if (!previa || clave(g) > clave(previa)) masNueva.set(g.orden_id, g);
  }
  return new Map([...masNueva].filter(([, g]) => ABIERTA(g)));
}

/** Días corridos desde que se emitió la guía; null sin fecha. */
export function diasEnServientrega(desde: string | null, hoy: string): number | null {
  if (!desde) return null;
  const n = Math.round((Date.parse(`${hoy}T00:00:00Z`) - Date.parse(`${desde.slice(0, 10)}T00:00:00Z`)) / 86_400_000);
  return Number.isFinite(n) ? Math.max(0, n) : null;
}

/** Del que lleva más tiempo al que menos; sin fecha, al final. */
export function ordenarPorTiempo(filas: FilaServientrega[]): FilaServientrega[] {
  return [...filas].sort((a, b) => (b.dias ?? -1) - (a.dias ?? -1) || a.numero.localeCompare(b.numero, "es", { numeric: true }));
}
