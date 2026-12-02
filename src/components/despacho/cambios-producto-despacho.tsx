"use client";

import Link from "next/link";
import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { claseTdLista, claseThLista } from "@/components/panel/piezas-panel";
import { anilloFoco, fieldClassSm } from "@/components/ui/field";
import { useToast } from "@/components/ui/toast";
import { marcarCambioDespachado, recibirRetiroCambio } from "@/app/(app)/tienda-pedidos/cambio-actions";
import type { CambioVista } from "@/lib/tienda/cambios-producto-datos";

// Despacho › Cambios de producto (2 dic 2026, prototipo aprobado): los pedidos de cambio que faltan, con lo que se entrega, lo que se retira y lo que se
// cobra. Despacho imprime el ticket (#1987-C1), marca la salida (con guía si va por Servientrega) y, cuando llega el original, «Retiro recibido».
// El reparto en Envíos Delivery se programa desde la solicitud de Cambios y reembolsos (mismo número), como cualquier cambio.

const plata = (n: number) => `$${n.toFixed(2)}`;
const boton = `inline-flex min-h-8 items-center rounded-md border px-2.5 text-xs font-semibold ${anilloFoco}`;

export function CambiosProductoDespacho({ cambios, puedeEscribir }: { cambios: CambioVista[]; puedeEscribir: boolean }) {
  if (!cambios.length) return <p className="m-0 rounded-lg border border-border bg-card px-4 py-6 text-center text-sm text-muted-foreground">No hay cambios de producto por despachar ni retiros pendientes.</p>;
  return (
    <div className="flex flex-col gap-3">
      <div className="overflow-x-auto rounded-lg border border-border bg-card">
        <table className="w-full min-w-[920px] border-collapse">
          <thead>
            <tr>
              <th scope="col" className={claseThLista}>Pedido de cambio</th>
              <th scope="col" className={claseThLista}>Cliente y zona</th>
              <th scope="col" className={claseThLista}>Entregar</th>
              <th scope="col" className={claseThLista}>Retirar</th>
              <th scope="col" className={claseThLista}>Estado</th>
              <th scope="col" className={claseThLista}>
                <span className="sr-only">Acciones</span>
              </th>
            </tr>
          </thead>
          <tbody>
            {cambios.map((c) => (
              <Fila key={c.id} c={c} puedeEscribir={puedeEscribir} />
            ))}
          </tbody>
        </table>
      </div>
      <div className="grid gap-2 text-xs text-foreground-soft md:grid-cols-3">
        <p className="m-0 rounded-md border border-border bg-primario-suave/40 px-3 py-2">
          <b className="text-foreground">Entregar.</b> Al marcar la salida se descuenta de la bodega el producto del cambio. En ciudad, prográmalo en Envíos Delivery desde su solicitud en Cambios y reembolsos (mismo número).
        </p>
        <p className="m-0 rounded-md border border-border bg-primario-suave/40 px-3 py-2">
          <b className="text-foreground">Retirar.</b> El repartidor se lleva el original al entregar. «Retiro recibido» lo suma al inventario; si llegó dañado, entra a Defectuosos.
        </p>
        <p className="m-0 rounded-md border border-border bg-primario-suave/40 px-3 py-2">
          <b className="text-foreground">Cobrar.</b> Lo que dice el ticket: el envío del cambio si fue decisión del cliente y el cargo si lo abrió. Si es falla nuestra, no se cobra nada.
        </p>
      </div>
    </div>
  );
}

