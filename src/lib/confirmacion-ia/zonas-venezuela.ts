// Confirmación con IA › Venezuela (Oferta VE, 28 dic 2026, pedido de Jhokser). Las reglas de entrega salen del prompt que hoy usa el bot de Lilibot: la tienda está en Caracas (Distrito Capital) y reparte con delivery
// propio en la zona céntrica, tiene un reparto programado a La Guaira y manda todo lo demás por Zoom (o MRW) con pago por adelantado. Lógica pura, con su prueba: decide la zona de una dirección sin gastar IA.
//
// Cómo se guardan en el sistema (provisional, se ajusta con las etiquetas reales del historial de la tienda):
//   · «ciudad»     = entrega rápida con delivery propio en Caracas (24 a 48 horas; paga al recibir o por adelantado).
//   · «interior»   = La Guaira (delivery propio programado: se espera juntar 5 pedidos; el envío de $5 se paga por adelantado).
//   · «adelantado» = Zoom o MRW (resto del país y zonas de Miranda y La Guaira que van por Zoom): siempre pago por adelantado, y se piden la oficina más cercana y la cédula.

import { coincidencias, normalizarTexto, type ReglaZona, type Zona } from "./zonas";

/** Las palabras del «atajo de entrega rápida»: solo valen en Caracas y el Distrito Capital. */
export const PALABRAS_ENTREGA_RAPIDA = [
  "Chacao", "Chacaíto", "El Rosal", "Altamira", "Los Palos Grandes", "La Castellana", "Bello Campo", "Las Mercedes", "Chuao", "Prados del Este", "Alto Prado", "Manzanares", "Baruta", "La Trinidad",
  "El Placer", "El Hatillo", "Hatillo", "La Lagunita", "Lomas de la Lagunita", "La Boyera", "Los Samanes", "Santa Paula", "San Román", "Santa Rosa de Lima", "Santa Fe", "Santa Sofía", "Caurimare",
  "La Urbina", "Palo Verde", "Lomas del Ávila", "Terrazas del Ávila", "El Marqués", "Boleíta", "Los Ruices", "Los Cortijos", "La California", "Unicentro", "Macaracuay", "Horizonte", "Santa Eduvigis",
  "Los Dos Caminos", "Sebucán", "Los Chorros", "Montecristo", "Campo Alegre", "Country Club", "La Florida", "La Campiña", "El Bosque", "Sabana Grande", "Plaza Venezuela", "San Bernardino", "La Candelaria",
  "Parque Carabobo", "Bellas Artes", "Centro Histórico", "Capitolio", "La Hoyada", "Quinta Crespo", "San Juan", "San Martín", "El Paraíso", "Montalbán", "La Vega", "Vista Alegre", "Caricuao", "Ruiz Pineda",
  "Adjuntas", "Antímano", "La Yaguara", "El Algodonal", "San José de Cotiza", "La Pastora", "Puerta Caracas", "El Valle", "Los Jardines", "Coche", "La Rinconada", "Fuerte Tiuna", "Santa Rosalía", "El Cementerio",
  "Prado de María", "Los Rosales", "Avenida Victoria", "Las Acacias", "Los Chaguaramos", "Santa Mónica", "Bello Monte", "Avenida Sucre", "Catia", "Pérez Bonalde", "Plaza Sucre", "Propatria", "El Cuartel",
  "Casalta", "Gramoven", "Lomas de Urdaneta", "Artigas", "Los Magallanes de Catia", "San José",
];

/** Estas zonas van SIEMPRE por Zoom, aunque el cliente escriba Caracas, Distrito Capital o Miranda. */
export const PALABRAS_ZOOM_ESPECIAL = [
  "Los Teques", "Carrizal", "San Antonio de los Altos", "Los Salias", "Valles del Tuy", "Charallave", "Ocumare del Tuy", "Cúa",
  "Santa Teresa", "Guarenas", "Guatire", "Barlovento", "Higuerote", "Río Chico",
];

