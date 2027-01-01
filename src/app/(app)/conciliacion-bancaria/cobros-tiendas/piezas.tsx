"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useState, type FormEvent, type ReactNode } from "react";
import { Button } from "@/components/ui/button";
import { usePuedeAbrir } from "@/components/modulos-contexto";
import { Badge, type Tone } from "@/components/ui/badge";
import { anilloFoco, fieldClass, labelClass } from "@/components/ui/field";
import { useToast } from "@/components/ui/toast";
import { VisorImagen } from "@/components/ui/visor-imagen";
import { centavos, MINIMO_PROPINA, plata } from "@/lib/conciliacion/cobros-tiendas";
import { ESTADO_FILA, type ComoDiferencia, type EstadoFila } from "@/lib/conciliacion/cobros-vista";
import type { PedidoVista } from "@/lib/conciliacion/cobros-tiendas-datos";
import { cerrarPagoIncompleto, marcarPropinaCobro, verComprobanteCobro } from "./actions";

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

const OPCIONES: Record<ComoDiferencia, [string, string]> = {
  propina: ["Es propina para el repartidor", "No cuenta como venta. Se le paga en su semana."],
  parcial: ["Es un pago del pedido: falta el resto", "Queda «Pago incompleto» hasta que entre lo que falta."],
  diferencia: ["Es otra diferencia", "Se acepta y el pedido queda completo. Explícala en la observación."],
};
/** Qué es lo que entró de más o de menos en un pedido (31 dic 2026, pedido de María José). */
export function ElegirDiferencia({ opciones, valor, alElegir }: { opciones: ComoDiferencia[]; valor: ComoDiferencia | null; alElegir: (c: ComoDiferencia) => void }) {
  return (
    <fieldset className="m-0 flex flex-col gap-2 border-0 p-0">
      <legend className={`mb-1 p-0 ${labelClass}`}>Qué es la diferencia</legend>
      {opciones.map((o) => (
        <label key={o} className={`flex min-h-11 cursor-pointer items-start gap-2 rounded-md border px-3 py-2 text-sm ${valor === o ? "border-foreground bg-muted" : "border-border-control bg-card"}`}>
          <input type="radio" name="como" value={o} required checked={valor === o} onChange={() => alElegir(o)} className="mt-1" />
          <span className="flex flex-col">
            <span className="font-medium">{OPCIONES[o][0]}</span>
            <span className="text-muted-foreground">{OPCIONES[o][1]}</span>
          </span>
        </label>
      ))}
    </fieldset>
  );
}

const estadoDePago = (p: PedidoVista) => (p.propuesto ? "" : p.error ? `Sin acreditar: ${p.error}` : p.parcial ? `Pago incompleto: faltan ${plata(p.falta)}` : p.pagado ? "Acreditado y pagado" : p.acreditado ? "Acreditado" : "Falta acreditarlo en Shopify");
const semana = (iso: string) => `${iso.slice(8, 10)}/${iso.slice(5, 7)}`;

/** La propina de un pago y, para quien concilia, marcarla, quitarla o aceptar un pago incompleto. */
function AccionesDePago({ p }: { p: PedidoVista }) {
  const [pidiendo, setPidiendo] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [enviando, setEnviando] = useState(false);
  const { mostrarToast } = useToast();
  const router = useRouter();
  async function mandar(accion: Promise<{ error: string } | { ok: true }>, hecho: string) {
    setEnviando(true);
    setError(null);
    const r = await accion.catch(() => ({ error: "Se cortó la conexión. Vuelve a intentarlo." }));
    setEnviando(false);
    if ("error" in r) return setError(r.error);
    setPidiendo(false);
    mostrarToast(hecho, "success");
    router.refresh();
  }
  function aceptar(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    void mandar(cerrarPagoIncompleto(p.id, String(new FormData(e.currentTarget).get("motivo") ?? "")), `#${p.numero} quedó completo.`);
  }
  const deMas = centavos(p.cobrado) - centavos(p.esperado) >= centavos(MINIMO_PROPINA);
  if (!deMas && !p.propina && !p.parcial) return null;
  return (
    <div className="mt-1.5 flex flex-col items-start gap-2">
      {deMas && !p.propina && (
        <button type="button" disabled={enviando} onClick={() => mandar(marcarPropinaCobro(p.id, true), "Quedó como propina: no cuenta como venta.")} className={claseBoton}>
          Lo de más es propina
        </button>
      )}
      {p.propina > 0 && (
        <button type="button" disabled={enviando} onClick={() => mandar(marcarPropinaCobro(p.id, false), "Ya no es propina.")} className={claseBoton}>
          No es propina
        </button>
      )}
      {p.parcial && !pidiendo && (
        <button type="button" onClick={() => setPidiendo(true)} className={claseBoton}>
          El resto no va a entrar
        </button>
      )}
      {pidiendo && (
        <form onSubmit={aceptar} className="flex w-full flex-col gap-2">
          <label className="flex flex-col gap-1">
            <span className={labelClass}>Por qué se acepta con {plata(p.falta)} menos</span>
            <textarea name="motivo" required maxLength={300} rows={2} className={fieldClass} />
          </label>
          <span className="flex justify-end gap-2">
            <button type="button" onClick={() => setPidiendo(false)} disabled={enviando} className={`min-h-10 rounded-md px-3 text-sm text-muted-foreground hover:text-foreground ${anilloFoco}`}>
              Cancelar
            </button>
            <Button type="submit" disabled={enviando}>{enviando ? "Guardando…" : "Aceptar"}</Button>
          </span>
        </form>
      )}
      {error && <p role="alert" className="m-0 text-sm text-destructive">{error}</p>}
    </div>
  );
}

/** Los pagos de una línea o de una transacción: lo que vale el pedido, lo que entró y la diferencia. La propina va aparte: no es venta. */
export function TablaPedidos({ pedidos, titulo, puedeEscribir = false }: { pedidos: PedidoVista[]; titulo: string; puedeEscribir?: boolean }) {
  const propina = pedidos.reduce((t, p) => t + p.propina, 0);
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
              <tr key={p.id} className="border-t border-border/60 align-top">
                <td className="py-2 pr-2">
                  <span className="font-medium">#{p.numero}</span> <span className="text-muted-foreground">{p.tienda}</span>
                  <EnlacesPedido p={p} />
                  <span className={`block text-xs ${p.error ? "text-destructive" : p.parcial && !p.propuesto ? "font-medium" : "text-muted-foreground"}`}>{estadoDePago(p)}</span>
                  {p.propina > 0 && !p.propuesto && (
                    <span className="block text-xs text-muted-foreground">
                      {plata(p.propina)} de propina {p.propinaPara ? `para ${p.propinaPara}${p.propinaSemana ? `, semana del ${semana(p.propinaSemana)}` : ""}` : "sin repartidor todavía"}
                    </span>
                  )}
                  {puedeEscribir && !p.propuesto && <AccionesDePago p={p} />}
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
            {propina > 0 && (
              <tr>
                <th scope="row" className="pb-2 pr-2 text-left font-normal">Propina del repartidor</th>
                <td />
                <td className="px-2 pb-2 text-right tabular-nums">{plata(propina)}</td>
                <td />
              </tr>
            )}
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
