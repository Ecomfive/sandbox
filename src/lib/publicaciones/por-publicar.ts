import type { PlataformaId } from "@/lib/plataformas";

/**
 * «Por publicar» de Gestión de IDs (21 dic 2026, pedido de Alcides: «¿qué productos no tengo publicados en una plataforma, en un país?»). Para la plataforma
 * y el país elegidos, los productos activos de Producto que no tienen ahí una publicación activa **y ya tienen stock en el país**: en sus bodegas o en otra
 * plataforma del país (21 dic 2026, Alcides: «no podemos publicar algo que no tiene stock»; lo comprado o en camino no cuenta). Lógica pura (con prueba);
 * la carga va en `por-publicar-datos.ts`.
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
  /** Categoría de Producto (taxonomía de Shopify); «os-…» = Artículos de oficina. */
  categoria?: string | null;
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

/** Por qué conviene publicarlo: lo dice la fila y lo filtra el tablero. */
export type Senal = "otra_plataforma" | "stock";

/** Cómo está el producto en la plataforma elegida: nunca tuvo publicación, la tuvo y está archivada o inactiva, o es un borrador del sistema. */
export type EstadoAqui = "nunca" | "inactiva" | "borrador";

export const ETIQUETA_ESTADO_AQUI: Record<EstadoAqui, string> = { nunca: "Nunca publicado", inactiva: "Archivado o inactivo", borrador: "Borrador sin publicar" };

export const ETIQUETA_SENAL: Record<Senal, string> = {
  otra_plataforma: "Con stock en otra plataforma del país",
  stock: "Con stock en las bodegas del país",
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
  /** Dónde sí está activo en el país, con su ID y su stock si se sabe (también los que no tienen stock, para que se vea). */
  otras: { plataforma: PlataformaId; id: string; stock: number | null }[];
  stockPais: number;
  bodegas: { nombre: string; unidades: number }[];
  senales: Senal[];
  /** Si alguien lo puso «En espera» para esta plataforma (o para todas las del país): no sale en la lista principal. */
  espera: EsperaVista | null;
}

/** Un producto puesto «En espera» en el país (21 dic 2026, pedido de Alcides): `plataforma` null = en todas las plataformas del país. */
export interface EsperaBase {
  id: string;
  skuId: string;
  plataforma: PlataformaId | null;
  motivo: string;
  hasta: string | null;
  quien: string;
  desde: string;
}

export interface EsperaVista {
  id: string;
  motivo: string;
  hasta: string | null;
  quien: string;
  desde: string;
  todas: boolean;
}

/** Una espera cuenta mientras no tenga fecha o su fecha («hasta») no haya llegado (`hoy` en AAAA-MM-DD, hora de Panamá). */
export const esperaVigente = (e: Pick<EsperaBase, "hasta">, hoy: string): boolean => !e.hasta || e.hasta > hoy;

/** Lo que se pide al poner un producto en espera, ya revisado. */
export function revisarEspera(entrada: { motivo?: unknown; hasta?: unknown; todas?: unknown }, hoy: string): { motivo: string; hasta: string | null; todas: boolean } | { error: string } {
  const motivo = typeof entrada.motivo === "string" ? entrada.motivo.trim().replace(/\s+/g, " ") : "";
  if (!motivo) return { error: "Escribe por qué queda en espera." };
  if (motivo.length > 300) return { error: "El motivo es muy largo (300 letras como máximo)." };
  const hastaTexto = typeof entrada.hasta === "string" ? entrada.hasta.trim() : "";
  if (hastaTexto && (!/^\d{4}-\d{2}-\d{2}$/.test(hastaTexto) || Number.isNaN(Date.parse(`${hastaTexto}T12:00:00Z`)))) return { error: "La fecha no es válida." };
  if (hastaTexto && hastaTexto <= hoy) return { error: "La fecha tiene que ser después de hoy." };
  return { motivo, hasta: hastaTexto || null, todas: entrada.todas === true || entrada.todas === "true" || entrada.todas === "on" };
}

/** Solo los productos activos (la clase «fisico», que se ve «Activo»): un test, un inactivo o un descontinuado no se publica. */
export const CLASE_ACTIVA = "fisico";

/**
 * Los insumos (bolsas, rollos de impresora…) no se venden: en Producto llevan la categoría «Artículos de oficina» (`os` y sus hijas) y no salen en
 * «Por publicar» (21 dic 2026, pedido de Alcides). Un insumo nuevo solo necesita esa categoría en su ficha.
 */
export const esArticuloDeOficina = (categoria: string | null | undefined): boolean => !!categoria && (categoria === "os" || categoria.startsWith("os-"));

/**
 * Arma la lista de la plataforma `plataforma`: un producto principal activo, no descontinuado en el país, sin una publicación activa ahí y con stock
 * en las bodegas del país o en otra plataforma del país. Lo de una variante (publicación, stock) cuenta para su principal. Primero lo que tiene más
 * stock en total y luego lo más nuevo.
 */
export function armarPorPublicar(
  plataforma: PlataformaId,
  productos: readonly ProductoBase[],
  datos: { publicaciones: readonly PublicacionBase[]; stock: readonly StockBase[]; descontinuados: ReadonlySet<string>; esperas?: readonly EsperaBase[]; hoy?: string },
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

  const esperas = new Map<string, EsperaBase>();
  for (const e of datos.esperas ?? []) {
    if ((e.plataforma !== null && e.plataforma !== plataforma) || !esperaVigente(e, datos.hoy ?? "")) continue;
    const id = raiz(e.skuId);
    const ya = esperas.get(id);
    // La de esta plataforma manda sobre la de «todas»; entre iguales, la más nueva.
    if (!ya || (ya.plataforma === null && e.plataforma !== null) || ((ya.plataforma === null) === (e.plataforma === null) && e.desde > ya.desde)) esperas.set(id, e);
  }

  const filas: FilaPorPublicar[] = [];
  for (const p of productos) {
    if (p.padreId || p.clase !== CLASE_ACTIVA || esArticuloDeOficina(p.categoria) || datos.descontinuados.has(p.id)) continue;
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
    const enOtras = otras.reduce((t, o) => t + Math.max(0, o.stock ?? 0), 0);
    if (stockPais <= 0 && enOtras <= 0) continue;
    const senales: Senal[] = [];
    if (enOtras > 0) senales.push("otra_plataforma");
    if (stockPais > 0) senales.push("stock");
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
      espera: (() => {
        const e = esperas.get(p.id);
        return e ? { id: e.id, motivo: e.motivo, hasta: e.hasta, quien: e.quien, desde: e.desde, todas: e.plataforma === null } : null;
      })(),
      senales,
    });
  }
  return filas.sort((a, b) => stockTotal(b) - stockTotal(a) || (b.numero ?? 0) - (a.numero ?? 0));
}

/** Los valores del filtro «Dónde hay stock». */
export const valoresSenal = (f: Pick<FilaPorPublicar, "senales">): string[] => [...f.senales];

/** Las unidades que hay en el país: las de sus bodegas más las de las otras plataformas del país. */
export const stockTotal = (f: Pick<FilaPorPublicar, "stockPais" | "otras">): number => f.stockPais + f.otras.reduce((t, o) => t + Math.max(0, o.stock ?? 0), 0);
