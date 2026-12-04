// Las plataformas de dropshipping con que trabaja el sistema y en qué países está cada una (3 nov 2026, pedido de Hernán): **Dropi** está en varios países; **Drop** y **Effi** son solo de Costa Rica.
// Todo lo que se agregue de Drop (módulos, datos, búsquedas) es de Costa Rica; con otro país elegido en la barra se avisa y se ofrece pasar a Costa Rica. Sin base ni React, con prueba
// (plataformas.test.ts).

export type PlataformaId = "dropi" | "drop" | "effi" | "dunamixfy" | "droplatam";

export interface Plataforma {
  id: PlataformaId;
  nombre: string;
  /** Códigos de los países donde existe; `null` = todos los del sistema. */
  paises: readonly string[] | null;
}

export const PLATAFORMAS: readonly Plataforma[] = [
  { id: "dropi", nombre: "Dropi", paises: null },
  { id: "drop", nombre: "Drop", paises: ["CR"] },
  { id: "effi", nombre: "Effi", paises: ["CR"] },
  // Dunamixfy (9 nov 2026, pedido de Hernán): dunamixfy.cr, donde ECOMFIVE es proveedor. Tiene sitios en otros países, pero allí solo vendemos en Costa Rica.
  { id: "dunamixfy", nombre: "Dunamixfy", paises: ["CR"] },
  // Droplatam (4 dic 2026, pedido de Hernán): mx.droplatam.com.br, la marca blanca de Dropi México, con otra cuenta de proveedor (ECOMFIVE). Solo México.
  { id: "droplatam", nombre: "Droplatam", paises: ["MX"] },
];

export const PLATAFORMA_POR_DEFECTO: PlataformaId = "dropi";

/** La cookie con la plataforma elegida (la de arriba a la derecha, junto al país): la comparten el selector de la barra y el de Análisis de competencia. */
export const PLATAFORMA_COOKIE = "plataforma_actual";

/** El código del único país de Drop. */
export const PAIS_DE_DROP = "CR";

export const plataformaDe = (id: PlataformaId): Plataforma => PLATAFORMAS.find((p) => p.id === id)!;

/** Un valor cualquiera (una cookie, un parámetro) como plataforma; si no es una conocida, la de por defecto. */
export function plataformaValida(valor: unknown): PlataformaId {
  return PLATAFORMAS.some((p) => p.id === valor) ? (valor as PlataformaId) : PLATAFORMA_POR_DEFECTO;
}

/** Si la plataforma existe en ese país. */
export function plataformaDisponible(id: PlataformaId, codigoPais: string): boolean {
  const p = plataformaDe(id);
  return p.paises === null || p.paises.includes(codigoPais);
}

/** Las plataformas que existen en un país. */
export const plataformasDePais = (codigoPais: string): Plataforma[] => PLATAFORMAS.filter((p) => plataformaDisponible(p.id, codigoPais));


/**
 * Gestión de IDs (6 nov 2026, pedido de Hernán): una sola entrada del menú y un selector arriba de cada gestión para pasar de una plataforma a otra. Cada plataforma sigue
 * siendo su propia ruta y su propio módulo de permisos; esto solo dice cuál es.
 */
export const GESTION_IDS: Record<PlataformaId, { ruta: string; modulo: string }> = {
  dropi: { ruta: "/publicaciones-dropi", modulo: "publicaciones-dropi" },
  drop: { ruta: "/publicaciones-drop", modulo: "publicaciones-drop" },
  effi: { ruta: "/publicaciones-effi", modulo: "publicaciones-effi" },
  dunamixfy: { ruta: "/publicaciones-dunamixfy", modulo: "publicaciones-dunamixfy" },
  droplatam: { ruta: "/publicaciones-droplatam", modulo: "publicaciones-droplatam" },
};

/** Las gestiones de IDs que una persona puede abrir en un país, en el orden de las plataformas (`modulos` null = todos los módulos). */
export function gestionesDePais(codigoPais: string, modulos: readonly string[] | null): Plataforma[] {
  return plataformasDePais(codigoPais).filter((p) => modulos === null || modulos.includes(GESTION_IDS[p.id].modulo));
}

/**
 * Ventas Proveeduría (7 nov 2026, pedido de Hernán): las ventas de todas las plataformas juntas («todas») o de una sola. Es un parámetro de la página (`?ver=`), no la plataforma de la barra
 * de arriba: la barra no tiene «todas». Drop, Effi y Dunamixfy suman sus ventas leídas (`plataforma_ventas_diarias`).
 */
export type VistaVentas = "todas" | PlataformaId;

/** La vista pedida en la dirección; si no existe o la plataforma no está en ese país, «todas». */
export function vistaVentasValida(valor: unknown, codigoPais: string): VistaVentas {
  const id = PLATAFORMAS.find((p) => p.id === valor)?.id;
  return id && plataformaDisponible(id, codigoPais) ? id : "todas";
}
