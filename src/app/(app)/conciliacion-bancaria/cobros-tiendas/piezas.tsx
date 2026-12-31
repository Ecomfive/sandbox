"use client";

import Link from "next/link";
import { useState, type ReactNode } from "react";
import { usePuedeAbrir } from "@/components/modulos-contexto";
import { Badge, type Tone } from "@/components/ui/badge";
import { anilloFoco } from "@/components/ui/field";
import { useToast } from "@/components/ui/toast";
import { VisorImagen } from "@/components/ui/visor-imagen";
import { plata } from "@/lib/conciliacion/cobros-tiendas";
import { ESTADO_FILA, type EstadoFila } from "@/lib/conciliacion/cobros-vista";
import type { PedidoVista } from "@/lib/conciliacion/cobros-tiendas-datos";
import { verComprobanteCobro } from "./actions";

const TONO_FILA: Record<EstadoFila, Tone> = { por_revisar: "warning", sistema: "success", manual: "azul" };
export const EstadoDeFila = ({ estado }: { estado: EstadoFila }) => <Badge tone={TONO_FILA[estado]}>{ESTADO_FILA[estado]}</Badge>;

export const ORIGEN_COMPROBANTE = { cierre: "Cierre del repartidor", reparto: "Lo subió el repartidor", asesor: "Lo subió el asesor", servientrega: "Consulta de Servientrega" } as const;
export const claseBoton = `min-h-9 rounded-md border border-border-control bg-card px-3 text-[13px] font-medium hover:bg-muted disabled:opacity-50 ${anilloFoco}`;
export const claseEnlace = `rounded font-medium text-primario underline-offset-2 hover:underline ${anilloFoco}`;

/** Abre la imagen del comprobante encima; un PDF, en otra pestaña. */
export function VerComprobante({ id, nombre, pdf }: { id: string; nombre: string; pdf: boolean }) {
  const [src, setSrc] = useState<string | null>(null);
  const [abriendo, setAbriendo] = useState(false);
  const { mostrarToast } = useToast();
  async function abrir() {
    // Un PDF va en otra pestaña, que se abre en el clic: después de esperar al servidor el navegador la bloquearía.
    const pestana = pdf ? window.open("", "_blank") : null;
    setAbriendo(true);
    try {
      const r = await verComprobanteCobro(id);
      if ("error" in r) {
        pestana?.close();
        mostrarToast(r.error, "destructive");
      } else if (r.esPdf) {
        if (pestana) {
          pestana.opener = null;
          pestana.location.href = r.url;
        } else if (!window.open(r.url, "_blank", "noopener")) mostrarToast("El navegador bloqueó la pestaña. Permite las ventanas de este sitio y vuelve a pulsar.", "info");
      } else {
        pestana?.close();
        setSrc(r.url);
      }
    } catch {
      pestana?.close();
      mostrarToast("No se pudo abrir el comprobante.", "destructive");
    } finally {
      setAbriendo(false);
    }
  }
  return (
    <>
      <button type="button" onClick={abrir} disabled={abriendo} className={claseBoton}>
        {abriendo ? "Abriendo…" : "Ver comprobante"}
        <span className="sr-only"> de {nombre}</span>
      </button>
      <VisorImagen src={src} alt={`Comprobante de ${nombre}`} onClose={() => setSrc(null)} />
    </>
  );
}

/** Los dos lugares donde se sigue un pedido: la Reportería y Pedidos de tienda. */
export function EnlacesPedido({ p }: { p: Pick<PedidoVista, "ordenId" | "numero" | "unidadId" | "mes"> }) {
  const reporteria = usePuedeAbrir("tienda-reporteria-acreditar");
  const reporteriaToda = usePuedeAbrir("tienda-reporteria");
  const pedidos = usePuedeAbrir("tienda-pedidos");
  return (
    <span className="flex flex-wrap gap-x-3 gap-y-1 text-xs">
      {(reporteria || reporteriaToda) && (
        <Link href={`/tienda-reporteria/cobros?tienda=${p.unidadId}&mes=${p.mes}&pedido=${p.ordenId}`} className={claseEnlace} aria-label={`Pedido ${p.numero} en la Reportería`}>
          Reportería
        </Link>
      )}
      {pedidos && (
        <Link href={`/tienda-pedidos?pedido=${p.ordenId}`} className={claseEnlace} aria-label={`Pedido ${p.numero} en Pedidos de tienda`}>
          Pedido
        </Link>
      )}
    </span>
  );
}

