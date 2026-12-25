// Creación de ofertas › el costo en Alibaba y el precio que sale de él (25 dic 2026, pedido de Hernán: «el producto debes buscarlo en alibaba para evaluar el
// precio de ese producto en china, es un estimado, y sacar la oferta que no baja de 34.99»). La IA busca en internet anuncios del mismo producto y aquí se valida lo que
// contesta: solo enlaces de Alibaba o 1688, precios posibles y, si se sabe qué páginas consultó, si ese anuncio es una de ellas. Lógica pura, con prueba.

import { enviosPorVenta, impuestoDe, type CostosOperacion } from "@/lib/meta-ads/costos-operacion";
import { reglasIncumplidas } from "@/lib/meta-ads/rentabilidad";
import { extraerJson } from "@/lib/publicaciones/ia/openai";

/** Una oferta de test no se vende por menos de esto (Hernán, 25 dic 2026). Las reglas de las campañas ($22,99 y $29,99) no cambian. */
export const PRECIO_MINIMO_OFERTA = 34.99;
/** Los precios que usa el equipo, de menos a más. */
export const PRECIOS_DE_OFERTA = [34.99, 39.99, 49.99, 59.99, 69.99, 79.99, 89.99, 99.99, 119.99, 149.99] as const;
/** Con menos anuncios comprobados que estos, el costo se muestra como «por revisar». */
export const MIN_ANUNCIOS_CONFIABLE = 2;
const MAX_ANUNCIOS = 8;
const MAX_COSTO_USD = 500;

export interface AnuncioAlibaba {
  titulo: string;
  url: string;
  /** Precio de UNA unidad como se le vende al cliente (un frasco, una caja), en dólares. */
  precioMin: number;
  precioMax: number;
  /** El pedido mínimo, en unidades. */
  minimo: number | null;
  /** La IA de verdad abrió o vio esa página en su búsqueda. */
  comprobado: boolean;
}

export interface CostoAlibaba {
  v: 1;
  /** El que se usa para la oferta: la mitad de los anuncios piden menos y la mitad más, contando el precio más alto de cada uno. */
  costo: number;
  costoMin: number;
  costoMax: number;
  confiable: boolean;
  anuncios: AnuncioAlibaba[];
  nota: string | null;
  buscadoEn: string;
  buscadoPor: string | null;
  /** El precio que sale de ese costo; null si ninguno cumple las reglas. Sin la llave, un costo guardado a medias. */
  sugerido?: PrecioSugerido | null;
}

/** El pedido a la IA. La marca no importa: el proveedor consigue el mismo producto con otra (Hernán, 24 dic 2026). */
export function pedidoCostoAlibaba(d: { nombre: string; categoria: string | null; notas: string | null }): { instrucciones: string; texto: string } {
  return {
    instrucciones: [
      "Eres comprador de productos en China para una tienda de Panamá. Buscas en Alibaba (alibaba.com) y en 1688 (1688.com) cuánto cuesta un producto al por mayor.",
      "Haz varias búsquedas en inglés con lo que ES el producto (tipo, ingrediente principal, presentación y cantidad), no con su marca: en Alibaba lo fabrican con otras marcas o con marca propia. Mira también la foto adjunta si la hay.",
      "Usa solo anuncios del mismo tipo de producto, con la misma presentación y una cantidad parecida (un frasco de 90 cápsulas no se compara con uno de 30 ni con el polvo a granel).",
      "Da el precio de UNA unidad como la recibe el cliente final (un frasco, una caja, una pieza). Si el anuncio cobra por kilo, por mil cápsulas o por lote y no se puede pasar a una unidad con lo que dice, no lo uses.",
      "precio_min y precio_max son el rango que muestra el anuncio, en dólares. Si está en yuanes, pásalo a dólares.",
      "No inventes anuncios, enlaces ni precios: solo páginas que hayas visto en la búsqueda. Si no encuentras, deja la lista vacía.",
      'Responde SOLO con un JSON, sin texto antes ni después: {"anuncios":[{"titulo":"…","url":"https://…","precio_min":0.0,"precio_max":0.0,"pedido_minimo":100}],"nota":"una frase con lo que hay que revisar del costo"}. De 3 a 8 anuncios.',
    ].join("\n"),
    texto: [`Producto: ${d.nombre.slice(0, 160)}.`, d.categoria ? `Categoría: ${d.categoria.slice(0, 80)}.` : "", d.notas ? `Notas del equipo: ${d.notas.slice(0, 300)}` : ""].filter(Boolean).join("\n"),
  };
}

