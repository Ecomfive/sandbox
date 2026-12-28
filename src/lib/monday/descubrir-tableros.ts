// Monday › los tableros de repartidores nuevos se descubren solos (28 dic 2026, pedido de Jhokser: el pedido #45969 de Nuvo estaba ENTREGADO en el tablero de JONATHAN JIMENEZ y el
// sistema no tenía ninguna fila suya, porque los tableros de cada repartidor se escribían a mano en la migración 0282 y el de un repartidor nuevo nunca se agregó). Aquí está lo puro (con
// prueba): leer los espacios de trabajo y los tableros de Monday, y elegir cuáles son de un repartidor nuevo. Lo que toca la red y la base está en `tableros-extra.ts`.

type Obj = Record<string, unknown>;
const obj = (v: unknown): Obj => (v && typeof v === "object" && !Array.isArray(v) ? (v as Obj) : {});
const arr = (v: unknown): unknown[] => (Array.isArray(v) ? v : []);

/** En qué espacio de trabajo está cada tablero que ya se lee. */
export const CONSULTA_ESPACIOS = "query ($ids: [ID!]) { boards(ids: $ids) { id workspace { id name } } }";
/** Los tableros activos de unos espacios de trabajo, con sus columnas (de 100 en 100). */
export const CONSULTA_TABLEROS_DEL_ESPACIO = "query ($ws: [ID], $pagina: Int) { boards(workspace_ids: $ws, state: active, limit: 100, page: $pagina) { id name type columns { id title type } } }";
/** Hasta cuántas páginas de 100 tableros se miran por espacio. */
export const PAGINAS_MAXIMAS = 5;
/** Cuántos tableros nuevos se agregan por vuelta (si aparecen más, entran en las siguientes). */
export const NUEVOS_POR_VUELTA = 3;

export interface TableroDeMonday {
  id: string;
  nombre: string;
  tipo: string;
  columnas: { id: string; titulo: string; tipo: string }[];
}

/** Los ids de los espacios de trabajo de esos tableros (sin repetir; un tablero del espacio principal no tiene espacio). */
export function espaciosDe(respuesta: unknown): string[] {
  const ids = new Set<string>();
  for (const b of arr(obj(obj(respuesta).data).boards)) {
    const id = obj(obj(b).workspace).id;
    if (id !== undefined && id !== null && /^\d{1,20}$/.test(String(id))) ids.add(String(id));
  }
  return [...ids];
}

/** Los tableros de una página de `CONSULTA_TABLEROS_DEL_ESPACIO`. */
export function tablerosDe(respuesta: unknown): TableroDeMonday[] {
  return arr(obj(obj(respuesta).data).boards).flatMap((raw) => {
    const b = obj(raw);
    if (!/^\d{1,20}$/.test(String(b.id ?? ""))) return [];
    return [
      {
        id: String(b.id),
        nombre: String(b.name ?? "").trim(),
        tipo: String(b.type ?? "board"),
        columnas: arr(b.columns)
          .map(obj)
          .filter((c) => typeof c.id === "string")
          .map((c) => ({ id: String(c.id), titulo: String(c.title ?? c.id), tipo: String(c.type ?? "") })),
      },
    ];
  });
}

/** Nombres que NO son de un repartidor: devoluciones, cambios, copias, plantillas, pruebas, archivos y los reportes consolidados. */
const NO_ES_DE_REPARTIDOR = /devoluc|cambio|reembols|retiro|prueba|test|plantilla|template|copia|copy|archiv|viejo|antiguo|\bold\b|consolid|resumen|reporte|subitems?\b|^subitems/i;

/** ¿El nombre del tablero puede ser el de un repartidor? */
export const puedeSerDeRepartidor = (nombre: string) => nombre.trim().length >= 3 && !NO_ES_DE_REPARTIDOR.test(nombre);

/**
 * Los tableros de repartidor que todavía no se leen: de tipo «tablero», con un nombre que no es de otra cosa y con las columnas del consolidado (casi todas las que el
 * consolidado tiene mapeadas: un tablero cualquiera con una columna «Estado» no entra). `mapear` es `mapeoPorTitulos` y devuelve las columnas que reconoce.
 */
export function nuevosDeRepartidor<M extends Record<string, unknown>>(
  tableros: TableroDeMonday[],
  conocidos: ReadonlySet<string>,
  camposDelConsolidado: number,
  mapear: (columnas: TableroDeMonday["columnas"]) => M | null,
  maximo = NUEVOS_POR_VUELTA,
): { tablero: TableroDeMonday; mapeo: M }[] {
  // Casi todas las columnas del consolidado, y nunca menos de 5 aunque el consolidado tenga pocas.
  const minimo = Math.max(5, Math.ceil(camposDelConsolidado * 0.75));
  const salida: { tablero: TableroDeMonday; mapeo: M }[] = [];
  const vistos = new Set<string>();
  for (const t of tableros) {
    if (salida.length >= maximo) break;
    if (conocidos.has(t.id) || vistos.has(t.id)) continue;
    vistos.add(t.id);
    if (t.tipo !== "board" || !puedeSerDeRepartidor(t.nombre)) continue;
    const mapeo = mapear(t.columnas);
    if (!mapeo || Object.keys(mapeo).length < minimo) continue;
    salida.push({ tablero: t, mapeo });
  }
  return salida;
}
