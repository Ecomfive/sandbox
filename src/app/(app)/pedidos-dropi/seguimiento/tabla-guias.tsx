"use client";

import { Fragment, useMemo, useState } from "react";
import { Badge } from "@/components/ui/badge";
import { anilloFoco, fieldClassSm } from "@/components/ui/field";
import { categoriaDeMovimiento, ETIQUETA_CATEGORIA } from "@/lib/dropi/pedidos-dinero";
import { INFO_ALERTA, type CodigoAlerta, type MovimientoGuia } from "@/lib/dropi/seguimiento-guias";
import { toneEstadoPedido } from "@/lib/estados-pedido";
import { formatearFecha, formatearMoneda } from "@/lib/formato";

/** Una guía con alerta, lista para dibujar. */
export interface FilaGuia {
  referencia: string;
  guia: string | null;
  estado: string;
  fecha: string;
  dias: number;
  alerta: CodigoAlerta;
  pagado: number;
  gananciaEsperada: number | null;
  nPagos: number;
  fechaPago: string | null;
  correcciones: number;
  salidas: number;
  neto: number;
  movimientos: MovimientoGuia[];
}

const DE_A_VEZ = 100;

/**
 * Las guías que no están cerradas, cada una con lo pagado (todos sus pagos, aunque sean de otro mes), lo cobrado y el neto. Al pulsar una
 * se ven todos los movimientos de su billetera. Un cuadro de búsqueda filtra por número de orden o de guía.
 */
export function TablaGuias({ guias, codigoPais }: { guias: FilaGuia[]; codigoPais: string }) {
  const [busqueda, setBusqueda] = useState("");
  const [abierta, setAbierta] = useState<string | null>(null);
  const [limite, setLimite] = useState(DE_A_VEZ);
  const dinero = (v: number) => formatearMoneda(v, codigoPais);

  const filtradas = useMemo(() => {
    const q = busqueda.trim().toLowerCase();
    return q ? guias.filter((g) => g.referencia.includes(q) || (g.guia ?? "").toLowerCase().includes(q)) : guias;
  }, [guias, busqueda]);
  const visibles = filtradas.slice(0, limite);

  return (
    <div className="min-w-0 rounded-xl border border-border bg-card">
      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-border px-3 py-2">
        <label className="flex items-center gap-2 text-xs text-muted-foreground">
          Buscar
          <input
            type="search"
            value={busqueda}
            onChange={(e) => {
              setBusqueda(e.target.value);
              setLimite(DE_A_VEZ);
            }}
            placeholder="N.º de orden o guía"
            className={`${fieldClassSm} w-52`}
          />
        </label>
        <span className="text-xs text-muted-foreground">
          {filtradas.length.toLocaleString("es")} {filtradas.length === 1 ? "guía" : "guías"}
        </span>
      </div>
      <div className="overflow-x-auto">
        <table className="tabla-datos w-full min-w-[56rem] border-collapse text-sm">
          <thead>
            <tr className="border-b border-border text-left text-xs text-muted-foreground">
              <th scope="col" className="px-3 py-2 font-medium">Orden</th>
              <th scope="col" className="px-3 py-2 font-medium">Guía</th>
              <th scope="col" className="px-3 py-2 font-medium">Estado</th>
              <th scope="col" className="px-3 py-2 font-medium">Alerta</th>
              <th scope="col" className="px-3 py-2 text-right font-medium">Pagado</th>
              <th scope="col" className="px-3 py-2 text-right font-medium">Cobrado de vuelta</th>
              <th scope="col" className="px-3 py-2 text-right font-medium">Neto</th>
              <th scope="col" className="px-3 py-2 text-right font-medium">Días</th>
            </tr>
          </thead>
          <tbody>
            {visibles.map((g) => {
              const info = INFO_ALERTA.get(g.alerta);
              const abiertaAhora = abierta === g.referencia;
              return (
                <Fragment key={g.referencia}>
                  <tr className="border-b border-border/60">
                    <td className="px-3 py-2">
                      <button
                        type="button"
                        aria-expanded={abiertaAhora}
                        onClick={() => setAbierta(abiertaAhora ? null : g.referencia)}
                        className={`font-medium underline-offset-2 hover:underline ${anilloFoco}`}
                      >
                        {g.referencia}
                      </button>
                    </td>
                    <td className="px-3 py-2 text-muted-foreground">{g.guia ?? "—"}</td>
                    <td className="px-3 py-2">
                      <Badge tone={toneEstadoPedido(g.estado)}>{g.estado}</Badge>
                    </td>
                    <td className="px-3 py-2">{info && <Badge tone={info.gravedad === "info" ? "neutral" : info.gravedad}>{info.titulo}</Badge>}</td>
                    <td className="px-3 py-2 text-right tabular-nums">
                      {g.pagado > 0 ? dinero(g.pagado) : "—"}
                      {g.nPagos > 1 && <span className="ml-1 text-xs text-muted-foreground">({g.nPagos} pagos)</span>}
                      {g.gananciaEsperada !== null && Math.abs(g.gananciaEsperada - g.pagado) > 0.01 && <span className="block text-xs text-muted-foreground">debía {dinero(g.gananciaEsperada)}</span>}
                    </td>
                    <td className="px-3 py-2 text-right tabular-nums">{g.correcciones > 0 ? dinero(g.correcciones) : "—"}</td>
                    <td className="px-3 py-2 text-right tabular-nums">{g.movimientos.length ? dinero(g.neto) : "—"}</td>
                    <td className="px-3 py-2 text-right tabular-nums text-muted-foreground">{g.dias}</td>
                  </tr>
                  {abiertaAhora && (
                    <tr className="border-b border-border/60 bg-muted/40">
                      <td colSpan={8} className="px-4 py-3">
                        {g.movimientos.length === 0 ? (
                          <p className="m-0 text-sm text-muted-foreground">Esta orden no tiene movimientos en la billetera de Dropi (pedido del {formatearFecha(g.fecha)}).</p>
                        ) : (
                          <ul className="m-0 flex list-none flex-col gap-1 p-0 text-sm">
                            {g.movimientos.map((m) => {
                              const salida = m.tipo.toUpperCase() === "SALIDA";
                              return (
                                <li key={m.id} className="flex flex-wrap items-baseline justify-between gap-3">
                                  <span>
                                    {ETIQUETA_CATEGORIA[categoriaDeMovimiento(m)]}
                                    <span className="ml-2 text-xs text-muted-foreground">{formatearFecha(m.fecha)}</span>
                                  </span>
                                  <span className={`tabular-nums ${salida ? "text-destructive" : ""}`}>
                                    {salida ? "−" : "+"}
                                    {dinero(Math.abs(m.monto))}
                                  </span>
                                </li>
                              );
                            })}
                          </ul>
                        )}
                      </td>
                    </tr>
                  )}
                </Fragment>
              );
            })}
          </tbody>
        </table>
      </div>
      {filtradas.length > limite && (
        <div className="border-t border-border px-3 py-2">
          <button type="button" onClick={() => setLimite((l) => l + DE_A_VEZ)} className={`text-sm underline-offset-2 hover:underline ${anilloFoco}`}>
            Ver {Math.min(DE_A_VEZ, filtradas.length - limite)} más
          </button>
        </div>
      )}
      {filtradas.length === 0 && <p className="m-0 px-4 py-6 text-center text-sm text-muted-foreground">No hay guías con esa alerta en este período.</p>}
    </div>
  );
}
