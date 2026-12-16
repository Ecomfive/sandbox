"use client";

// Facturas del equipo › la tabla de «Mis facturas»: lo que el sistema encontró en el correo de la persona, ordenado por fecha
// con la flecha del encabezado.

import { claseCifra } from "@/components/af4/estilos-af4";
import { fechaCorta } from "@/lib/af4/fecha";
import { dinero2, SIN_DATO } from "@/lib/af4/formato";
import { ETIQUETA_ESTADO, type FilaFactura } from "./datos";
import { BotonPdf } from "./lector-correos";
import { EncabezadoFecha, ordenarPorFecha, useOrdenFecha } from "./orden-fecha";

export function TablaMisFacturas({ facturas }: { facturas: FilaFactura[] }) {
  const orden = useOrdenFecha();
  const lista = ordenarPorFecha(facturas, orden);
  return (
    <div className="overflow-x-auto">
      <table className="w-full text-sm">
        <thead>
          <tr className="text-left text-xs text-muted-foreground">
            <th className="px-4 py-1 font-medium" aria-sort={orden === "desc" ? "descending" : "ascending"}>
              <EncabezadoFecha />
            </th>
            <th className="px-3 py-2 font-medium">Servicio</th>
            <th className="px-3 py-2 font-medium">Detalle</th>
            <th className="px-3 py-2 text-right font-medium">Monto</th>
            <th className="px-3 py-2 font-medium">Estado</th>
            <th className="px-3 py-2" />
          </tr>
        </thead>
        <tbody>
          {lista.map((f) => (
            <tr key={f.id} className="border-t border-border/60">
              <td className="whitespace-nowrap px-4 py-1.5">{f.fecha ? fechaCorta(f.fecha) : SIN_DATO}</td>
              <td className="px-3 py-1.5 font-medium">{f.servicio ?? f.proveedor ?? SIN_DATO}</td>
              <td className="max-w-md truncate px-3 py-1.5 text-muted-foreground" title={f.asunto ?? undefined}>
                {f.concepto ?? f.asunto ?? SIN_DATO}
              </td>
              <td className={`whitespace-nowrap px-3 py-1.5 text-right ${claseCifra}`}>{dinero2(f.total, f.moneda)}</td>
              <td className="whitespace-nowrap px-3 py-1.5">
                <span className={`rounded px-1.5 py-0.5 text-xs ${f.estado === "por_revisar" ? "bg-accent text-accent-foreground" : f.estado === "devuelta" ? "text-destructive" : "text-muted-foreground"}`}>
                  {ETIQUETA_ESTADO[f.estado]}
                  {f.automatica ? " (sola)" : ""}
                </span>
              </td>
              <td className="px-3 py-1.5 text-right">{f.tienePdf && <BotonPdf id={f.id} />}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}
