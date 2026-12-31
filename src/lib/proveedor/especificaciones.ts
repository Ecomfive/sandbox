// Portal del proveedor: las especificaciones del producto que anota Shen Zhen en cada pedido (30 dic 2026, pedido de Hernán, migración 1266): el contenido neto y el peso y las medidas de UNA
// unidad con su empaque, en gramos y centímetros, que es lo que pide Dropi. Con la foto real son la ficha del producto, obligatoria para marcar el pedido como enviado. Las usan el portal, la
// lista de Compras y Prepublicación. Lógica pura.

import type { Idioma } from "./traduccion";

/** Las unidades del contenido neto: cómo se leen en cada idioma y cómo van en el nombre del producto (`formatearNombreProducto`). */
export const UNIDADES_CONTENIDO = {
  ml: { es: ["ml", "ml"], zh: "毫升 (ml)", nombre: "ml" },
  g: { es: ["g", "g"], zh: "克 (g)", nombre: "gr" },
  kg: { es: ["kg", "kg"], zh: "千克 (kg)", nombre: "kg" },
  capsulas: { es: ["cápsula", "cápsulas"], zh: "胶囊 (capsules)", nombre: "Cap" },
  softgels: { es: ["softgel", "softgels"], zh: "软胶囊 (softgels)", nombre: "sg" },
  tabletas: { es: ["tableta", "tabletas"], zh: "片 (tablets)", nombre: "Tabletas" },
  gomitas: { es: ["gomita", "gomitas"], zh: "软糖 (gummies)", nombre: "Gomitas" },
  sobres: { es: ["sobre", "sobres"], zh: "小包 (sachets)", nombre: "Sobres" },
  parches: { es: ["parche", "parches"], zh: "贴片 (patches)", nombre: "Parches" },
  piezas: { es: ["pieza", "piezas"], zh: "件 (pieces)", nombre: "Piezas" },
} as const satisfies Record<string, { es: readonly [string, string]; zh: string; nombre: string }>;
export type UnidadContenido = keyof typeof UNIDADES_CONTENIDO;
export const CLAVES_UNIDAD = Object.keys(UNIDADES_CONTENIDO) as UnidadContenido[];
const esUnidad = (v: unknown): v is UnidadContenido => typeof v === "string" && Object.hasOwn(UNIDADES_CONTENIDO, v);

export interface Especificaciones {
  contenidoCantidad: number | null;
  contenidoUnidad: UnidadContenido | null;
  /** Gramos. */
  peso: number | null;
  /** Centímetros. */
  largo: number | null;
  ancho: number | null;
  alto: number | null;
}

export const SIN_ESPECIFICACIONES: Especificaciones = { contenidoCantidad: null, contenidoUnidad: null, peso: null, largo: null, ancho: null, alto: null };

/** Lo que se lee de `proveedor_pedidos`. */
export const COLUMNAS_ESPECIFICACIONES = "contenido_cantidad, contenido_unidad, peso_g, largo_cm, ancho_cm, alto_cm";

const num = (v: unknown): number | null => (v === null || v === undefined ? null : Number(v));
export const especificacionesDeFila = (f: Record<string, unknown>): Especificaciones => ({
  contenidoCantidad: num(f.contenido_cantidad),
  contenidoUnidad: esUnidad(f.contenido_unidad) ? f.contenido_unidad : null,
  peso: num(f.peso_g),
  largo: num(f.largo_cm),
  ancho: num(f.ancho_cm),
  alto: num(f.alto_cm),
});
export const filaDeEspecificaciones = (e: Especificaciones) => ({ contenido_cantidad: e.contenidoCantidad, contenido_unidad: e.contenidoUnidad, peso_g: e.peso, largo_cm: e.largo, ancho_cm: e.ancho, alto_cm: e.alto });

export const ERROR_CONTENIDO = "El contenido debe ser un número mayor que cero, con su unidad.";
export const ERROR_PESO = "El peso va en gramos: un número entre 1 y 100,000.";
export const ERROR_MEDIDAS = "Las medidas van en centímetros: números entre 0.1 y 500.";

/** Un número escrito a mano («12.5» o «12,5»), con dos decimales; null si está vacío y NaN si no es un número. */
function leer(v: unknown): number | null {
  const t = String(v ?? "").trim().replace(",", ".");
  if (!t) return null;
  return /^\d+(\.\d+)?$/.test(t) ? Math.round(Number(t) * 100) / 100 : NaN;
}
const fuera = (n: number | null, min: number, max: number) => n !== null && !(n >= min && n <= max);

