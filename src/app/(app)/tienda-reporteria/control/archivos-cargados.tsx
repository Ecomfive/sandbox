"use client";

import { useMomento } from "@/components/ui/fecha-hora";
import type { CargaRep } from "@/lib/reporteria/datos";
import { dinero, TablaRep } from "../tabla-rep";

/** Las prefacturas y los informes de pagos que ya se subieron, con quién y cuándo. */
export function ArchivosCargados({ cargas }: { cargas: CargaRep[] }) {
  const momento = useMomento();
  return (
    <TablaRep
      clave="reporteria-cargas"
      etiqueta="Archivos cargados"
      filas={cargas}
      llave={(c) => c.id}
      vacio="Sin archivos."
      extra={<h2 className="m-0 text-sm font-semibold">Archivos cargados</h2>}
      columnas={[
        { id: "tipo", titulo: "Archivo", valor: (c) => (c.tipo === "prefactura" ? "Prefactura" : "Informe de pagos") },
        { id: "nombre", titulo: "Nombre", valor: (c) => c.archivo },
        { id: "filas", titulo: "Filas", valor: (c) => c.filas, derecha: true },
        { id: "nuevas", titulo: "Guardadas", valor: (c) => c.nuevas, derecha: true },
        { id: "total", titulo: "Total", valor: (c) => c.total, celda: (c) => dinero(c.total), derecha: true },
        { id: "quien", titulo: "Lo subió", valor: (c) => c.quien },
        { id: "cuando", titulo: "Cuándo", valor: (c) => momento(c.cuando) },
      ]}
    />
  );
}