/** Un anuncio de Alibaba o 1688 por https; null si es otra página. */
function enlaceDeChina(u: unknown): URL | null {
  if (typeof u !== "string" || u.length > 1000) return null;
  try {
    const url = new URL(u.trim());
    return url.protocol === "https:" && !url.username && !url.port && /(^|\.)(alibaba|1688)\.com$/i.test(url.hostname) ? url : null;
  } catch {
    return null;
  }
}

/** La misma página sin importar el idioma del sitio ni lo que lleve detrás: el número del producto o, si no trae, su ruta. */
function claveDePagina(u: URL): string {
  const n = u.pathname.match(/(\d{8,})/)?.[1];
  return n ?? u.pathname.replace(/\/+$/, "").toLowerCase();
}

const precio = (v: unknown): number | null => {
  const n = typeof v === "number" ? v : typeof v === "string" ? Number(v.replace(/[^\d.,]/g, "").replace(",", ".")) : NaN;
  return Number.isFinite(n) && n > 0 && n <= MAX_COSTO_USD ? Math.round(n * 100) / 100 : null;
};
const texto = (v: unknown, max: number) => (typeof v === "string" ? v.replace(/\s+/g, " ").trim().slice(0, max) : "");

function mediana(ns: number[]): number {
  const o = [...ns].sort((a, b) => a - b);
  const m = Math.floor(o.length / 2);
  return Math.round((o.length % 2 ? o[m] : (o[m - 1] + o[m]) / 2) * 100) / 100;
}

/**
 * Lo que contestó la IA, ya revisado. `consultadas` son las páginas que vio al buscar (cuando la conexión las devuelve): con al menos un anuncio comprobado, los demás
 * no cuentan para el costo. Null si no hay ningún anuncio que sirva.
 */
export function leerCostoAlibaba(respuesta: string, consultadas: string[], cuando: { en: string; por: string | null }): CostoAlibaba | null {
  // Claude parte la respuesta en trozos cuando cita una página: los saltos de línea que quedan en medio se quitan.
  const json = (extraerJson(respuesta) ?? extraerJson(respuesta.replace(/\s*\n\s*/g, " "))) as { anuncios?: unknown; nota?: unknown } | null;
  if (!json || typeof json !== "object") return null;
  const vistas = new Set(consultadas.map(enlaceDeChina).filter((u): u is URL => !!u).map(claveDePagina));
  const anuncios = new Map<string, AnuncioAlibaba>();
  for (const x of Array.isArray(json.anuncios) ? json.anuncios : []) {
    if (!x || typeof x !== "object") continue;
    const o = x as Record<string, unknown>;
    const url = enlaceDeChina(o.url);
    const a = precio(o.precio_min) ?? precio(o.precio_max);
    const b = precio(o.precio_max) ?? a;
    if (!url || a === null || b === null) continue;
    const clave = claveDePagina(url);
    if (anuncios.has(clave)) continue;
    const minimo = Number(o.pedido_minimo);
    anuncios.set(clave, {
      titulo: texto(o.titulo, 140) || "Anuncio sin título",
      url: `https://${url.hostname}${url.pathname}`,
      precioMin: Math.min(a, b),
      precioMax: Math.max(a, b),
      minimo: Number.isInteger(minimo) && minimo > 0 && minimo < 1_000_000 ? minimo : null,
      comprobado: vistas.has(clave),
    });
    if (anuncios.size >= MAX_ANUNCIOS) break;
  }
  const todos = [...anuncios.values()];
  if (!todos.length) return null;
  const comprobados = todos.filter((a) => a.comprobado);
  const usados = comprobados.length ? comprobados : todos;
  return {
    v: 1,
    costo: mediana(usados.map((a) => a.precioMax)),
    costoMin: Math.min(...usados.map((a) => a.precioMin)),
    costoMax: Math.max(...usados.map((a) => a.precioMax)),
    confiable: comprobados.length >= MIN_ANUNCIOS_CONFIABLE,
    anuncios: todos.sort((x, y) => Number(y.comprobado) - Number(x.comprobado) || x.precioMax - y.precioMax),
    nota: texto(json.nota, 240) || null,
    buscadoEn: cuando.en,
    buscadoPor: cuando.por,
  };
}

