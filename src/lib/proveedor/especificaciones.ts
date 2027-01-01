// Portal del proveedor: las «Especificaciones» de un pedido son una sola nota libre, «Notas del producto» (31 dic 2026, pedido de Hernán, migración 1278; antes eran contenido, peso y medidas).
// Con la foto real son la ficha del producto, obligatoria para pasar de Enviado a cotización a Cotizado. Las usan el portal, la lista de Compras y Prepublicación. Lógica pura.

import { formatearNombreProducto, sinTildes } from "@/lib/producto/nombre-producto";

export const MAX_NOTAS_PRODUCTO = 600;

/** Lo que se lee de `proveedor_pedidos`. */
export const COLUMNAS_NOTAS = "notas_producto, notas_producto_es";

/** La nota tal como llega (del formulario o de la base); null si está vacía. */
export function leerNotas(v: unknown): string | null {
  return (typeof v === "string" ? v.trim().slice(0, MAX_NOTAS_PRODUCTO).trim() : "") || null;
}
/** La nota para el equipo: en español si se escribió en chino y ya se tradujo. */
export const notasEnEspanol = (f: Record<string, unknown>): string | null => leerNotas(f.notas_producto) && (leerNotas(f.notas_producto_es) ?? leerNotas(f.notas_producto));

/** Lo que falta de la ficha del producto, en el orden en que se llena. */
export type FaltaFicha = "foto" | "notas";
export function faltaDeFicha(foto: string | null | undefined, notas: string | null | undefined): FaltaFicha[] {
  return [...(foto ? [] : ["foto" as const]), ...(notas ? [] : ["notas" as const])];
}
const NOMBRE_FALTA: Record<FaltaFicha, string> = { foto: "la foto real", notas: "las notas del producto" };
export const textoFalta = (falta: FaltaFicha[]) => falta.map((f) => NOMBRE_FALTA[f]).join(" y ");
export const errorFaltaParaCotizar = (falta: FaltaFicha[]) => `Para pasarlo a Cotizado falta: ${textoFalta(falta)}.`;

/** Las etapas de Compras desde las que «Cotizado» pide la foto real y las notas; volver atrás desde una posterior no las pide. */
const ANTES_DE_COTIZADO = new Set(["cotizar", "enviado_cotizacion"]);
export const pideFichaAlCotizar = (antes: string, despues: string) => despues === "cotizado" && ANTES_DE_COTIZADO.has(antes);

const CONTENIDO = /(\d+(?:[.,]\d+)?)\s*(capsulas?|capsules?|caps?|softgels?|sg|gramos?|grs?|g|mililitros?|ml|kg|tabletas?|gomitas?|sobres?|parches?|piezas?)(?!\p{L})/iu;
/** El primer contenido que se reconoce en la nota, como va en el nombre público («60 Cap», «50 ml»); null si no hay o es una sola pieza, que no se escribe. */
export function contenidoDeNotas(notas: string | null): string | null {
  const m = CONTENIDO.exec(sinTildes(notas ?? ""));
  if (!m || (Number(m[1]) === 1 && /^pieza/i.test(m[2]))) return null;
  return formatearNombreProducto(`${m[1]} ${m[2]}`);
}