function Fila({ c, puedeEscribir }: { c: CambioVista; puedeEscribir: boolean }) {
  const router = useRouter();
  const { mostrarToast } = useToast();
  const [pendiente, iniciar] = useTransition();
  const [guia, setGuia] = useState("");
  const [conGuia, setConGuia] = useState(false);
  const [retiro, setRetiro] = useState(false);
  const correr = (f: () => Promise<{ ok: true; texto: string } | { error: string }>) =>
    iniciar(async () => {
      const r = await f();
      if ("error" in r) return mostrarToast(r.error, "destructive");
      mostrarToast(r.texto);
      setConGuia(false);
      setRetiro(false);
      router.refresh();
    });
  const porDespachar = c.estadoBase === "por_despachar";
  const faltaRetiro = c.retira && !c.retiroEstado;
  return (
    <tr className="align-top">
      <td className={`${claseTdLista} !whitespace-normal`}>
        <Link href={`/tienda-pedidos/${c.ordenId}`} className={`font-bold text-primario hover:underline ${anilloFoco}`}>
          {c.numero}
        </Link>
        <span className="block text-xs text-muted-foreground">
          {c.tienda ?? ""} · {c.tipo === "mismo" ? "Mismo producto" : c.tipo === "variante" ? "Otra variante" : "Otro producto"} · {c.motivoTexto.toLowerCase()}
        </span>
        <span className={`block text-xs ${c.cobroTotal ? "font-semibold text-primario" : "text-muted-foreground"}`}>{c.cobroTotal ? `Cobrar al entregar: ${plata(c.cobroTotal)}` : "Paga la tienda"}</span>
      </td>
      <td className={`${claseTdLista} !whitespace-normal`}>
        {c.cliente?.nombre ?? "—"}
        <span className="block text-xs text-muted-foreground">{[c.zona === "interior" ? "INTERIOR" : c.zona === "ciudad" ? "CIUDAD" : null, c.cliente?.corregimiento].filter(Boolean).join(" · ")}</span>
      </td>
      <td className={`${claseTdLista} !whitespace-normal font-semibold`}>
        {c.nuevoCantidad} × {c.nuevo}
      </td>
      <td className={`${claseTdLista} !whitespace-normal`}>{c.retira ? `${c.originalCantidad} × ${c.original}` : <span className="text-muted-foreground">Nada (no se retira)</span>}</td>
      <td className={claseTdLista}>
        <span className={`rounded-full px-2 py-0.5 text-xs font-semibold ${c.estado.clave === "por_despachar" ? "bg-primario text-white" : "border border-primario/40 text-primario"}`}>{c.estado.texto}</span>
        {c.guia && <span className="mt-1 block text-xs text-muted-foreground">guía {c.guia}</span>}
      </td>
      <td className={`${claseTdLista} text-right`}>
        <div className="flex flex-col items-end gap-1.5">
          <div className="flex flex-wrap justify-end gap-1.5">
            <Link href={`/imprimir/cambio/${c.id}`} target="_blank" className={`${boton} border-border bg-card text-foreground hover:bg-primario-suave`}>
              Imprimir ticket
            </Link>
            {puedeEscribir && porDespachar && !conGuia && (
              <button type="button" disabled={pendiente} onClick={() => (c.zona === "interior" ? setConGuia(true) : correr(() => marcarCambioDespachado(c.id, null)))} className={`${boton} border-primario bg-card text-primario hover:bg-primario-suave`}>
                Marcar en ruta
              </button>
            )}
            {puedeEscribir && !porDespachar && faltaRetiro && !retiro && (
              <button type="button" disabled={pendiente} onClick={() => setRetiro(true)} className={`${boton} border-primario bg-primario text-white`}>
                Retiro recibido
              </button>
            )}
          </div>
          {conGuia && (
            <form
              onSubmit={(e) => {
                e.preventDefault();
                correr(() => marcarCambioDespachado(c.id, guia));
              }}
              className="flex items-center gap-1.5"
            >
              <label className="sr-only" htmlFor={`guia-${c.id}`}>
                Guía de Servientrega
              </label>
              <input id={`guia-${c.id}`} value={guia} onChange={(e) => setGuia(e.target.value)} placeholder="Guía (opcional)" className={`${fieldClassSm} w-36`} />
              <button type="submit" disabled={pendiente} className={`${boton} border-primario bg-primario text-white`}>
                Salió
              </button>
            </form>
          )}
          {retiro && (
            <div role="group" aria-label="Cómo volvió el original" className="flex flex-wrap justify-end gap-1.5">
              <button type="button" disabled={pendiente} onClick={() => correr(() => recibirRetiroCambio(c.id, "bueno"))} className={`${boton} border-border bg-card text-foreground hover:bg-primario-suave`}>
                Buen estado
              </button>
              <button type="button" disabled={pendiente} onClick={() => correr(() => recibirRetiroCambio(c.id, "danado"))} className={`${boton} border-border bg-card text-foreground hover:bg-primario-suave`}>
                Dañado
              </button>
              <button type="button" disabled={pendiente} onClick={() => correr(() => recibirRetiroCambio(c.id, "no_vino"))} className={`${boton} border-border bg-card text-muted-foreground hover:bg-muted`}>
                No se retiró
              </button>
            </div>
          )}
        </div>
      </td>
    </tr>
  );
}
