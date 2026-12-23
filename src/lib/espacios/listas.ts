// Las listas que el programa trae escritas para el Espacio 1 (sus tiendas y sus repartidores, copiadas de Monday). En otro espacio salen de lo que ESE espacio tiene cargado.
// Lógica pura: sirve en el servidor y en el navegador (`useListasEspacio`).

export interface ListasEspacio {
  /** Es el Espacio 1 (o los espacios están apagados): valen las listas de siempre. */
  principal: boolean;
  /** Las tiendas de este espacio, en mayúsculas como en los tableros. Vacía en el principal. */
  tiendas: string[];
  /** Los repartidores de este espacio. Vacía en el principal. */
  repartidores: string[];
}

export const LISTAS_PRINCIPAL: ListasEspacio = { principal: true, tiendas: [], repartidores: [] };

/** El nombre como va en los tableros: mayúsculas y sin espacios de más. */
export const nombreDeLista = (v: unknown): string => String(v ?? "").replace(/\s+/g, " ").trim().toUpperCase().slice(0, 80);

/** Nombres sin repetir ni vacíos, en orden alfabético. */
export const listaDeNombres = (valores: readonly unknown[]): string[] => [...new Set(valores.map(nombreDeLista).filter(Boolean))].sort((a, b) => a.localeCompare(b, "es"));

const COLORES = ["#4eccc6", "#784bd1", "#fdab3d", "#579bfc", "#00c875", "#ff6d3b", "#037f4c", "#a25ddc"];

/** Las opciones de color de una lista propia. */
export const opcionesPropias = (nombres: readonly string[]): { nombre: string; color: string }[] => nombres.map((nombre, i) => ({ nombre, color: COLORES[i % COLORES.length] }));
