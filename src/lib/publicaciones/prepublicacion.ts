// Prepublicación (30 dic 2026, pedido de Hernán): lo que viene en camino o acaba de llegar de Compras y todavía no está publicado en la plataforma del país. Gestión de IDs es lo ya
// publicado. Aquí van las reglas, sin base ni React: qué compras entran por su destino, el costo, el precio sugerido, en qué estado está y qué le falta para publicarse.

import type { PlataformaId } from "@/lib/plataformas";
import { calcularMargen, precioParaMargen, type ResultadoCalculo } from "./calculadora";
import { MAX_NOMBRE_CREAR, MIN_DESCRIPCION_CREAR, MIN_FOTOS_CREAR, textoPlanoDropi } from "./crear-dropi";
import { descripcionAHtml } from "./descripcion-dropi";

/** Los países con prepublicación: donde ECOMFIVE compra para vender en plataformas. */
export const PAISES_PREPUBLICACION: readonly string[] = ["PA", "CR", "MX"];

/** «Costo de mercancía» = costo real + 20 % de gasto financiero, siempre, aunque la compra no haya tenido financiamiento (pedido de Hernán). */
export const RECARGO_FINANCIERO = 0.2;
/** El margen que se sugiere para un producto sin competencia (la regla es de 50 a 70 % o más). */
export const MARGEN_SIN_COMPETENCIA = 0.6;
/** Cuántos días sigue aquí una compra completada que nadie publicó; después, lo que tenga stock sale en «Por publicar» de Gestión de IDs. */
export const DIAS_EN_BODEGA = 45;
/** Cuántos días se ve un producto ya publicado, con el botón «Publicados». */
export const DIAS_PUBLICADO = 30;

const sinTildes = (t: string) => t.normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase().trim();

/** Los destinos de Compras que no van a las plataformas: insumos, oficina y las tiendas (las nuestras y la de ClickSi). */
const NO_VAN = /^(insumo|oficina|kenku|oferfy|nuvo|clicks[iy]|tiendas?)\b|^insumos\b/;
/** Destinos que nombran una sola plataforma. */
const DE_PLATAFORMA: readonly [RegExp, PlataformaId][] = [
  [/^drop\s*latam\b/, "droplatam"],
  [/^dropi\b/, "dropi"],
  [/^drop\b/, "drop"],
  [/^effi\b/, "effi"],
  [/^dunamixfy\b/, "dunamixfy"],
];

/**
 * Si una compra entra por su destino en esa plataforma. Solo quedan fuera Insumos, Oficina, lo «Exclusivo» y lo de una tienda; con varios destinos basta uno que sí vaya a plataformas, y
 * sin destino entra (que se vea y se corrija). Si el destino nombra plataformas («Dropi», «DropLatam»), entra solo en esas.
 */
export function destinoEntra(destinos: readonly string[] | null | undefined, plataforma: PlataformaId): boolean {
  const lista = (destinos ?? []).map(sinTildes).filter(Boolean);
  if (!lista.length) return true;
  if (lista.some((d) => /^exclusiv/.test(d))) return false;
  const van = lista.filter((d) => !NO_VAN.test(d));
  if (!van.length) return false;
  const nombradas = van.map((d) => DE_PLATAFORMA.find(([r]) => r.test(d))?.[1] ?? null);
  return nombradas.some((p) => p === null || p === plataforma);
}

/** Dónde va la mercancía de una compra. */
export type Lugar = "en_camino" | "en_bodega";

/** El lugar de una compra por su etapa; null si no cuenta (se cotiza, se descartó o se completó hace más de `DIAS_EN_BODEGA`). `enMarcha`: las etapas en que ya se pidió y viaja. */
export function lugarDeCompra(etapa: string, etapaDesde: string | null, hoy: string, enMarcha: readonly string[]): Lugar | null {
  if (enMarcha.includes(etapa)) return "en_camino";
  if (etapa === "en_bodega") return "en_bodega";
  if (etapa !== "completado") return null;
  const desde = (etapaDesde ?? "").slice(0, 10);
  if (!/^\d{4}-\d{2}-\d{2}$/.test(desde)) return null;
  return Math.round((Date.parse(hoy) - Date.parse(desde)) / 864e5) <= DIAS_EN_BODEGA ? "en_bodega" : null;
}

/** El redondeo de una moneda: centavos en dólares, unidades enteras en pesos y de 10 en 10 en colones. */
const pasoDe = (moneda: string): number => (moneda === "USD" ? 0.01 : moneda === "CRC" ? 10 : 1);

