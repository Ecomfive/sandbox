// Qué quiere decir lo que Monday (ciudad) o Servientrega (interior) dicen de un pedido (10 dic 2026, pedido de Hernán, Nuvo y todas las tiendas): cada estado se lee por lo que es y no por una
// palabra suelta. RECOLECTADO es solo que el delivery ya tiene el paquete (no está entregado); POSPUESTO y FALLIDO siguen en ruta pero hay que reprogramar; lo que el repartidor o la guía dicen
// que el cliente rechazó o devolvió es un rechazo/devolución aunque el estado diga POSPUESTO. Lógica pura, con prueba.

export type Situacion = "entregado" | "con_delivery" | "pospuesto" | "fallido" | "novedad" | "rechazado" | "devuelto" | "en_ruta" | "sin_estado";

/** Qué tiene que hacer una asesora: cancelar el pedido (rechazado), contactar al cliente (devuelto, fallido, novedad) o reprogramarlo (pospuesto). */
export type Gestion = "cancelar" | "contactar" | "reprogramar";

export interface EntregaParaClasificar {
  grupo: string;
  estado?: string | null;
  /** El comentario del repartidor o del delivery («el cliente devuelve el pedido porque…»). */
  causa?: string | null;
  /** Monday, devoluciones: lo que decidieron los asesores. */
  asesores?: string | null;
  fuente?: "monday" | "siscore";
  /** Servientrega: la última visita quedó con novedad (cliente no localizado, teléfono apagado…). */
  novedad?: boolean;
}

const sinTildes = (t: string) => t.normalize("NFD").replace(/[̀-ͯ]/g, "").toUpperCase();

/** El comentario dice que el cliente no recibió el pedido por su decisión (lo rechazó, lo devolvió, ya no lo quiere). */
const RECHAZO_EN_TEXTO = /RECHAZ|DEVUELVE EL PEDIDO|LO DEVOLV|NO LO (QUIERE|DESEA|RECIBE|NECESITA)|NO QUIERE (EL|LA|RECIBIR)|YA NO (LO|LA) (QUIERE|DESEA|NECESITA)|SE ARREPINT|DESISTE|NO QUISO RECIBIR|CANCELA EL PEDIDO/;
export const esRechazoEnTexto = (texto: string | null | undefined): boolean => !!texto && RECHAZO_EN_TEXTO.test(sinTildes(texto));

export interface ResultadoSituacion {
  situacion: Situacion;
  /** Lo que se escribe en la lista y la ficha. */
  etiqueta: string;
  gestion: Gestion | null;
}

/** Cómo se lee una entrega: ver la nota del archivo. `etiqueta` siempre dice qué es y, si toca, qué hacer. */
export function situacionDeEntrega(e: EntregaParaClasificar): ResultadoSituacion {
  const estado = (e.estado ?? "").replace(/\s+/g, " ").trim();
  const n = sinTildes(estado);
  const interior = e.fuente === "siscore";
  const asesores = sinTildes(e.asesores ?? "");
  if (e.grupo === "entregado") return { situacion: "entregado", etiqueta: "Entregado", gestion: null };
  // Los asesores cerraron el pedido (DESINTEGRADO) o lo rechazaron: manda sobre lo que dijo el repartidor.
  if (/RECHAZ/.test(asesores)) return { situacion: "rechazado", etiqueta: "Rechazado · cancelar", gestion: "cancelar" };
  if (/DESINTEGRAD/.test(asesores)) return { situacion: "devuelto", etiqueta: "Devuelto · contactar", gestion: "contactar" };
  if (e.grupo === "rechazado" || e.grupo === "cancelado" || e.grupo === "devuelto") {
    return /RECHAZ/.test(n) || esRechazoEnTexto(e.causa)
      ? { situacion: "rechazado", etiqueta: "Rechazado · cancelar", gestion: "cancelar" }
      : { situacion: "devuelto", etiqueta: "Devuelto · contactar", gestion: "contactar" };
  }
  // «El destinatario rechaza el envío» de Servientrega o un POSPUESTO/FALLIDO cuyo comentario dice que el cliente lo rechazó: es un rechazo, no un pedido que sigue en ruta.
  if ((interior && /RECHAZA/.test(n)) || (!interior && (n === "POSPUESTO" || n === "FALLIDO") && esRechazoEnTexto(e.causa)))
    return { situacion: "rechazado", etiqueta: "Rechazado · cancelar", gestion: "cancelar" };
  if (!estado) return { situacion: "sin_estado", etiqueta: "En ruta", gestion: null };
  if (interior) return e.grupo === "novedad" || e.novedad ? { situacion: "novedad", etiqueta: `Servientrega: ${estado} · contactar`, gestion: "contactar" } : { situacion: "en_ruta", etiqueta: `Servientrega: ${estado}`, gestion: null };
  if (n === "RECOLECTADO") return { situacion: "con_delivery", etiqueta: "Recolectado · lo tiene el delivery", gestion: null };
  if (n === "POSPUESTO") return { situacion: "pospuesto", etiqueta: "Pospuesto · reprogramar", gestion: "reprogramar" };
  if (n === "FALLIDO") return { situacion: "fallido", etiqueta: "Fallido · contactar", gestion: "contactar" };
  return { situacion: "en_ruta", etiqueta: estado.charAt(0) + estado.slice(1).toLowerCase(), gestion: null };
}

/** Lo que registran Monday o Servientrega contradice un pedido que el sistema tiene entregado (el repartidor lo dejó en RECOLECTADO, POSPUESTO, devuelto…). */
export const contradiceEntrega = (e: EntregaParaClasificar | null | undefined): boolean => !!e && situacionDeEntrega(e).situacion !== "entregado";

/** Si la entrega es un rechazo o una devolución (el pedido ya no va en ruta: lo gestionan las asesoras). */
export const esCierreSinEntrega = (e: EntregaParaClasificar): boolean => {
  const s = situacionDeEntrega(e).situacion;
  return s === "rechazado" || s === "devuelto";
};
