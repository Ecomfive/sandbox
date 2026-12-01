// Novedades de Servientrega (1 dic 2026, pedido de Beatriz y Jorge: «que te dé notificaciones en el sistema cuando haya novedades con Servientrega» y
// que esos pedidos salgan en rojo para que las asesoras los vean). Una novedad es lo que SISCORE dice de una guía que no se pudo entregar todavía
// (teléfono apagado, no hay quien reciba, reprogramación…): `tienda_guias.estado_grupo = 'novedad'`. Cada novedad se avisa una vez y queda pendiente
// hasta que una asesora la marca como gestionada; si Servientrega pone otra (otro día u otro estado), vuelve a salir. Lógica pura, con prueba; lo que
// toca la base está en `novedades-servientrega-datos.ts` (migración 0382).

/** La vista de Pedidos de tienda (y la dirección que lleva el aviso cuando son varios pedidos). */
export const VISTA_NOVEDAD_SERVIENTREGA = "novedad-servientrega";

export interface GuiaConNovedad {
  guia: string;
  estado: string | null;
  ultimo_motivo: string | null;
  fecha_estado: string | null;
  visitas_sin_entregar: number | null;
}

/** Qué novedad es: el día del estado y el estado. Una novedad nueva de Servientrega (otro día u otro estado) es otra clave. */
export function claveNovedad(g: Pick<GuiaConNovedad, "estado" | "fecha_estado">): string {
  return `${String(g.fecha_estado ?? "").slice(0, 10)}|${(g.estado ?? "").replace(/\s+/g, " ").trim()}`;
}

/** Lo que dice Servientrega, tal cual (el motivo viene completo; el estado, cortado en SISCORE). */
export function motivoNovedad(g: Pick<GuiaConNovedad, "estado" | "ultimo_motivo">): string {
  return ((g.ultimo_motivo || g.estado) ?? "").replace(/\s+/g, " ").trim() || "Novedad sin detalle";
}

/** «TELEFONO INCORRECTO O APAGADO · 2 visitas sin entregar». */
export function textoNovedad(g: Pick<GuiaConNovedad, "estado" | "ultimo_motivo" | "visitas_sin_entregar">): string {
  const v = g.visitas_sin_entregar ?? 0;
  return `${motivoNovedad(g)}${v > 0 ? ` · ${v === 1 ? "1 visita" : `${v} visitas`} sin entregar` : ""}`;
}

/** La línea de la cronología del pedido cuando llega la novedad. */
export const lineaNovedad = (g: GuiaConNovedad) => `Novedad de Servientrega (guía ${g.guia}): ${textoNovedad(g)}`;

/** La línea de la cronología cuando la asesora la gestiona. */
export const lineaGestionada = (g: GuiaConNovedad, nota: string) => `Novedad de Servientrega gestionada (${motivoNovedad(g)}) — ${nota}`;

/** Lo que escribió la asesora al gestionarla, o el error. */
export function leerNotaGestion(n: unknown): { nota: string } | { error: string } {
  const nota = typeof n === "string" ? n.replace(/\s+/g, " ").trim().slice(0, 500) : "";
  if (nota.length < 5) return { error: "Escribe qué hiciste con la novedad (ej.: hablé con el cliente, recibe mañana)." };
  return { nota };
}

export interface PedidoConNovedad {
  ordenId: string;
  numero: string;
  motivo: string;
}

/**
 * El aviso «Para ti» de las novedades de una tienda en una pasada: uno solo por tienda (no uno por pedido, para no llenar la pantalla). Con un
 * pedido, el botón abre su ficha; con varios, la vista «Novedad Servientrega».
 */
export function armarAvisoNovedades(tienda: { id: string; nombre: string }, pedidos: PedidoConNovedad[]): { titulo: string; texto: string; href: string } {
  const uno = pedidos.length === 1;
  const titulo = uno ? `Novedad de Servientrega: pedido ${pedidos[0].numero} · ${tienda.nombre}` : `Novedad de Servientrega: ${pedidos.length} pedidos · ${tienda.nombre}`;
  const lineas = pedidos.map((p) => `${p.numero}: ${p.motivo}`);
  let texto = uno ? pedidos[0].motivo : lineas.join(" · ");
  if (texto.length > 480) {
    // Lo que no entra se resume: el detalle está en la vista.
    let n = 0;
    let corto = "";
    for (const l of lineas) {
      const siguiente = corto ? `${corto} · ${l}` : l;
      if (siguiente.length > 440) break;
      corto = siguiente;
      n++;
    }
    texto = `${corto} · y ${lineas.length - n} más`;
  }
  const base = `/tienda-pedidos?tienda=${encodeURIComponent(tienda.id)}`;
  const href = uno ? `${base}&pedido=${pedidos[0].ordenId}` : `${base}&vista=${VISTA_NOVEDAD_SERVIENTREGA}`;
  return { titulo: titulo.slice(0, 200), texto: `${texto}. Habla con el cliente y, al resolverlo, márcala «Ya la gestioné» en la ficha.`.slice(0, 500), href };
}
