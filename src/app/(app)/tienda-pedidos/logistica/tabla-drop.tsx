"use client";

import { useCallback, useState } from "react";
import { Badge } from "@/components/ui/badge";
import { formatearMoneda } from "@/lib/formato";
import type { FilaDrop } from "@/lib/tienda/logistica-drop";
import { FichaPedido } from "../ficha-pedido";

const TONO: Record<string, "destructive" | "warning" | "info" | "success" | "neutral"> = { devolucion: "destructive", novedad: "destructive", estancado: "destructive", reparto: "info", transito: "info", guia: "neutral", sin_guia: "warning", sin_datos: "neutral" };

/** La lista de Logística de Costa Rica: cada pedido abre su ficha (con el chat de WhatsApp) en este mismo sitio, como en Logística de Panamá. */
export function TablaDrop({ filas, codigoPais }: { filas: FilaDrop[]; codigoPais: string }) {
  const [abierto, setAbierto] = useState<string | null>(null);
  const marcar = useCallback((id: string | null) => {
    const u = new URL(window.location.href);
    if (id) u.searchParams.set("pedido", id);
    else u.searchParams.delete("pedido");
    window.history.replaceState(window.history.state, "", u.toString());
  }, []);
  const abrir = useCallback(
    (id: string) => {
      setAbierto(id);
      marcar(id);
    },
    [marcar],
  );
  return (
    <>
      <div className="overflow-x-auto rounded-lg border border-border bg-card">
        <table className="w-full min-w-[56rem] border-collapse text-sm">
          <thead>
            <tr className="border-b border-border bg-muted text-left text-xs font-semibold uppercase text-muted-foreground">
              <th className="px-3 py-2">Pedido</th>
              <th className="px-3 py-2">Cliente</th>
              <th className="px-3 py-2" title="Días desde que entró el pedido">
                Días desde el pedido
              </th>
              <th className="px-3 py-2">Transportadora</th>
              <th className="px-3 py-2">Guía</th>
              <th className="px-3 py-2">Estado de la entrega</th>
              <th className="px-3 py-2">Último movimiento</th>
              <th className="px-3 py-2 text-right">Total</th>
            </tr>
          </thead>
          <tbody>
            {filas.map((f) => (
              <tr key={f.id} className="border-b border-border last:border-b-0">
                <td className="px-3 py-2">
                  <button type="button" onClick={() => abrir(f.id)} className="cursor-pointer font-semibold text-primario underline-offset-2 hover:underline focus-visible:underline">
                    {f.numero}
                  </button>
                </td>
                <td className="max-w-[14rem] truncate px-3 py-2">{f.cliente ?? "—"}</td>
                <td className="px-3 py-2 tabular-nums">{f.dias}</td>
                <td className="px-3 py-2">{f.transportadora ?? "—"}</td>
                <td className="px-3 py-2 tabular-nums">{f.guia ?? "—"}</td>
                <td className="px-3 py-2">
                  <Badge tone={TONO[f.situacion.clave] ?? "neutral"}>{f.situacion.texto}</Badge>
                </td>
                <td className="max-w-[16rem] px-3 py-2 text-xs text-muted-foreground">{f.ultimoEvento ?? "—"}</td>
                <td className="px-3 py-2 text-right tabular-nums">{formatearMoneda(f.total, codigoPais)}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <FichaPedido
        id={abierto}
        orden={filas.map((f) => f.id)}
        alCerrar={() => {
          setAbierto(null);
          marcar(null);
        }}
        alIr={abrir}
      />
    </>
  );
}