/**
 * La Guaira (antes Vargas): reparto propio programado. Maiquetía, Catia La Mar, Caraballeda y Macuto se sumaron el 29 dic 2026: el prompt del bot las mandaba por Zoom, pero en el historial de la tienda sus pedidos salieron
 * con la etiqueta de La Guaira (Catia La Mar 8 de 9 con etiqueta, Caraballeda 6 de 8, Maiquetía 6 de 7). «Catia» sola sigue siendo un sector de Caracas.
 */
export const PALABRAS_LA_GUAIRA = ["Vargas", "La Guaira", "Maiquetía", "Catia La Mar", "Caraballeda", "Macuto"];

/** Caracas, el Distrito Capital y los municipios cercanos de Miranda: entrega rápida cuando no se menciona una zona especial de Zoom. */
export const PALABRAS_CARACAS = ["Caracas", "Distrito Capital", "Miranda", "Hatillo", "El Hatillo"];

/** El resto de los estados: todo va por Zoom. */
export const ESTADOS_ZOOM = [
  "Amazonas", "Anzoátegui", "Apure", "Aragua", "Barinas", "Bolívar", "Carabobo", "Cojedes", "Delta Amacuro", "Falcón", "Guárico", "Lara", "Mérida", "Monagas", "Nueva Esparta", "Portuguesa", "Sucre",
  "Táchira", "Trujillo", "Yaracuy", "Zulia",
];

export type ZonaVenezuela = "rapida" | "la_guaira" | "zoom";

/** La zona que se guarda para cada una (ver la nota de arriba). */
export const ZONA_GUARDADA: Record<ZonaVenezuela, Zona> = { rapida: "ciudad", la_guaira: "interior", zoom: "adelantado" };

const aReglas = (grupo: string, palabras: string[], resultado: Zona): ReglaZona[] =>
  palabras.map((texto) => ({ id: `ve:${grupo}:${normalizarTexto(texto)}`, texto, clave: normalizarTexto(texto), resultado }));

const REGLAS_RAPIDA = aReglas("rapida", PALABRAS_ENTREGA_RAPIDA, ZONA_GUARDADA.rapida);
const REGLAS_ZOOM_ESPECIAL = aReglas("zoom-especial", PALABRAS_ZOOM_ESPECIAL, ZONA_GUARDADA.zoom);
const REGLAS_LA_GUAIRA = aReglas("la-guaira", PALABRAS_LA_GUAIRA, ZONA_GUARDADA.la_guaira);
const REGLAS_CARACAS = aReglas("caracas", PALABRAS_CARACAS, ZONA_GUARDADA.rapida);
const REGLAS_ESTADOS = aReglas("estado", ESTADOS_ZOOM, ZONA_GUARDADA.zoom);

/** «Av. Francisco de Miranda» es una calle (hay una en casi todas las ciudades), no el estado Miranda. */
const CALLES_QUE_CONFUNDEN = ["francisco de miranda", "general miranda"];

export interface ResultadoVenezuela {
  zona: ZonaVenezuela | null;
  /** Las palabras de la dirección que decidieron. */
  palabras: string[];
  /** Por qué, en una frase. */
  motivo: string;
}

const unicas = (r: ReglaZona[]) => [...new Set(r.map((x) => x.texto))];

/** El texto sin las frases que ya se reconocieron (para no tomar «Avenida Sucre» de Catia como el estado Sucre). */
function sinFrases(texto: string, reglas: ReglaZona[]): string {
  let t = ` ${normalizarTexto(texto)} `;
  for (const r of [...reglas].sort((a, b) => b.clave.length - a.clave.length)) t = t.split(` ${r.clave} `).join("  ");
  return t;
}

/**
 * La zona de una dirección de Venezuela, en el orden del prompt de la tienda: (0) zonas especiales de Zoom; (1) La Guaira; (2) las palabras de entrega rápida, solo si no se nombra otro estado; (3) Caracas, Distrito
 * Capital, Miranda o El Hatillo; (4) cualquier otro estado: Zoom. Sin ninguna, no se puede decidir (null) y hay que pedir ciudad, estado, dirección completa y una referencia.
 */
