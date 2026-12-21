import type { PlataformaId } from "@/lib/plataformas";

/**
 * «Por publicar» de Gestión de IDs (21 dic 2026, pedido de Alcides: «¿qué productos no tengo publicados en una plataforma, en un país?»). Para la plataforma
 * y el país elegidos, los productos activos de Producto que no tienen ahí una publicación activa, con lo que ayuda a decidir cuál va primero: si ya está en
 * otra plataforma del mismo país, si hay stock en sus bodegas y si se compró para ese país. Lógica pura (con prueba); la carga va en `por-publicar-datos.ts`.
 */

/** Un producto de Producto (las variantes cuentan para su principal). */
export interface ProductoBase {
  id: string;
  padreId: string | null;
  clase: string;
  tipo: string;
  codigo: string;
  nombre: string;
  numero: number | null;
  barras: string | null;
  foto: string | null;
}

/** Una publicación del país en cualquiera de sus plataformas, ya resumida. */
export interface PublicacionBase {
  skuId: string;
  plataforma: PlataformaId;
  /** El ID que se ve en la plataforma («12090», «ID-ONWAG», «#837»). */
  id: string;
  activa: boolean;
  /** Un borrador de Dropi («Sin publicar»): existe en el sistema y todavía no en Dropi. */
  borrador?: boolean;
  stock: number | null;
}

export interface StockBase {
  skuId: string;
  bodega: string;
  unidades: number;
}

export interface CompraBase {
  skuId: string;
  unidades: number;
  /** Ya llegó (etapa completada): las demás siguen abiertas. */
  llego: boolean;
}

/** Por qué conviene publicarlo: lo dice la fila y lo filtra el tablero. */
export type Senal = "otra_plataforma" | "stock" | "comprado";

/** Cómo está el producto en la plataforma elegida: nunca tuvo publicación, la tuvo y está archivada o inactiva, o es un borrador del sistema. */
export type EstadoAqui = "nunca" | "inactiva" | "borrador";

export const ETIQUETA_ESTADO_AQUI: Record<EstadoAqui, string> = { nunca: "Nunca publicado", inactiva: "Archivado o inactivo", borrador: "Borrador sin publicar" };

export const ETIQUETA_SENAL: Record<Senal | "ninguna", string> = {
  otra_plataforma: "Ya está en otra plataforma del país",
  stock: "Tiene stock en el país",
  comprado: "Comprado para el país",
  ninguna: "Nada en el país todavía",
};

export interface FilaPorPublicar {
  id: string;
  codigo: string;
  nombre: string;
  numero: number | null;
  barras: string | null;
  foto: string | null;
  tipo: string;
  estadoAqui: EstadoAqui;
  /** Los IDs que tuvo en esta plataforma (archivados o inactivos). */
  idsAqui: string[];
  /** Dónde sí está activo en el país, con su ID y su stock si se sabe. */
  otras: { plataforma: PlataformaId; id: string; stock: number | null }[];
  stockPais: number;
  bodegas: { nombre: string; unidades: number }[];
  comprado: number;
  enCompraAbierta: number;
  senales: Senal[];
}

/** Solo los productos activos (la clase «fisico», que se ve «Activo»): un test, un inactivo o un descontinuado no se publica. */
export const CLASE_ACTIVA = "fisico";

/**
 * Arma la lista de la plataforma `plataforma`: un producto principal activo, no descontinuado en el país, sin una publicación activa ahí. Lo de una
 * variante (publicación, stock, compra) cuenta para su principal. Primero lo que tiene más señales, luego más stock y luego lo más nuevo.
 */
export function armarPorPublicar(
  plataforma: PlataformaId,
  productos: readonly ProductoBase[],
  datos: { publicaciones: readonly PublicacionBase[]; stock: readonly StockBase[]; compras: readonly CompraBase[]; descontinuados: ReadonlySet<string> },
): FilaPorPublicar[] {
  const padreDe = new Map(productos.map((p) => [p.id, p.padreId ?? p.id]));
  const raiz = (id: string) => padreDe.get(id) ?? id;

  const pubs = new Map<string, PublicacionBase[]>();
  for (const p of datos.publicaciones) {
    const id = raiz(p.skuId);
    pubs.set(id, [...(pubs.get(id) ?? []), p]);
  }
  const bodegas = new Map<string, Map<string, number>>();
  for (const s of datos.stock) {
    if (!(s.unidades > 0)) continue;
    const id = raiz(s.skuId);
    const m = bodegas.get(id) ?? new Map<string, number>();
    m.set(s.bodega, (m.get(s.bodega) ?? 0) + s.unidades);
    bodegas.set(id, m);
  }
  const compras = new Map<string, { total: number; abiertas: number }>();
  for (const c of datos.compras) {
    if (!(c.unidades > 0)) continue;
    const id = raiz(c.skuId);
    const t = compras.get(id) ?? { total: 0, abiertas: 0 };
    t.total += c.unidades;
    if (!c.llego) t.abiertas += c.unidades;
    compras.set(id, t);
  }

  const filas: FilaPorPublicar[] = [];
  for (const p of productos) {
    if (p.padreId || p.clase !== CLASE_ACTIVA || datos.descontinuados.has(p.id)) continue;
    const suyas = pubs.get(p.id) ?? [];
    const aqui = suyas.filter((x) => x.plataforma === plataforma);
    if (aqui.some((x) => x.activa)) continue;
    const otras: FilaPorPublicar["otras"] = [];
    for (const x of suyas) {
      if (x.plataforma === plataforma || !x.activa || otras.some((o) => o.plataforma === x.plataforma && o.id === x.id)) continue;
      otras.push({ plataforma: x.plataforma, id: x.id, stock: x.stock });
    }
    const enBodegas = [...(bodegas.get(p.id) ?? new Map<string, number>())].map(([nombre, unidades]) => ({ nombre, unidades })).sort((a, b) => b.unidades - a.unidades);
    const stockPais = enBodegas.reduce((t, b) => t + b.unidades, 0);
    const compra = compras.get(p.id) ?? { total: 0, abiertas: 0 };
    const senales: Senal[] = [];
    if (otras.length) senales.push("otra_plataforma");
    if (stockPais > 0) senales.push("stock");
    if (compra.total > 0) senales.push("comprado");
    filas.push({
      id: p.id,
      codigo: p.codigo,
      nombre: p.nombre,
      numero: p.numero,
      barras: p.barras,
      foto: p.foto,
      tipo: p.tipo,
      estadoAqui: aqui.some((x) => x.borrador) ? "borrador" : aqui.length ? "inactiva" : "nunca",
      idsAqui: [...new Set(aqui.filter((x) => !x.borrador).map((x) => x.id))],
      otras,
      stockPais,
      bodegas: enBodegas,
      comprado: compra.total,
      enCompraAbierta: compra.abiertas,
      senales,
    });
  }
  return filas.sort((a, b) => b.senales.length - a.senales.length || b.otras.length - a.otras.length || b.stockPais - a.stockPais || (b.numero ?? 0) - (a.numero ?? 0));
}

/** Los valores del filtro «Por qué publicarlo»: sus señales o, sin ninguna, «ninguna». */
export const valoresSenal = (f: Pick<FilaPorPublicar, "senales">): string[] => (f.senales.length ? [...f.senales] : ["ninguna"]);