/** Lo guardado en la base, o null si no tiene la forma conocida. */
export function costoGuardado(v: unknown): CostoAlibaba | null {
  const o = v as CostoAlibaba | null;
  return o && typeof o === "object" && o.v === 1 && typeof o.costo === "number" && Array.isArray(o.anuncios) ? o : null;
}

/** Con menos compras que estas, no se sabe cuánto encarece traer la mercancía. */
export const MIN_COMPRAS_FACTOR = 5;

/**
 * Cuántas veces el precio de compra cuesta el producto ya puesto en bodega (flete, aduana, financiamiento), con las compras de la hoja de Costos de producto que ya tienen esos
 * gastos cargados: la mitad salió más barata y la mitad más cara. Null con pocas.
 */
export function factorDeImportacion(lotes: { compra: number | null; puesto: number | null; /** Ya tiene cargado el flete, los impuestos o el costo final: con solo el financiamiento parecería que traerla casi no cuesta. */ conGastos: boolean }[]): number | null {
  const f = lotes.filter((l) => l.conGastos && (l.compra ?? 0) > 0 && (l.puesto ?? 0) > (l.compra ?? 0) * 1.005).map((l) => (l.puesto as number) / (l.compra as number));
  return f.length >= MIN_COMPRAS_FACTOR ? mediana(f) : null;
}

export interface PrecioSugerido {
  precio: number;
  /** El costo con el que se calculó: el de China por el factor de importación. */
  costoPuesto: number;
  /** Cuántas veces el precio de compra; null si no hay compras para saberlo (el costo va sin flete ni aduana). */
  factor: number | null;
  /** La tasa de entrega usada (0 a 1); null si no se conoce. */
  entrega: number | null;
  /** Lo que queda por venta entregada antes de pagar anuncios: precio − impuesto − producto − envíos − operativo. */
  quedaParaAnuncios: number;
}

/**
 * El precio más bajo de los que usa el equipo, desde $34,99, que cumple las reglas de producto que ya tiene el sistema (utilidad de $4 o más, margen de 15 % o más y que la
 * utilidad iguale lo que cuesta el producto). `entrega` es la tasa de entrega de los productos de su tipo (0 a 1); sin dato, 1. Null si ni el más alto alcanza.
 */
export function sugerirPrecio(costoChina: number, factor: number | null, costos: CostosOperacion, entrega: number | null, suplemento: boolean): PrecioSugerido | null {
  if (!(Number.isFinite(costoChina) && costoChina > 0)) return null;
  const costo = Math.round(costoChina * (factor ?? 1) * 100) / 100;
  const conocida = entrega !== null && entrega > 0 && entrega <= 1 ? entrega : null;
  const tasa = conocida ?? 1;
  for (const p of PRECIOS_DE_OFERTA) {
    const queda = p - impuestoDe(costos, p) - costo - enviosPorVenta(costos, tasa, { venta: p, producto: costo }) - costos.operativo;
    const paraAnuncios = Math.round(queda * 100) / 100;
    if (!reglasIncumplidas({ venta: p, producto: costo, paraAnuncios, suplemento }).length) return { precio: p, costoPuesto: costo, factor, entrega: conocida, quedaParaAnuncios: paraAnuncios };
  }
  return null;
}

/** Por qué no se puede guardar ese precio; null si se puede. Uno que ya estaba guardado más bajo se respeta mientras no se cambie. */
export function precioBajoElMinimo(nuevo: number | null, anterior: number | null = null): string | null {
  if (nuevo === null || nuevo >= PRECIO_MINIMO_OFERTA - 0.005 || nuevo === anterior) return null;
  return `Una oferta de test no baja de US$${PRECIO_MINIMO_OFERTA.toFixed(2)}.`;
}
