// Cómo le va a una campaña en el periodo: «Deja ganancia», «Está perdiendo», «Poca data» o «Sin gasto».
// Desde el 10 dic 2026, si se conoce la economía de su producto (venta, costo, envíos, operativo, % de envío y de entrega),
// el veredicto sale de la ganancia con esos costos (`cuentaDeCampana`); si no, de la cuenta de siempre: compras × CPA tope − gasto.
// Lo que hay que hacer con la campaña (apagar, vigilar…) sigue saliendo del tope: esto solo dice si dejó plata. Con prueba.

import { confiable, resultado, type Resultados } from "./metricas";

export type Veredicto = "deja" | "pierde" | "poca_data" | "sin_gasto";

/** Con qué se calculó: los costos reales del producto o el CPA tope. */
export type BaseDeVeredicto = "costos" | "tope";

export interface ResultadoDeCampana {
  /** Lo que dejó (positivo) o perdió (negativo) en el periodo, estimado. */
  valor: number;
  base: BaseDeVeredicto;
}

/** Lo que dejó la campaña: con los costos reales de su producto si se conocen (`gananciaReal`), si no contra su tope. */
export function resultadoDeCampana(r: Resultados, tope: number, gananciaReal: number | null | undefined): ResultadoDeCampana {
  return typeof gananciaReal === "number" && Number.isFinite(gananciaReal) ? { valor: gananciaReal, base: "costos" } : { valor: resultado(r, tope), base: "tope" };
}

export function veredictoCon(r: Resultados, tope: number, gananciaReal?: number | null): Veredicto {
  if (r.gasto === 0) return "sin_gasto";
  if (!confiable(r)) return "poca_data";
  return resultadoDeCampana(r, tope, gananciaReal).valor >= 0 ? "deja" : "pierde";
}