/** Las especificaciones que mandó el proveedor. Puede faltar algo (se completa después); lo que venga tiene que ser válido. */
export function validarEspecificaciones(entrada: unknown): Especificaciones | { error: string } {
  const d = (entrada && typeof entrada === "object" ? entrada : {}) as Record<string, unknown>;
  const cantidad = leer(d.contenidoCantidad);
  if (fuera(cantidad, 0.01, 1_000_000) || (cantidad !== null && !esUnidad(d.contenidoUnidad))) return { error: ERROR_CONTENIDO };
  const peso = leer(d.peso);
  if (fuera(peso, 1, 100_000)) return { error: ERROR_PESO };
  const [largo, ancho, alto] = [leer(d.largo), leer(d.ancho), leer(d.alto)];
  if ([largo, ancho, alto].some((m) => fuera(m, 0.1, 500))) return { error: ERROR_MEDIDAS };
  return { contenidoCantidad: cantidad, contenidoUnidad: cantidad === null ? null : (d.contenidoUnidad as UnidadContenido), peso, largo, ancho, alto };
}

/** Lo que falta de la ficha del producto, en el orden en que se llena. */
export type FaltaFicha = "foto" | "contenido" | "peso" | "medidas";
export function faltaDeFicha(fotoRealRuta: string | null, e: Especificaciones): FaltaFicha[] {
  const f: FaltaFicha[] = [];
  if (!fotoRealRuta) f.push("foto");
  if (e.contenidoCantidad === null || e.contenidoUnidad === null) f.push("contenido");
  if (e.peso === null) f.push("peso");
  if (e.largo === null || e.ancho === null || e.alto === null) f.push("medidas");
  return f;
}
export const ERROR_FALTA_FICHA = "Antes de marcarlo enviado, sube la foto real y completa las especificaciones (contenido, peso, largo, ancho y alto).";

const cifra = (n: number) => n.toLocaleString("en-US", { maximumFractionDigits: 2 });

/** «60 cápsulas», «50 ml»; null si no lo anotó. */
export function textoContenido(e: Especificaciones, idioma: Idioma = "es"): string | null {
  if (e.contenidoCantidad === null || e.contenidoUnidad === null) return null;
  const u = UNIDADES_CONTENIDO[e.contenidoUnidad];
  return `${cifra(e.contenidoCantidad)} ${idioma === "zh" ? u.zh : u.es[e.contenidoCantidad === 1 ? 0 : 1]}`;
}
export const textoPeso = (e: Especificaciones): string | null => (e.peso === null ? null : `${cifra(e.peso)} g`);
/** «8 × 8 × 14 cm» (largo, ancho y alto); una medida que falta sale «—». */
export function textoMedidas(e: Especificaciones): string | null {
  const m = [e.largo, e.ancho, e.alto];
  return m.every((x) => x === null) ? null : `${m.map((x) => (x === null ? "—" : cifra(x))).join(" × ")} cm`;
}
/** Todo en una línea: «60 cápsulas · 120 g · 8 × 8 × 14 cm»; vacío si no hay nada. */
export const textoEspecificaciones = (e: Especificaciones | null, idioma: Idioma = "es"): string => (e ? [textoContenido(e, idioma), textoPeso(e), textoMedidas(e)].filter(Boolean).join(" · ") : "");

/** Lo guardado en el historial (en español) en el idioma de la pantalla: solo cambia la unidad del contenido. */
export function especificacionesEnIdioma(texto: string, idioma: Idioma): string {
  if (idioma === "es") return texto;
  const m = /^([\d.,]+) (\S+)(.*)$/.exec(texto);
  const u = m ? CLAVES_UNIDAD.find((k) => (UNIDADES_CONTENIDO[k].es as readonly string[]).includes(m[2])) : undefined;
  return m && u ? `${m[1]} ${UNIDADES_CONTENIDO[u].zh}${m[3]}` : texto;
}

/** El contenido como va en el nombre público del producto («60 Cap», «50 ml»); null sin contenido o con una sola pieza, que no se escribe. */
export function contenidoParaNombre(e: Especificaciones): string | null {
  if (e.contenidoCantidad === null || e.contenidoUnidad === null || (e.contenidoUnidad === "piezas" && e.contenidoCantidad === 1)) return null;
  return `${e.contenidoCantidad} ${UNIDADES_CONTENIDO[e.contenidoUnidad].nombre}`;
}
