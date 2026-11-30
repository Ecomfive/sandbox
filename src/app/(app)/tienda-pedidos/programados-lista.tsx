"use client";

import { anilloFoco } from "@/components/ui/field";
import { formatearMoneda } from "@/lib/formato";
import { diasEntre, faltaTexto, resumenProgramados, textoFecha, type FilaProgramado } from "@/lib/tienda/programados";

/**
 * La vista «Programados» de Pedidos de tienda (30 nov 2026, pedido de Beatriz; prototipo aprobado): los pedidos en «novedad» con la fecha que pidió el
 * cliente, de la más próxima a la más lejana (las que ya pasaron, arriba). Arriba, cuántos son y cuánto suman, cuántos son de esta semana y lo que se
 * recuperó o se perdió este mes. «Abrir» abre la ficha, donde la asesora confirma (recuperado) o anula (perdido).
 */
export function ProgramadosLista({
  filas,
  recuperadosMes,
  perdidosMes,
  faltaMigracion,
  hoy,
  codigoPais,
  verTienda,
  alAbrir,
}: {
  filas: FilaProgramado[];
  recuperadosMes: number;
  perdidosMes: number;
  faltaMigracion: boolean;
  hoy: string;
  codigoPais: string;
  verTienda: boolean;
  alAbrir: (id: string) => void;
}) {
  const r = resumenProgramados(filas, hoy);
  const cerrados = recuperadosMes + perdidosMes;
  const pct = cerrados ? Math.round((recuperadosMes / cerrados) * 100) : null;
  const num = (n: number) => n.toLocaleString("es-PA");
  const mes = new Date(`${hoy}T12:00:00Z`).toLocaleDateString("es-PA", { month: "long", timeZone: "UTC" });

  if (faltaMigracion)
    return (
      <p role="note" className="m-0 rounded-lg border border-primario/30 bg-primario-suave px-4 py-3 text-sm">
        Falta correr en Supabase la migración 0376 (pedidos programados).
      </p>
    );

  const tarjeta = "flex flex-col gap-0.5 rounded-lg border border-border bg-card px-3.5 py-3";
  return (
    <div className="flex flex-col gap-3">
      <div className="grid grid-cols-2 gap-2.5 md:grid-cols-4">
        <div className={tarjeta}>
          <span className="text-xs text-muted-foreground">Programados</span>
          <span className="text-xl font-bold tabular-nums">{num(r.total)}</span>
          <span className="text-xs text-muted-foreground">{formatearMoneda(r.venta, codigoPais)} por recuperar</span>
        </div>
        <div className={tarjeta}>
          <span className="text-xs text-muted-foreground">Para esta semana</span>
          <span className="text-xl font-bold tabular-nums">{num(r.semana)}</span>
          <span className="text-xs text-muted-foreground">contactar ya para confirmar</span>
        </div>
        <div className={tarjeta}>
          <span className="text-xs text-muted-foreground">Recuperados en {mes}</span>
          <span className="text-xl font-bold text-primario tabular-nums">
            {num(recuperadosMes)}
            {pct !== null ? ` · ${pct} %` : ""}
          </span>
          <span className="text-xs text-muted-foreground">se confirmaron después de programar</span>
        </div>
        <div className={tarjeta}>
          <span className="text-xs text-muted-foreground">Perdidos en {mes}</span>
          <span className="text-xl font-bold tabular-nums">{num(perdidosMes)}</span>
          <span className="text-xs text-muted-foreground">se anularon después de programar</span>
        </div>
      </div>

      <div className="overflow-x-auto rounded-lg border border-border bg-card">
        <table className="w-full min-w-[60rem] border-collapse text-sm">
          <caption className="sr-only">Pedidos programados, de la fecha más próxima a la más lejana</caption>
          <thead>
            <tr className="text-left text-xs text-muted-foreground">
              <th scope="col" className="border-b border-border px-3.5 py-2 font-medium">Lo quiere para</th>
              <th scope="col" className="border-b border-border px-2 py-2 font-medium">Pedido</th>
              <th scope="col" className="border-b border-border px-2 py-2 font-medium">Cliente</th>
              <th scope="col" className="border-b border-border px-2 py-2 font-medium">Producto</th>
              <th scope="col" className="border-b border-border px-2 py-2 text-right font-medium">Total</th>
              <th scope="col" className="border-b border-border px-2 py-2 font-medium">Lo que dijo el cliente</th>
              <th scope="col" className="border-b border-border px-2 py-2 font-medium">Asesora</th>
              <th scope="col" className="border-b border-border px-3.5 py-2">
                <span className="sr-only">Abrir</span>
              </th>
            </tr>
          </thead>
          <tbody>
            {filas.length === 0 ? (
              <tr>
                <td colSpan={8} className="px-4 py-6 text-center text-muted-foreground">
                  No hay pedidos programados. Cuando el cliente pide esperar a una fecha, en la ficha: «Novedad» y elige para cuándo lo quiere.
                </td>
              </tr>
            ) : (
              filas.map((f) => {
                const dias = diasEntre(hoy, f.fecha);
                const cerca = dias <= 7;
                return (
                  <tr key={f.ordenId} className={`border-b border-border last:border-b-0 ${dias < 0 ? "bg-primario-suave" : cerca ? "bg-primario-suave/40" : ""}`}>
                    <td className="px-3.5 py-2 whitespace-nowrap">
                      <span className="flex flex-col leading-tight">
                        <span className="font-semibold">{textoFecha(f.fecha, hoy)}</span>
                        <span className={`text-xs ${cerca ? "font-semibold text-primario" : "text-muted-foreground"}`}>{faltaTexto(f.fecha, hoy)}</span>
                      </span>
                    </td>
                    <td className="px-2 py-2">
                      <span className="flex flex-col leading-tight">
                        <span className="font-semibold text-primario">{f.numero}</span>
                        {verTienda && <span className="text-xs text-muted-foreground">{f.tienda}</span>}
                      </span>
                    </td>
                    <td className="px-2 py-2">{f.cliente ?? "—"}</td>
                    <td className="px-2 py-2">{f.producto ?? "—"}</td>
                    <td className="px-2 py-2 text-right tabular-nums">{f.total === null ? "—" : formatearMoneda(f.total, codigoPais)}</td>
                    <td className="px-2 py-2 text-muted-foreground">{f.dijo ? `«${f.dijo}»` : "—"}</td>
                    <td className="px-2 py-2">{f.asesora ?? "—"}</td>
                    <td className="px-3.5 py-2 text-right">
                      <button
                        type="button"
                        onClick={() => alAbrir(f.ordenId)}
                        aria-label={`Abrir el pedido ${f.numero}`}
                        className={`inline-flex min-h-8 items-center rounded-md border border-primario/40 bg-card px-3 text-xs font-semibold text-primario hover:bg-primario-suave ${anilloFoco}`}
                      >
                        Abrir
                      </button>
                    </td>
                  </tr>
                );
              })
            )}
          </tbody>
        </table>
      </div>
      <p className="m-0 text-xs text-muted-foreground">
        De la fecha más próxima a la más lejana; los que ya pasaron su fecha salen arriba. No dependen del periodo elegido. Al confirmarlo sale de la lista y cuenta como recuperado; si se anula, como perdido.
      </p>
    </div>
  );
}