/** Un monto redondeado hacia arriba al paso de la moneda (un precio nunca baja del margen por el redondeo). */
export function redondearPrecio(monto: number, moneda: string): number {
  const paso = pasoDe(moneda);
  return Math.round(Math.ceil(monto / paso - 1e-6) * paso * 100) / 100;
}

/** «Costo de mercancía» en la moneda de la plataforma: costo real (dólares, de Compras) + 20 %. null sin costo o sin tipo de cambio. */
export function costoMercancia(costoRealUsd: number | null, moneda: string, porUsd: Readonly<Record<string, number>>): number | null {
  if (costoRealUsd === null || !(costoRealUsd > 0)) return null;
  const tasa = moneda === "USD" ? 1 : porUsd[moneda];
  if (!tasa) return null;
  const v = costoRealUsd * (1 + RECARGO_FINANCIERO) * tasa;
  return moneda === "USD" ? Math.round(v * 100) / 100 : Math.round(v);
}

export type MotivoPrecio = "iguala" | "competencia_baja" | "sin_competencia";
export interface PrecioSugerido {
  precio: number;
  motivo: MotivoPrecio;
}

/**
 * El precio que se sugiere: con competencia, el más bajo de ella si deja el margen mínimo; si no lo deja, el precio más bajo que sí (`competencia_baja`); sin competencia, el de un margen
 * del 60 %. En dólares ese último termina en .99, como los demás precios. null sin costo.
 */
export function sugerirPrecio(d: { costo: number | null; fulfillment: number; competidor: number | null; margenMinimo: number; moneda: string }): PrecioSugerido | null {
  if (d.costo === null || !(d.costo > 0)) return null;
  const minimo = precioParaMargen(d.costo, d.fulfillment, d.margenMinimo);
  if (minimo === null) return null;
  if (d.competidor !== null && d.competidor > 0) {
    if (d.competidor >= minimo) return { precio: Math.round(d.competidor * 100) / 100, motivo: "iguala" };
    return { precio: redondearPrecio(minimo, d.moneda), motivo: "competencia_baja" };
  }
  const p = precioParaMargen(d.costo, d.fulfillment, MARGEN_SIN_COMPETENCIA)!;
  return { precio: d.moneda === "USD" ? Math.round((Math.ceil(p + 0.01 - 1e-6) - 0.01) * 100) / 100 : redondearPrecio(p, d.moneda), motivo: "sin_competencia" };
}

/** La utilidad y el margen de un precio; null si falta el costo o el precio. */
export const resultadoDe = (precio: number | null, costo: number | null, fulfillment: number): ResultadoCalculo | null =>
  precio === null || costo === null ? null : calcularMargen({ precio, costo, fulfillment });

/** El margen no llega al mínimo (con el mismo redondeo que se ve en pantalla: 30,0 % ya cumple). */
export const margenBajo = (margen: number | null | undefined, minimo: number): boolean => margen !== null && margen !== undefined && Math.round(margen * 1000) < Math.round(minimo * 1000);

/** Los cuatro estados del pedido de Hernán; «bodega» cubre lo que ya llegó, esté completo o no. */
export type EstadoPrepublicacion = "por_aprobar" | "aprobado" | "bodega" | "publicado";

export const ESTADOS_PREPUBLICACION: Record<EstadoPrepublicacion, { corto: string; etiqueta: string }> = {
  por_aprobar: { corto: "Por aprobar precio", etiqueta: "En camino · Por aprobar precio" },
  aprobado: { corto: "Precio aprobado", etiqueta: "En camino · Precio aprobado" },
  bodega: { corto: "En bodega / Despacho", etiqueta: "En bodega / Despacho" },
  publicado: { corto: "Publicado", etiqueta: "Publicado" },
};

export function estadoDe(d: { lugar: Lugar; aprobado: boolean; publicado: boolean }): EstadoPrepublicacion {
  if (d.publicado) return "publicado";
  if (d.lugar === "en_bodega") return "bodega";
  return d.aprobado ? "aprobado" : "por_aprobar";
}

/** Las fotos listas frente a las que pide la plataforma: «1/3», y si ya está completo. */
export function contadorFotos(cuantas: number, minimo = MIN_FOTOS_CREAR): { texto: string; completo: boolean } {
  return { texto: `${cuantas}/${minimo}`, completo: cuantas >= minimo };
}

export type Falta = "precio" | "fotos" | "datos" | "llegada";
export const ETIQUETA_FALTA: Record<Falta, string> = { precio: "aprobar el precio", fotos: "fotos", datos: "datos para publicar", llegada: "que llegue a bodega" };

