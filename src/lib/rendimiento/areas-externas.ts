// Rendimiento y Jornada: el tiempo en iComfly y en Servientrega (SISCORE) se mezcla con el del sistema y se distingue por color y por su nombre
// (2 ene 2027, pedido de Jhokser). Lo puro: qué área es de otra plataforma, su color y su texto. Los minutos salen de `actividad_minutos` con su ruta externa.

import { PLATAFORMAS_EXTERNAS, type PlataformaEnActividad } from "./uso-externo";

/** Los tonos de las series categóricas (`--meta-N`, validados en los dos temas); no se parecen entre sí ni al tono de las páginas del sistema. */
export const COLOR_EXTERNO: Record<PlataformaEnActividad, string> = { icomfly: "var(--meta-3)", siscore: "var(--meta-2)" };
const TEXTO_EXTERNO: Record<PlataformaEnActividad, string> = { icomfly: "Tiempo en iComfly", siscore: "Tiempo en Servientrega (SISCORE)" };
const ORDEN: PlataformaEnActividad[] = ["icomfly", "siscore"];

const etiquetaDe = (p: PlataformaEnActividad) => PLATAFORMAS_EXTERNAS.find((x) => x.id === p)?.etiqueta ?? p;

/** De qué plataforma es un área o una página de Rendimiento («iComfly», «Servientrega»); null si es del sistema. */
export function plataformaDeArea(nombre: string | null | undefined): PlataformaEnActividad | null {
  if (!nombre) return null;
  return ORDEN.find((p) => etiquetaDe(p) === nombre) ?? null;
}
export const colorDeArea = (nombre: string | null | undefined) => {
  const p = plataformaDeArea(nombre);
  return p ? COLOR_EXTERNO[p] : null;
};
/** «Tiempo en Servientrega (SISCORE)»: lo que dice el globo al pasar el cursor; null si no es de otra plataforma. */
export const textoDeArea = (nombre: string | null | undefined) => {
  const p = plataformaDeArea(nombre);
  return p ? TEXTO_EXTERNO[p] : null;
};

export interface ExternoResumen {
  plataforma: PlataformaEnActividad;
  etiqueta: string;
  texto: string;
  color: string;
  minutos: number;
}

/** El tiempo de cada plataforma que tuvo minutos, en un orden fijo (iComfly, Servientrega), sumando lo que venga repetido. */
export function resumenExternos(areas: { area: string; minutos: number }[]): ExternoResumen[] {
  const porPlataforma = new Map<PlataformaEnActividad, number>();
  for (const a of areas) {
    const p = plataformaDeArea(a.area);
    if (p && a.minutos > 0) porPlataforma.set(p, (porPlataforma.get(p) ?? 0) + a.minutos);
  }
  return ORDEN.filter((p) => porPlataforma.has(p)).map((p) => ({ plataforma: p, etiqueta: etiquetaDe(p), texto: TEXTO_EXTERNO[p], color: COLOR_EXTERNO[p], minutos: porPlataforma.get(p)! }));
}
