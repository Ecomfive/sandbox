// Reportería de pedidos (22 dic 2026): qué tiendas y qué meses se ven. Sin base ni React, con prueba.

import { mismaTiendaUnidad } from "@/lib/tienda/ordenes-finanzas";

/** Las tiendas de la Reportería, en su orden. ClickSi no va: tendrá su propio módulo. */
export const TIENDAS_REPORTERIA = ["Nuvo", "Oferfy", "Kenku"] as const;

/** Desde cuándo los pedidos salen de Pedidos de tienda (Shopify). */
export const DESDE = "2026-12-01";

/** Estos meses se cierran aparte y entran del Excel de administración, no de Shopify. */
export const MESES_IMPORTADOS = ["2026-11", "2026-10", "2026-09"] as const;

/** Las unidades de Finanzas de las tres tiendas, con el nombre corto y en su orden. */
export function tiendasDeReporteria<T extends { id: string; nombre: string }>(unidades: readonly T[]): { id: string; nombre: string }[] {
  return TIENDAS_REPORTERIA.flatMap((nombre) => {
    const u = unidades.find((x) => mismaTiendaUnidad(nombre, x.nombre));
    return u ? [{ id: u.id, nombre }] : [];
  });
}

/** Los meses que se pueden mirar hoy (AAAA-MM), del más nuevo al más viejo, con los importados al final. */
export function mesesDeReporteria(hoy: string): string[] {
  const meses: string[] = [];
  let [a, m] = DESDE.split("-").map(Number);
  const fin = hoy.slice(0, 7);
  for (;;) {
    const mes = `${a}-${String(m).padStart(2, "0")}`;
    if (mes > fin) break;
    meses.unshift(mes);
    m++;
    if (m > 12) {
      m = 1;
      a++;
    }
  }
  return [...meses, ...MESES_IMPORTADOS];
}

export const esMesImportado = (mes: string) => (MESES_IMPORTADOS as readonly string[]).includes(mes);

/** El mes pedido en la dirección, si se puede mirar; si no, el de hoy (o diciembre de 2026). */
export function mesElegido(pedido: unknown, hoy: string): string {
  const meses = mesesDeReporteria(hoy);
  return typeof pedido === "string" && meses.includes(pedido) ? pedido : meses[0];
}

const ABREVIADOS = ["ENE", "FEB", "MAR", "ABR", "MAY", "JUN", "JUL", "AGO", "SEP", "OCT", "NOV", "DIC"];
/** «CIERRE DIC-2026», la marca del cierre. */
export const marcaDeCierre = (mes: string) => `CIERRE ${ABREVIADOS[Number(mes.slice(5, 7)) - 1]}-${mes.slice(0, 4)}`;

/** Los meses desde el comienzo hasta ese, incluido (un cierre toma también lo que quedó pendiente de los anteriores). */
export const mesesHasta = (mes: string) =>
  mesesDeReporteria(`${mes}-28`)
    .filter((m) => !esMesImportado(m) && m <= mes)
    .sort();

/** «Diciembre 2026». */
export const nombreMes = (mes: string) =>
  new Date(`${mes}-15T12:00:00Z`).toLocaleDateString("es-PA", { month: "long", year: "numeric", timeZone: "UTC" }).replace(/^./, (c) => c.toUpperCase()).replace(" de ", " ");
