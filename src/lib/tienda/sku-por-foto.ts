// Productos de Shopify sin SKU (22 dic 2026, pedido de Jhokser: «casi ningún producto tiene el nombre exacto»): se busca su producto nuestro por nombre PARECIDO y por la
// FOTO (la de Shopify contra la del sistema). Dos niveles: (1) seguro = un solo producto que coincide por nombre y por foto a la vez; (2) con duda, una IA con visión compara
// la foto de Shopify con las de los candidatos y solo se une si dice «mismo» de uno solo. Sin red ni base, con prueba.

import { distanciaHuella, palabrasClave, parecidoNombre, posiblesDuplicados, UMBRAL_FOTO, type CandidatoDuplicado } from "@/lib/wms/duplicados";
import { leerVerificacion } from "@/lib/imagen/ia-imagen";
import type { EntradaTexto } from "@/lib/publicaciones/ia/openai";
import { buscarPorPalabras } from "./sku-por-palabras";

/** Con cuántas palabras en común (de las del nombre más corto) un producto es candidato para la IA, aunque la foto no se parezca. */
const NOMBRE_PARA_IA = 0.5;
/** Hasta cuántos bits de diferencia en la foto un producto es candidato para la IA, aunque el nombre no se parezca. */
const FOTO_PARA_IA = 12;
/** Cuántos candidatos ve la IA con cada producto (más la confunde y encarece). */
export const MAX_CANDIDATOS_IA = 5;
/** Cuántos productos se le piden a la IA en cada pasada de una tienda. */
export const MAX_IA_POR_PASADA = 6;
/** Una pregunta a la IA sobre una variante no se repite antes de estos días (a menos que cambie su foto). */
export const DIAS_SIN_REPETIR_IA = 7;

export interface CandidatoCatalogo extends CandidatoDuplicado {
  /** Si es un pack o combo: no se une por parecido (su SKU lleva sus componentes). */
  combo: boolean;
}

export interface BusquedaDeUnion {
  /** Un solo producto coincide por nombre y por foto a la vez: se une sin preguntar. */
  seguro: string | null;
  /** Un solo producto comparte las palabras raras del título (y la medida) sin que ningún otro se le acerque: se une sin preguntar y queda a la vista para revisarlo (`sku-por-palabras.ts`). */
  probable: string | null;
  /** Los candidatos con foto para que la IA compare, los más parecidos primero. */
  paraIA: CandidatoCatalogo[];
}

/** Los candidatos de una variante de Shopify sin SKU. Un título de pack («2x1», «pack de 2») no se une solo: lo decide una persona. */
export function buscarCandidatos(titulo: string, huella: string | null, catalogo: readonly CandidatoCatalogo[]): BusquedaDeUnion {
  if (/\b(2\s*x\s*1|3\s*x\s*1|pack|combo|kit)\b|\bx\s*[2-9]\b/i.test(titulo)) return { seguro: null, probable: null, paraIA: [] };
  const simples = catalogo.filter((c) => !c.combo);
  const ambos = posiblesDuplicados(titulo, huella, simples as CandidatoDuplicado[], 5).filter((d) => d.porNombre && d.porFoto);
  if (ambos.length === 1) return { seguro: ambos[0].id, probable: null, paraIA: [] };
  // Las palabras raras y la medida (31 dic 2026): reconocen un producto cuyo nombre y foto en Shopify no se parecen a los nuestros.
  const palabras = buscarPorPalabras(titulo, simples);
  if (palabras.probable) return { seguro: null, probable: palabras.probable, paraIA: [] };
  const clave = palabrasClave(titulo);
  const candidatos = simples
    .filter((c) => c.foto)
    .map((c) => {
      const parecido = parecidoNombre(clave, palabrasClave(c.nombre));
      const distancia = huella && c.huella ? distanciaHuella(huella, c.huella) : 64;
      const porNombre = parecido >= NOMBRE_PARA_IA && Math.min(clave.length, palabrasClave(c.nombre).length) >= 1;
      const rara = palabras.candidatos.find((x) => x.id === c.id);
      return { c, puntos: (porNombre ? parecido : 0) + (distancia <= FOTO_PARA_IA ? 1 + (FOTO_PARA_IA - distancia) / FOTO_PARA_IA : 0) + (rara ? 0.5 + rara.puntos / 10 : 0) };
    })
    .filter((x) => x.puntos > 0)
    .sort((a, b) => b.puntos - a.puntos);
  return { seguro: null, probable: null, paraIA: candidatos.slice(0, MAX_CANDIDATOS_IA).map((x) => x.c) };
}

/** El pedido a la IA: la foto de Shopify y las de los candidatos, para decir cuál (si alguno) es el mismo producto. */
export function pedidoCompararConCatalogo(shopify: { nombre: string; foto: string }, candidatos: readonly { nombre: string; foto: string }[]): EntradaTexto {
  const lista = candidatos.map((o, i) => `${i + 1}. ${o.nombre}`).join("\n");
  return {
    instrucciones:
      "Eres un revisor de catálogo. Te muestro un producto publicado en una tienda de Shopify (la primera imagen) y productos de nuestro sistema (las demás imágenes, en el orden de la lista). " +
      "Decides si cada uno de nuestro sistema es EL MISMO PRODUCTO que el de la tienda: misma marca o fabricante, mismo modelo o fórmula y misma presentación (cantidad, tamaño, cápsulas, ml, color). " +
      "Si es la misma clase de producto pero cambia la marca, la fórmula, el modelo, el color o el tamaño, es PARECIDO. Si es otra cosa, es DISTINTO. " +
      "Nunca digas MISMO si no ves el mismo envase, etiqueta o diseño en las dos fotos, o si los nombres dicen cantidades o tamaños distintos. Respondes SOLO un JSON, sin texto antes ni después.",
    texto:
      `Producto de la tienda: ${shopify.nombre}\n\nDe nuestro sistema (el n.º es el orden de sus fotos, después de la de la tienda):\n${lista}\n\n` +
      'Responde: {"resultados":[{"n":1,"veredicto":"mismo|parecido|distinto","motivo":"una frase corta"}]} con todos.',
    imagenes: [shopify.foto, ...candidatos.map((o) => o.foto)],
  };
}

/** El producto que la IA dio por «mismo»: solo si es uno solo. Dos «mismo» o ninguno = null (lo decide una persona). */
export function productoDeLaIA(texto: string, candidatos: readonly { id: string }[]): string | null {
  const mismos = leerVerificacion(texto, candidatos.length).filter((r) => r.veredicto === "mismo");
  return mismos.length === 1 ? candidatos[mismos[0].n - 1].id : null;
}

export { UMBRAL_FOTO };
