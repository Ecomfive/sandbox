// Aviso de «guía de otro pedido» (19 dic 2026, pedido de Hernán, tras el pedido #45931 de Nuvo): el cliente escribió por su pedido nuevo, que todavía no tenía guía, y el bot dio
// la guía devuelta de su pedido anterior (#45225). Las guías estaban bien ligadas en el sistema: el cruce lo hizo el bot al buscar por el teléfono. Para que la asesora no repita
// ese error, la ficha de un pedido que aún no tiene guía avisa que el cliente tiene guías de otros pedidos y que ninguna es de este. Parte pura, con prueba; la lectura está
// en `orden-detalle.ts`.

/** Una guía de `tienda_guias` que pertenece a otro pedido del mismo cliente. */
export interface GuiaDeOtroPedido {
  guia: string;
  ordenId: string;
  /** El número del pedido al que pertenece («#45225»). */
  pedido: string | null;
  estado: string | null;
  estadoGrupo: string | null;
  fechaEstado: string | null;
  fechaEmision: string | null;
}

export interface GuiaAnteriorAviso {
  guia: string;
  ordenId: string;
  pedido: string | null;
  /** «devuelta el 2026-12-14», «entregada», «en ruta»… */
  situacion: string;
}

export interface AvisoGuiaAnterior {
  guias: GuiaAnteriorAviso[];
  /** Cuántas más hay que no caben en la lista. */
  mas: number;
}

/** Las fases en que el pedido ya terminó: ahí nadie pregunta por «su guía» como algo pendiente. */
const FASES_CERRADAS = new Set(["entregada", "devuelta", "cancelada"]);
const MAXIMO = 4;

const GRUPOS: Record<string, string> = { devuelto: "devuelta", entregado: "entregada", en_ruta: "en ruta", novedad: "con novedad" };

/** Cómo decir en qué quedó una guía. */
export function situacionDeGuia(g: Pick<GuiaDeOtroPedido, "estado" | "estadoGrupo" | "fechaEstado">): string {
  const base = (g.estadoGrupo && GRUPOS[g.estadoGrupo]) || (g.estado ? g.estado.toLowerCase() : "sin estado");
  const cierra = g.estadoGrupo === "devuelto" || g.estadoGrupo === "entregado";
  return cierra && g.fechaEstado ? `${base} el ${g.fechaEstado}` : base;
}

/**
 * Hay que avisar cuando el pedido sigue abierto, no tiene guía propia (ni en el pedido ni en SISCORE) y el cliente tiene guías de otros pedidos. Con guía propia no hay
 * confusión posible: la guía de este pedido es la suya. Las guías van de la más nueva a la más vieja.
 */
export function avisoGuiaAnterior(o: { fase: string | null; guiaPropia: string | null; tieneGuiaEnSiscore: boolean; guiasDeOtros: GuiaDeOtroPedido[] }): AvisoGuiaAnterior | null {
  if (o.fase && FASES_CERRADAS.has(o.fase)) return null;
  if (o.guiaPropia?.trim() || o.tieneGuiaEnSiscore) return null;
  const vistas = new Set<string>();
  const ordenadas = [...o.guiasDeOtros]
    .filter((g) => g.guia && !vistas.has(g.guia) && !!vistas.add(g.guia))
    .sort((a, b) => (b.fechaEmision ?? "").localeCompare(a.fechaEmision ?? ""));
  if (!ordenadas.length) return null;
  return {
    guias: ordenadas.slice(0, MAXIMO).map((g) => ({ guia: g.guia, ordenId: g.ordenId, pedido: g.pedido, situacion: situacionDeGuia(g) })),
    mas: Math.max(0, ordenadas.length - MAXIMO),
  };
}