export function clasificarVenezuela(direccion: string | null | undefined, ciudad: string | null | undefined): ResultadoVenezuela {
  const crudo = `${direccion ?? ""} ${ciudad ?? ""}`;
  const texto = sinFrases(crudo, CALLES_QUE_CONFUNDEN.map((c) => ({ id: c, texto: c, clave: c, resultado: "ciudad" as Zona })));

  const zoom = coincidencias(texto, REGLAS_ZOOM_ESPECIAL);
  if (zoom.length) return { zona: "zoom", palabras: unicas(zoom), motivo: `Zona que va por Zoom aunque diga Caracas o Miranda: ${unicas(zoom).join(", ")}.` };

  const guaira = coincidencias(texto, REGLAS_LA_GUAIRA);
  if (guaira.length) return { zona: "la_guaira", palabras: unicas(guaira), motivo: `La Guaira (reparto propio programado): ${unicas(guaira).join(", ")}.` };

  const rapidas = coincidencias(texto, REGLAS_RAPIDA);
  const caracas = coincidencias(texto, REGLAS_CARACAS);
  const estados = coincidencias(sinFrases(texto, rapidas), REGLAS_ESTADOS);

  if (caracas.length) return { zona: "rapida", palabras: unicas(caracas), motivo: `Caracas o Distrito Capital (entrega rápida): ${unicas(caracas).join(", ")}.` };
  if (rapidas.length && !estados.length) return { zona: "rapida", palabras: unicas(rapidas), motivo: `Zona de entrega rápida de Caracas: ${unicas(rapidas).join(", ")}.` };
  if (estados.length) return { zona: "zoom", palabras: unicas(estados), motivo: `Fuera de Caracas (${unicas(estados).join(", ")}): va por Zoom.` };
  return { zona: null, palabras: [], motivo: "No se reconoce el estado ni la zona: hay que pedir ciudad, estado, dirección completa y un punto de referencia." };
}

/** La decisión como palabras de zona del sistema (con el id y la zona guardada), para sumarlas a las que agregó el equipo. */
export function reglasDeVenezuela(direccion: string | null | undefined, ciudad: string | null | undefined): ReglaZona[] {
  const r = clasificarVenezuela(direccion, ciudad);
  if (!r.zona) return [];
  const resultado = ZONA_GUARDADA[r.zona];
  return r.palabras.map((texto) => ({ id: `ve:decision:${normalizarTexto(texto)}`, texto, clave: normalizarTexto(texto), resultado }));
}

/** Lo que se le pide al cliente de cada zona (la oficina de Zoom y la cédula solo van por Zoom). */
export function datosQuePideVenezuela(zona: ZonaVenezuela): string[] {
  return zona === "zoom" ? ["la oficina Zoom más cercana", "tu número de cédula"] : [];
}

/** El mensaje de confirmación de una entrega por Zoom (el mismo texto del bot). `ubicacion`: ciudad y estado. */
export function mensajeZoomVenezuela(nombre: string, ubicacion: string): string {
  return [
    `¡🎉 ${nombre}, gracias por confirmar tu pedido!`,
    "",
    "Tu dirección corresponde a una entrega por Zoom.",
    "",
    `📍 Zona: ${ubicacion}`,
    "",
    "⏱️ Tiempo estimado:",
    "3 días hábiles luego de generar la guía",
    "",
    "💳 Métodos de pago:",
    "- Transferencia",
    "- Pago móvil",
    "- Binance",
    "",
    "⚠️ El pago debe realizarse por adelantado.",
    "",
    "Para completar la entrega por favor envíanos:",
    "",
    "1. La oficina Zoom más cercana",
    "2. Tu número de cédula",
    "",
    "Una vez confirmado el pago y los datos procederemos a generar la guía 👍🏼",
  ].join("\n");
}

