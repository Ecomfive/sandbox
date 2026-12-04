// Cargar solo desde una fecha: un PDF de «movimientos recientes» de una tarjeta trae lo posterior al último corte
// (noviembre y diciembre), y lo de noviembre ya entró con el estado de cuenta del mes. Las líneas tienen otra
// descripción en cada archivo, así que su huella no coincide y se cargarían dos veces: por eso se recortan antes.
import type { HojaLeida } from "./leer-excel";

const FECHA = /^\d{4}-\d{2}-\d{2}$/;

/** Las hojas con solo lo de `desde` en adelante (vacío o inválido = todo). Una orden sin fecha se queda. */
export function hojasDesde(hojas: HojaLeida[], desde: string): HojaLeida[] {
  if (!FECHA.test(desde)) return hojas;
  const sirve = (f: string | null) => !f || f.slice(0, 10) >= desde;
  return hojas.map((h) => ({
    ...h,
    lineas: h.lineas.filter((l) => sirve(l.fecha)),
    cobros: h.cobros.filter((c) => sirve(c.fecha)),
    ordenes: h.ordenes.filter((o) => sirve(o.fecha)),
  }));
}
