"use client";

import { useEffect, useState } from "react";

/** Cuántas filas se dibujan al instante, y cuántas se suman en cada tanda. */
export const FILAS_AL_INSTANTE = 100;
export const FILAS_POR_TANDA = 150;
/** La pausa entre tandas, para que el navegador atienda clics y pinte entre una y otra. */
const PAUSA_MS = 30;

/**
 * Si el arreglo nuevo es la misma lista que el anterior (mismas filas, en el mismo orden): compara su largo y la clave de unas 20 filas repartidas y la última.
 * Sin `clave` solo vale la misma referencia.
 */
export function esLaMismaLista<F>(antes: F[], ahora: F[], clave?: (fila: F) => string): boolean {
  if (antes === ahora) return true;
  if (!clave || antes.length !== ahora.length) return false;
  if (antes.length === 0) return true;
  const paso = Math.max(1, Math.floor(antes.length / 20));
  for (let i = 0; i < antes.length; i += paso) if (clave(antes[i]) !== clave(ahora[i])) return false;
  const u = antes.length - 1;
  return clave(antes[u]) === clave(ahora[u]);
}

/**
 * Las filas que se dibujan ahora (22 dic 2026, pedido de Jhokser: cambiar de tienda en Pedidos tardaba 6 a 9 segundos con la página congelada). Con «Todas» las filas por página, una lista de 1.500 pedidos se dibujaba
 * entera de una vez (~69.000 elementos en una sola tarea de ~3 segundos). Ahora salen las primeras al instante y el resto se va sumando por tandas: la lista completa se ve igual, pero la página
 * responde desde el primer momento. Cuando llegan otras filas (otra tienda, otro filtro), se vuelve a empezar por las primeras. Con pocas filas no cambia nada.
 */
export function useFilasProgresivas<F>(filas: F[], alInstante = FILAS_AL_INSTANTE, porTanda = FILAS_POR_TANDA, clave?: (fila: F) => string): F[] {
  const [dibujadas, setDibujadas] = useState<{ de: F[]; n: number }>({ de: filas, n: alInstante });
  // Otras filas = se empieza otra vez desde las primeras (se ajusta al dibujar, sin efecto). La misma lista que se volvió a leer (otro arreglo con las mismas
  // filas, como cuando la página se refresca sola) conserva lo ya dibujado: si no, la tabla se vaciaba hasta 100 filas y se rehacía, dos tareas de más de medio segundo.
  const n = dibujadas.de === filas || esLaMismaLista(dibujadas.de, filas, clave) ? dibujadas.n : alInstante;
  useEffect(() => {
    if (n >= filas.length) return;
    const id = setTimeout(() => setDibujadas({ de: filas, n: Math.min(filas.length, n + porTanda) }), PAUSA_MS);
    return () => clearTimeout(id);
  }, [filas, n, porTanda]);
  return n >= filas.length ? filas : filas.slice(0, n);
}
