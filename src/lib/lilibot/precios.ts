// Oferta VE › precios de los campos de bot de Lilibot con la tasa del BCV (29 dic 2026, pedido de Jhokser). Los precios de la tienda se piensan en dólares ($29,99, $59,99…) y se escriben en bolívares a una tasa; cuando
// la tasa cambia hay que reescribirlos. En ningún lado se guarda el precio en dólares, así que se deduce: de todos los montos de los 24 campos, la tasa que deja más montos en «…,99 dólares» es la tasa con la que se
// escribieron (en los campos de Oferta VE sale cerca de 1.120). Cada monto se pasa a dólares con esa tasa, se redondea a «x,99» si está a 2 centavos y se vuelve a pasar a bolívares con la tasa nueva. El texto del
// bloque se conserva tal cual (palabras, emojis, «2x1»): solo se reemplazan los montos. Lógica pura, con su prueba; esto solo calcula, no escribe nada en Lilibot.

import { aBolivares } from "@/lib/moneda/bcv";

/** Un monto en bolívares tal como se escribe en los textos: «39.189,00», «44.789.00», «37,789,00», «33.589, 00». Siempre con 2 decimales. */
const MONTO = /\d{1,3}(?:[.,]\s?\d{3})*[.,]\s?\d{2}(?!\d)/g;

/** «44.789.00» → 44789 (los dos últimos dígitos son los decimales, sin importar los separadores). */
export const valorDeMonto = (texto: string): number => Number(texto.replace(/\D/g, "")) / 100;

/** 44789 → «44.789,00» (la forma de la tienda). */
export const textoDeMonto = (v: number): string => new Intl.NumberFormat("de-DE", { minimumFractionDigits: 2, maximumFractionDigits: 2 }).format(v);

/** Todos los montos de un bloque de precio, en orden. */
export const montosDeBloque = (bloque: string): number[] => [...bloque.matchAll(MONTO)].map((m) => valorDeMonto(m[0]));

const TOLERANCIA = 0.02;
const aNoventaYNueve = (usd: number): { usd: number; encaja: boolean } => {
  const n = Math.round(usd + 0.01) - 0.01;
  return n > 0 && Math.abs(usd - n) <= TOLERANCIA ? { usd: Math.round(n * 100) / 100, encaja: true } : { usd, encaja: false };
};

/**
 * La tasa con la que se SUPONE que se escribieron los precios de hoy. No sale de ningún dato: los precios de Oferta VE van de 5.600 en 5.600 bs, y eso se ve igual de «redondo» con 800, 933 o 1.120 bs por dólar
 * (probado con los 24 campos: los tres dejan casi todos los montos en «x,99»), así que no se puede deducir. Con 1.120 los precios quedan en $29,99, $34,99, $39,99 y $44,99 y las promociones en $59,99 y $79,99, que
 * es lo natural. Falta que lo confirme Jhokser; la tasa del dólar del BCV (≈ 950) ni la del euro (≈ 1.014) dan precios redondos.
 */
export const TASA_BASE_SUPUESTA = 1120;

/** Cuántos montos quedan en «x,99 dólares» con esa tasa, de cuántos hay: sirve para decir qué tan creíble es la suposición. */
export const cuantosEncajan = (montos: number[], tasa: number): number => montos.filter((m) => aNoventaYNueve(m / tasa).encaja).length;

/** Un monto con la tasa nueva: a dólares con la tasa de antes, «x,99» si está a 2 centavos, y otra vez a bolívares. */
export function montoConTasa(bs: number, tasaBase: number, tasaNueva: number): { bs: number; encaja: boolean } {
  const { usd, encaja } = aNoventaYNueve(bs / tasaBase);
  return { bs: aBolivares(usd, tasaNueva), encaja };
}

/** El bloque de precio con cada monto reemplazado por el nuevo; el resto del texto queda igual. */
export function bloqueConTasa(bloque: string, tasaBase: number, tasaNueva: number): { bloque: string; precio: string | null; encaja: boolean } {
  let encaja = true;
  let precio: string | null = null;
  const nuevo = bloque.replace(MONTO, (m) => {
    const r = montoConTasa(valorDeMonto(m), tasaBase, tasaNueva);
    if (!r.encaja) encaja = false;
    const t = textoDeMonto(r.bs);
    if (precio === null) precio = t;
    return t;
  });
  return { bloque: nuevo, precio, encaja };
}