/** Lo que le falta a un producto para poder publicarse, en el orden en que se hace. */
export function faltantesDe(d: { lugar: Lugar; aprobado: boolean; fotos: number; faltanDatos: number }): Falta[] {
  const f: Falta[] = [];
  if (!d.aprobado) f.push("precio");
  if (!contadorFotos(d.fotos).completo) f.push("fotos");
  if (d.faltanDatos > 0) f.push("datos");
  if (d.lugar !== "en_bodega") f.push("llegada");
  return f;
}

/** Lo que se copia para publicar a mano en una plataforma donde el sistema todavía no crea productos (Drop, Effi, Dunamixfy y Droplatam). */
export function textoParaPublicar(d: {
  nombre: string;
  sku: string;
  /** El contenido neto que anotó el proveedor («60 cápsulas»). */
  presentacion?: string | null;
  precio: string;
  precioSugerido: string;
  categorias: readonly string[];
  peso: number | null;
  largo: number | null;
  ancho: number | null;
  alto: number | null;
  descripcion: string;
  fotos: readonly string[];
}): string {
  const medidas = [d.largo, d.ancho, d.alto].every((x) => x !== null) ? `${d.largo} × ${d.ancho} × ${d.alto} cm` : null;
  return [
    `Nombre: ${d.nombre}`,
    `SKU: ${d.sku}`,
    d.presentacion ? `Presentación: ${d.presentacion}` : null,
    `Precio de venta: ${d.precio}`,
    `Precio sugerido: ${d.precioSugerido}`,
    d.categorias.length ? `Categoría: ${d.categorias.join(", ")}` : null,
    d.peso !== null ? `Peso: ${d.peso} g` : null,
    medidas ? `Medidas: ${medidas}` : null,
    d.descripcion.trim() ? `\nDescripción:\n${d.descripcion.trim()}` : null,
    d.fotos.length ? `\nFotos:\n${d.fotos.join("\n")}` : null,
  ]
    .filter((x): x is string => x !== null)
    .join("\n");
}

const POR_KILO: Record<string, number> = { kg: 1000, g: 1, gr: 1, lb: 453.592, lbs: 453.592, oz: 28.3495 };
/** El peso de la ficha de Producto en gramos, que es lo que piden las plataformas. */
export function pesoEnGramos(peso: number | null, unidad: string | null): number | null {
  const f = POR_KILO[(unidad ?? "kg").toLowerCase()];
  return peso !== null && peso > 0 && f ? Math.round(peso * f * 1000) / 1000 : null;
}
/** Una medida de la ficha de Producto en centímetros. */
export function medidaEnCm(valor: number | null, unidad: string | null): number | null {
  const f = ({ cm: 1, mm: 0.1, m: 100, in: 2.54, pulg: 2.54 } as Record<string, number>)[(unidad ?? "cm").toLowerCase()];
  return valor !== null && valor > 0 && f ? Math.round(valor * f * 1000) / 1000 : null;
}

/** Lo que se prepara para publicar, igual para todas las plataformas del país. */
export interface DatosPrepublicacion {
  nombre: string;
  descripcion: string;
  categorias: string[];
  /** Gramos. */
  peso: number | null;
  /** Centímetros. */
  largo: number | null;
  ancho: number | null;
  alto: number | null;
}

/** Los datos que faltan (sin el precio ni las fotos, que se cuentan aparte). Dropi y Droplatam, que es Dropi con otra marca, piden un nombre de 40 caracteres y una descripción de 200. */
export function datosQueFaltan(d: DatosPrepublicacion, plataforma: PlataformaId): string[] {
  const comoDropi = plataforma === "dropi" || plataforma === "droplatam";
  const f: string[] = [];
  if (!d.nombre.trim()) f.push("Nombre");
  else if (comoDropi && d.nombre.length > MAX_NOMBRE_CREAR) f.push(`Nombre de hasta ${MAX_NOMBRE_CREAR} caracteres (tiene ${d.nombre.length})`);
  if (!d.categorias.length) f.push("Categoría");
  if (!d.peso) f.push("Peso");
  if (!d.largo || !d.ancho || !d.alto) f.push("Medidas");
  const largo = d.descripcion.trim().length;
  if (!largo) f.push("Descripción");
  else if (comoDropi && textoPlanoDropi(descripcionAHtml(d.descripcion)).length < MIN_DESCRIPCION_CREAR) f.push(`Descripción de ${MIN_DESCRIPCION_CREAR} caracteres o más`);
  return f;
}
