"use client";

import { useState, useTransition } from "react";
import { fieldClassSm } from "@/components/ui/field";
import { useToast } from "@/components/ui/toast";
import { RECLAMOS, type Reclamo } from "@/lib/dropi/seguimiento-guias";
import { formatearFecha, formatearMoneda } from "@/lib/formato";
import { guardarReclamoSiniestro } from "../actions";

export interface FilaSiniestro {
  referencia: string;
  guia: string | null;
  estado: string;
  fecha: string;
  monto: number;
  pagado: number;
  reclamo: Reclamo | null;
  cierreMes: string | null;
}

/**
 * Las guías que no se cierran solas (siniestros e incautados, de cualquier fecha): Hernán elige cómo va el reclamo y en qué cierre de mes
 * se cuenta. Cada fila se guarda sola con su botón.
 */
export function TablaSiniestros({
  siniestros,
  codigoPais,
  paisId,
  meses,
  puedeEscribir,
}: {
  siniestros: FilaSiniestro[];
  codigoPais: string;
  paisId: string;
  meses: { valor: string; etiqueta: string }[];
  puedeEscribir: boolean;
}) {
  return (
    <div className="overflow-x-auto rounded-xl border border-border bg-card">
      <table className="tabla-datos w-full min-w-[52rem] border-collapse text-sm">
        <thead>
          <tr className="border-b border-border text-left text-xs text-muted-foreground">
            <th scope="col" className="px-3 py-2 font-medium">Orden</th>
            <th scope="col" className="px-3 py-2 font-medium">Guía</th>
            <th scope="col" className="px-3 py-2 font-medium">Estado</th>
            <th scope="col" className="px-3 py-2 font-medium">Fecha</th>
            <th scope="col" className="px-3 py-2 text-right font-medium">Total</th>
            <th scope="col" className="px-3 py-2 text-right font-medium">Pagado</th>
            <th scope="col" className="px-3 py-2 font-medium">Reclamo</th>
            <th scope="col" className="px-3 py-2 font-medium">Cierre</th>
            <th scope="col" className="px-3 py-2"><span className="sr-only">Guardar</span></th>
          </tr>
        </thead>
        <tbody>
          {siniestros.map((s) => (
            <FilaSin key={s.referencia} s={s} codigoPais={codigoPais} paisId={paisId} meses={meses} puedeEscribir={puedeEscribir} />
          ))}
        </tbody>
      </table>
    </div>
  );
}

function FilaSin({ s, codigoPais, paisId, meses, puedeEscribir }: { s: FilaSiniestro; codigoPais: string; paisId: string; meses: { valor: string; etiqueta: string }[]; puedeEscribir: boolean }) {
  const { mostrarToast } = useToast();
  const [pendiente, iniciar] = useTransition();
  const [reclamo, setReclamo] = useState<string>(s.reclamo ?? "");
  const [cierre, setCierre] = useState<string>(s.cierreMes ?? "");
  const [error, setError] = useState<string | null>(null);
  const cambio = reclamo !== (s.reclamo ?? "") || cierre !== (s.cierreMes ?? "");

  function guardar() {
    setError(null);
    iniciar(async () => {
      const r = await guardarReclamoSiniestro({ paisId, referencia: s.referencia, reclamo, cierreMes: cierre });
      if (r.error) setError(r.error);
      else mostrarToast("Anotado.");
    });
  }

  return (
    <tr className="border-b border-border/60 align-top">
      <td className="px-3 py-2 font-medium">{s.referencia}</td>
      <td className="px-3 py-2 text-muted-foreground">{s.guia ?? "—"}</td>
      <td className="px-3 py-2">{s.estado}</td>
      <td className="px-3 py-2">{formatearFecha(s.fecha)}</td>
      <td className="px-3 py-2 text-right tabular-nums">{formatearMoneda(s.monto, codigoPais)}</td>
      <td className="px-3 py-2 text-right tabular-nums">{s.pagado > 0 ? formatearMoneda(s.pagado, codigoPais) : "—"}</td>
      <td className="px-3 py-2">
        <select aria-label={`Reclamo de la orden ${s.referencia}`} value={reclamo} onChange={(e) => setReclamo(e.target.value)} disabled={!puedeEscribir || pendiente} className={fieldClassSm}>
          <option value="">Sin decidir</option>
          {RECLAMOS.map((r) => (
            <option key={r.valor} value={r.valor}>
              {r.etiqueta}
            </option>
          ))}
        </select>
      </td>
      <td className="px-3 py-2">
        <select aria-label={`Cierre de la orden ${s.referencia}`} value={cierre} onChange={(e) => setCierre(e.target.value)} disabled={!puedeEscribir || pendiente} className={fieldClassSm}>
          <option value="">Sin cierre</option>
          {meses.map((m) => (
            <option key={m.valor} value={m.valor}>
              {m.etiqueta}
            </option>
          ))}
        </select>
        {error && (
          <p role="alert" className="m-0 mt-1 text-xs text-destructive">
            {error}
          </p>
        )}
      </td>
      <td className="px-3 py-2">
        {puedeEscribir && (
          <button type="button" onClick={guardar} disabled={!cambio || pendiente} className="h-8 rounded-md bg-accent px-3 text-xs font-medium text-accent-foreground hover:opacity-90 disabled:opacity-40">
            {pendiente ? "…" : "Guardar"}
          </button>
        )}
      </td>
    </tr>
  );
}
