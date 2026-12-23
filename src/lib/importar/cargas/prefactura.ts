// Lee en el navegador el archivo de la prefactura de Servientrega: la primera hoja que tenga guía y valor.

import * as XLSX from "xlsx";
import type { Celda } from "@/lib/finanzas/libro-excel";
import { leerPrefactura, type LecturaPrefactura } from "@/lib/reporteria/prefactura";

export function leerArchivoPrefactura(datos: ArrayBuffer): LecturaPrefactura | null {
  const wb = XLSX.read(datos, { cellDates: true });
  for (const h of wb.SheetNames) {
    const r = leerPrefactura(XLSX.utils.sheet_to_json<Celda[]>(wb.Sheets[h], { header: 1, raw: true, defval: null }));
    if (r) return r;
  }
  return null;
}