/** El mensaje de confirmación de una entrega en La Guaira (el mismo texto del bot). */
export function mensajeLaGuairaVenezuela(nombre: string, ubicacion: string): string {
  return [
    `¡🎉 ${nombre}, gracias por confirmar tu pedido!`,
    "",
    "Tu dirección corresponde a La Guaira.",
    "",
    `📍 Zona: ${ubicacion}`,
    "⏱️ Tiempo estimado de entrega: indefinido",
    "",
    "Para esta zona esperamos tener al menos 5 pedidos con dirección en La Guaira para proceder con el despacho.",
    "",
    "Te notificaremos con un día de antelación para coordinar la entrega.",
    "",
    "💳 Métodos de pago:",
    "Pago móvil, efectivo o transferencia.",
    "",
    "Puedes pagar el producto al recibir o por adelantado.",
    "",
    "Importante: el envío tiene un costo extra de 5$ y ese monto debe pagarse por adelantado.",
  ].join("\n");
}

/** La geografía y las reglas de entrega de Venezuela como texto para el pedido a la IA. */
export function geografiaDeVenezuela(): string {
  return [
    "REGLAS DE ENTREGA DE VENEZUELA (de la tienda Oferta VE; las palabras de zona del equipo mandan sobre esto). La tienda está en Caracas (Distrito Capital). En el sistema las zonas se guardan así: «ciudad» = entrega rápida en Caracas con delivery propio; «interior» = La Guaira (delivery propio programado); «adelantado» = Zoom o MRW (pago siempre por adelantado).",
    "- ORDEN PARA DECIDIR: (0) si sale una zona especial de Zoom, es «adelantado» aunque el cliente diga Caracas, Distrito Capital o Miranda; (1) si sale Vargas o La Guaira, es «interior»; (2) si sale una palabra del atajo de entrega rápida y la dirección no nombra otro estado, es «ciudad»; (3) Caracas, Distrito Capital, Miranda o El Hatillo es «ciudad»; (4) cualquier otro estado es «adelantado»; (5) si no se puede ubicar, responde «no_se» y pide ciudad, estado, dirección completa y un punto de referencia.",
    `- ZONAS ESPECIALES DE ZOOM (siempre «adelantado»): ${PALABRAS_ZOOM_ESPECIAL.join(", ")}.`,
    `- ESTADOS QUE VAN POR ZOOM («adelantado»): ${ESTADOS_ZOOM.join(", ")}.`,
    `- LA GUAIRA («interior»): ${PALABRAS_LA_GUAIRA.join(", ")}. Entrega indefinida: se espera juntar al menos 5 pedidos de La Guaira, se avisa con un día de antelación. Paga al recibir o por adelantado, y el envío cuesta 5$ que se pagan por adelantado.`,
    `- ENTREGA RÁPIDA EN CARACAS («ciudad», solo en Caracas y Distrito Capital; 24 a 48 horas; paga al recibir o por adelantado con pago móvil, efectivo o transferencia): ${PALABRAS_ENTREGA_RAPIDA.join(", ")}.`,
    "- Si piden recibir por MRW: se puede enviar a su oficina MRW más cercana, pero el envío cuesta 4$ y se paga por adelantado junto con el producto; también es «adelantado».",
    "- «Avenida Francisco de Miranda» es una calle, no el estado Miranda. «Avenida Sucre», «Plaza Sucre» y San Juan, San Martín o San José de Caracas son de Caracas aunque Sucre y San Juan también sean nombres de otros lugares: mira el estado.",
    "- Una dirección completa lleva un sector, urbanización, parroquia o municipio y una seña concreta (calle, edificio, quinta, local o punto de referencia): el repartidor coordina por teléfono, así que no pidas número de casa ni una segunda referencia si ya trae sector y una seña. Es incompleta si dice solo la ciudad o el estado, solo un número, o un lugar tan general que no se puede ubicar. En Zoom, además, la oficina Zoom más cercana y la cédula.",
  ].join("\n");
}