export function Bloque({ titulo, children }: { titulo: string; children: ReactNode }) {
  return (
    <section className="flex flex-col gap-2 border-t border-border px-4 py-3">
      <h3 className="m-0 text-sm font-semibold">{titulo}</h3>
      {children}
    </section>
  );
}

export const dato = (etiqueta: string, valor: ReactNode) =>
  valor ? (
    <div key={etiqueta} className="flex justify-between gap-3">
      <dt className="text-muted-foreground">{etiqueta}</dt>
      <dd className="m-0 min-w-0 text-right break-words">{valor}</dd>
    </div>
  ) : null;

/** Los pedidos de una línea o de una transacción: lo esperado, lo cobrado y la diferencia. */
export function TablaPedidos({ pedidos, titulo }: { pedidos: PedidoVista[]; titulo: string }) {
  const esperado = pedidos.reduce((t, p) => t + p.esperado, 0);
  const cobrado = pedidos.reduce((t, p) => t + p.cobrado, 0);
  return (
    <Bloque titulo={`${titulo} (${pedidos.length})`}>
      <div className="overflow-x-auto" tabIndex={0} role="region" aria-label="Pedidos de esta línea">
        <table className="w-full text-sm">
          <thead>
            <tr className="text-xs text-muted-foreground">
              <th scope="col" className="py-1 pr-2 text-left font-medium">Pedido</th>
              <th scope="col" className="px-2 py-1 text-right font-medium">Esperado</th>
              <th scope="col" className="px-2 py-1 text-right font-medium">Cobrado</th>
              <th scope="col" className="py-1 pl-2 text-right font-medium">Diferencia</th>
            </tr>
          </thead>
          <tbody>
            {pedidos.map((p) => (
              <tr key={p.ordenId} className="border-t border-border/60 align-top">
                <td className="py-2 pr-2">
                  <span className="font-medium">#{p.numero}</span> <span className="text-muted-foreground">{p.tienda}</span>
                  <EnlacesPedido p={p} />
                  <span className={`block text-xs ${p.error ? "text-destructive" : "text-muted-foreground"}`}>{p.propuesto ? "" : p.error ? `Sin acreditar: ${p.error}` : p.pagado ? "Acreditado y pagado" : p.acreditado ? "Acreditado" : "Falta acreditarlo en Shopify"}</span>
                </td>
                <td className="px-2 py-2 text-right tabular-nums">{plata(p.esperado)}</td>
                <td className="px-2 py-2 text-right tabular-nums">{plata(p.cobrado)}</td>
                <Diferencia n={p.cobrado - p.esperado} />
              </tr>
            ))}
          </tbody>
          <tfoot>
            <tr className="border-t border-border font-semibold">
              <th scope="row" className="py-2 pr-2 text-left">Total</th>
              <td className="px-2 py-2 text-right tabular-nums">{plata(esperado)}</td>
              <td className="px-2 py-2 text-right tabular-nums">{plata(cobrado)}</td>
              <Diferencia n={cobrado - esperado} />
            </tr>
          </tfoot>
        </table>
      </div>
    </Bloque>
  );
}

function Diferencia({ n }: { n: number }) {
  const c = Math.round(n * 100) / 100;
  return <td className={`py-2 pl-2 text-right tabular-nums ${c ? "font-medium text-destructive" : "text-muted-foreground"}`}>{c ? `${c > 0 ? "+" : "−"}${plata(Math.abs(c))}` : "—"}</td>;
}
