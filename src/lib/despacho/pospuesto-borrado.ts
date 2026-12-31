// Envíos Delivery › un pospuesto que borran en Monday (31 dic 2026, pedido de María José). Despacho marcaba POSPUESTO con la fecha nueva en el comentario
// («lunes 4», «miercoles 06/01») y después borraba la fila de su tablero en vez de pasarla a Devoluciones; el sistema la archivaba sola y el paquete no salía
// en Reprogramados ni en Devoluciones (12 de Deimibel el 30 y el 31 de diciembre). Ahora no se archiva: queda en Reprogramados con la fecha del comentario
// y se avisa a Despacho. Solo si el pedido no volvió a salir en otra fila después (si salió, la vieja sí se archiva). Puro, con prueba.

import { MOTIVO_FUERA_RUTA, MOTIVO_REPROGRAMO } from "./panel-repartidor";

const sumar = (dia: string, n: number) => {
  const d = new Date(`${dia}T12:00:00Z`);
  d.setUTCDate(d.getUTCDate() + n);
  return d.toISOString().slice(0, 10);
};

/** Hasta cuántos días después de la fila se acepta una fecha (más lejos, es un número que no es fecha). */
const MAX_DIAS = 45;

/**
 * La fecha nueva que Despacho escribió en el comentario, la primera después del día de la fila: «lunes 4» (el próximo día 4), «martes 05/01», «6/01/26»
 * (el año escrito mal no cuenta). El nombre del día no se usa: «miércoles 02/01» es el 2 de enero aunque caiga sábado. null si no hay una fecha clara.
 */
export function fechaDelComentario(comentario: string | null | undefined, dia: string): string | null {
  const m = /(?:^|[^\d])(\d{1,2})(?:\s*[/.-]\s*(\d{1,2}))?(?:\s*[/.-]\s*\d{2,4})?(?!\d)/.exec(String(comentario ?? ""));
  if (!m) return null;
  const d = Number(m[1]);
  const mes = m[2] ? Number(m[2]) : null;
  if (d < 1 || d > 31 || (mes !== null && (mes < 1 || mes > 12))) return null;
  for (let n = 1; n <= MAX_DIAS; n++) {
    const f = sumar(dia, n);
    if (Number(f.slice(8, 10)) === d && (mes === null || Number(f.slice(5, 7)) === mes)) return f;
  }
  return null;
}

export const esFueraDeRuta = (comentario: string | null | undefined): boolean => /fuera\s+de\s+(la\s+|mi\s+)?ruta/i.test(String(comentario ?? ""));

export interface PospuestoBorrado {
  itemId: string;
  numero: string | null;
  fecha: string | null;
  estado: string | null;
  comentario: string | null;
  motivo: string | null;
  para: string | null;
}

/**
 * Qué se hace con una fila que Monday borró: «archivar» (no es un pospuesto, o el pedido ya salió en otra fila después), «dejar» (un pospuesto que ya está
 * en Reprogramados: no se toca) o los datos para ponerlo en Reprogramados (sin fecha en el comentario, va como «fuera de ruta»: ¿quién lo lleva?).
 * `despues` son los números de pedido con una fila viva de un día posterior.
 */
export function queHacerConBorrada(f: PospuestoBorrado, salioDespues: boolean): "archivar" | "dejar" | { para: string | null; motivo: string } {
  if ((f.estado ?? "").trim().toUpperCase() !== "POSPUESTO" || !f.fecha) return "archivar";
  if (salioDespues) return "archivar";
  if (f.para || f.motivo) return "dejar";
  const para = esFueraDeRuta(f.comentario) ? null : fechaDelComentario(f.comentario, f.fecha);
  return { para, motivo: para ? MOTIVO_REPROGRAMO : MOTIVO_FUERA_RUTA };
}

/** «lunes 4 ene» para el aviso. */
export function diaCorto(f: string): string {
  const d = new Date(`${f}T12:00:00Z`);
  return `${["domingo", "lunes", "martes", "miércoles", "jueves", "viernes", "sábado"][d.getUTCDay()]} ${d.getUTCDate()}/${String(d.getUTCMonth() + 1).padStart(2, "0")}`;
}
