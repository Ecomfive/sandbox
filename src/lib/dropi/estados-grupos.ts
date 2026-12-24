// Los estados de los pedidos de Dropi agrupados como los usa Hernán para cerrar el mes (Pedidos Dropi › Pedidos, 19 dic 2026):
// Terminados (ya tienen resultado), Decides tú (siniestros que se resuelven uno por uno), En camino (siguen en la calle y entran
// al cierre del mes en que terminen), No cuentan (cancelados y rechazados) y Sin clasificar (un estado que el sistema no conoce:
// nunca se esconde, para que alguien lo clasifique). Sin React, para poder probarlo.

export type GrupoEstadoId = "terminados" | "decides" | "en_camino" | "no_cuentan" | "revisar";

export interface InfoGrupoEstado {
  id: GrupoEstadoId;
  titulo: string;
  /** Una línea para el globo de ayuda del grupo. */
  ayuda: string;
}

/** Los grupos, en el orden en que se muestran. */
export const GRUPOS_ESTADO: InfoGrupoEstado[] = [
  { id: "terminados", titulo: "Terminados", ayuda: "Ya tienen resultado: entregado o devuelto. Son los que entran al cierre del mes." },
  { id: "decides", titulo: "Decides tú", ayuda: "Siniestros: tú decides uno por uno si se reclaman, se cobran o se dan por perdidos." },
  { id: "en_camino", titulo: "En camino", ayuda: "Siguen en la calle. Quedan «Pendiente» y entran al cierre del mes en que terminen." },
  { id: "no_cuentan", titulo: "No cuentan", ayuda: "Cancelados y rechazados: no entran a ninguna cuenta." },
  { id: "revisar", titulo: "Sin clasificar", ayuda: "Estados que el sistema todavía no sabe clasificar. Dime cuál es y lo agrego." },
];

const normalizar = (estado: string) => estado.trim().toUpperCase().replace(/\s+/g, " ");

const TERMINADOS = new Set(["ENTREGADO", "DEVOLUCION", "DEVOLUCION EN BODEGA"]);
const DECIDES = new Set(["SINIESTRO", "INCAUTADO"]);
const NO_CUENTAN = new Set(["CANCELADO", "RECHAZADO", "CANCELADO POR TRANSPORTADORA"]);
const EN_CAMINO = new Set([
  // Panamá y Costa Rica
  "PENDIENTE", "GUIA_GENERADA", "PREPARADO PARA TRANSPORTADORA", "EN PROCESAMIENTO", "ASIGNADO", "EN BODEGA ORIGEN", "EN TRANSITO",
  "BODEGA DESTINO", "EN REPARTO", "NOVEDAD", "NOVEDAD SOLUCIONADA", "DEVOLUCION EN RUTA", "EN PROCESO DE DEVOLUCION",
  "TRANSITO A DEVOLUCION PROVEEDOR",
  // México
  "SALIDA DE CENTRO DE DISTRIBUCION", "DEVOLUCION EN PROCESO", "PAQUETE EN DEVOLUCION", "ASIGNADO A MENSAJERO", "RECEPCION",
  "RECEPCION CENTRO DE ENTREGA", "EN CAMINO", "EN TERMINAL DESTINO", "LISTO PARA ENTREGAR", "PARA DEVOLUCIÓN",
  "RECIBIDO POR LA TRANSPORTADORA", "ENTREGADO A TRANSPORTADORA", "EN RUTA DE ENTREGA", "EN CEDIS TIUI CDMX RECOLECCIÓN",
  "EN REPARTO PARA DEVOLUCION", "DESEMBARQUE DE CARGA", "LLEGANDO A INSTALACION", "EN CIUDAD DE ORIGEN",
  "EN CIUDAD DE ORIGEN DEVOLUCIÓN", "EN CIUDAD DE DESTINO", "PARA INDEMNIZACIÓN", "SALIDA DE INSTALACIONES CIRCUITO", "EN RUTA",
  "ENTRADA A CENTRO DE DISTRIBUCION", "EN TERMINAL ORIGEN", "EN CAMINO A CIUDAD DE ORIGEN DEVOLUCIÓN", "EN CIUDAD DE DESTINO DEVOLUCIÓN",
  "DEVOLUCION EN RUTA", "PREPARANDO RUTA", "EMBARQUE DE CARGA",
]);

/** A qué grupo pertenece un estado de Dropi (los que no se conocen caen en «Por revisar»). */
export function grupoDeEstado(estado: string): GrupoEstadoId {
  const e = normalizar(estado);
  if (TERMINADOS.has(e)) return "terminados";
  if (DECIDES.has(e)) return "decides";
  if (NO_CUENTAN.has(e)) return "no_cuentan";
  if (EN_CAMINO.has(e)) return "en_camino";
  return "revisar";
}

/** Es una devolución (cualquiera de sus pasos): se sigue hasta que llega a la bodega. */
export const esDevolucion = (estado: string) => normalizar(estado).includes("DEVOLUCI");
/**
 * ¿Llegó la devolución a nuestra bodega? Lo dice la etiqueta «Dev Confirmada por Bodega» que Dropi pone cuando despacho la escanea (24 dic 2026,
 * María José): el estado «DEVOLUCION» solo no alcanza, lo pone la transportadora al darla por entregada. A veces despacho la escanea antes de que
 * cambie el estado: con la etiqueta, llegó en cualquier paso. Las de la B280 regresan a Dropi, no a nosotros. null = no es una devolución.
 *
 * `confirmada`: true/false = lo que dijo Dropi; null = todavía no se ha leído la etiqueta de esa orden; undefined = de ese país no se lee la
 * etiqueta (solo Panamá) y manda el estado, como antes.
 */
export type LlegadaDevolucion = "llego" | "por_confirmar" | "sin_leer" | "en_camino" | "a_dropi";
export function llegadaDeDevolucion(estado: string, bodega: number | null, confirmada: boolean | null | undefined): LlegadaDevolucion | null {
  if (!esDevolucion(estado)) return null;
  if (bodega === 280) return "a_dropi";
  if (confirmada === true) return "llego";
  if (normalizar(estado) !== "DEVOLUCION") return "en_camino";
  return confirmada === undefined ? "llego" : confirmada === false ? "por_confirmar" : "sin_leer";
}
export const ETIQUETA_LLEGADA: Record<LlegadaDevolucion, string> = {
  llego: "Sí",
  por_confirmar: "Devolución por confirmar",
  sin_leer: "Sin leer en Dropi",
  en_camino: "En camino",
  a_dropi: "Regresa a Dropi (B280)",
};

export const esEntregada = (estado: string) => normalizar(estado) === "ENTREGADO";

export interface EstadoContado {
  estado: string;
  cantidad: number;
}

/** Los estados contados, repartidos en sus grupos (solo los grupos con algo), cada estado de mayor a menor cantidad. */
export function agruparEstados<T extends EstadoContado>(estados: T[]): { grupo: InfoGrupoEstado; estados: T[]; cantidad: number }[] {
  return GRUPOS_ESTADO.map((grupo) => {
    const propios = estados.filter((e) => grupoDeEstado(e.estado) === grupo.id).sort((a, b) => b.cantidad - a.cantidad || a.estado.localeCompare(b.estado));
    return { grupo, estados: propios, cantidad: propios.reduce((s, e) => s + e.cantidad, 0) };
  }).filter((g) => g.estados.length > 0);
}
