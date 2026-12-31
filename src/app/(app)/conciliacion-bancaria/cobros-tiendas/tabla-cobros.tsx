"use client";

import Link from "next/link";
import type { ReactNode } from "react";
import { TablaRep, type ColumnaRep } from "@/app/(app)/tienda-reporteria/tabla-rep";
import { usePuedeAbrir } from "@/components/modulos-contexto";
import { fieldClassSm } from "@/components/ui/field";
import { plata } from "@/lib/conciliacion/cobros-tiendas";
import type { ComprobanteVista } from "@/lib/conciliacion/cobros-tiendas-datos";
import { ESTADO_FILA, origenDeFila, type FilaCobro } from "@/lib/conciliacion/cobros-vista";
import { anotarDescargaBancos } from "../registro-actions";
import { claseBoton, claseEnlace, EstadoDeFila } from "./piezas";

const dia = (iso: string) => `${iso.slice(8, 10)}/${iso.slice(5, 7)}`;
/** Con más, la celda dice cuántos y se ven al abrir la fila (los depósitos traen decenas). */
const PEDIDOS_A_LA_VISTA = 4;

/** La misma tabla para el banco, Yappy y MiPOS. */
export function TablaCobros({ filas, comprobantes, texto, alBuscar, vacio, puedeEscribir, alAbrir }: { filas: FilaCobro[]; comprobantes: ReadonlyMap<string, ComprobanteVista>; texto: string; alBuscar: (t: string) => void; vacio: string; puedeEscribir: boolean; alAbrir: (id: string, mano: boolean) => void }) {
  const abreCierres = usePuedeAbrir("despacho-ciudad-control");
  const abrePedidos = usePuedeAbrir("tienda-pedidos");

  // El enlace lleva a donde se concilió: el cierre, la ficha del pedido o el detalle de la fila, que trae su comprobante y su informe.
  const enlace = (f: FilaCobro, contenido: ReactNode, nombre?: string) => {
    const o = origenDeFila(f, comprobantes);
    const href = o.a === "cierre" && abreCierres ? `/despacho-ciudad/cierre/${o.cierreId}` : o.a === "pedido" && abrePedidos ? `/tienda-pedidos?pedido=${o.ordenId}` : null;
    return href ? (
      <Link href={href} aria-label={nombre} className={claseEnlace}>
        {contenido}
      </Link>
    ) : (
      <button type="button" onClick={() => alAbrir(f.id, false)} aria-label={nombre} className={`${claseEnlace} text-left`}>
        {contenido}
      </button>
    );
  };
  const pedidos = (f: FilaCobro): ReactNode => {
    if (f.pedidos.length > PEDIDOS_A_LA_VISTA)
      return (
        <button type="button" onClick={() => alAbrir(f.id, false)} className={`${claseEnlace} whitespace-nowrap`}>
          {f.pedidos.length} pedidos
        </button>
      );
    if (f.pedidos.length)
      return (
        <span className="flex flex-col items-start gap-0.5">
          {f.pedidos.map((p) => (
            <span key={p.ordenId} className="whitespace-nowrap">
              {f.estado === "sistema" ? (
                enlace(f, `#${p.numero}`, `Pedido ${p.numero}: ver con qué se concilió`)
              ) : abrePedidos ? (
                <Link href={`/tienda-pedidos?pedido=${p.ordenId}`} className={claseEnlace}>
                  #{p.numero}
                </Link>
              ) : (
                `#${p.numero}`
              )}
            </span>
          ))}
        </span>
      );
    if (f.estado !== "por_revisar" || !puedeEscribir || (f.transaccion && !f.transaccion.lineaId)) return "—";
    return (
      <button type="button" onClick={() => alAbrir(f.id, true)} aria-label={`Conciliar a mano ${plata(f.monto)} del ${dia(f.fecha)}`} className={claseBoton}>
        Conciliar a mano
      </button>
    );
  };

  const columnas: ColumnaRep<FilaCobro>[] = [
    {
      id: "fecha",
      titulo: "Fecha",
      valor: (f) => f.fecha,
      celda: (f) => (
        <button type="button" onClick={() => alAbrir(f.id, false)} aria-label={`Abrir ${f.de}, ${plata(f.monto)} del ${dia(f.fecha)}`} className={`${claseEnlace} whitespace-nowrap tabular-nums`}>
          {dia(f.fecha)} {f.hora ?? ""}
        </button>
      ),
    },
    { id: "de", titulo: "De dónde viene", valor: (f) => f.de },
    { id: "referencia", titulo: "Referencia", valor: (f) => f.referencia, celda: (f) => <span className="break-words">{f.referencia ?? "—"}</span> },
    { id: "tarjeta", titulo: "Tarjeta", valor: (f) => f.tarjeta, celda: (f) => <span className="whitespace-nowrap">{f.tarjeta ? `•••• ${f.tarjeta}` : "—"}</span> },
    { id: "monto", titulo: "Monto", valor: (f) => f.monto, celda: (f) => <b className="font-semibold">{plata(f.monto)}</b>, derecha: true },
    { id: "pedido", titulo: "Pedido", valor: (f) => f.pedidos.map((p) => `#${p.numero}`).join(", ") || null, celda: pedidos },
    { id: "tienda", titulo: "Tienda", valor: (f) => f.tienda },
    { id: "estado", titulo: "Estado", valor: (f) => ESTADO_FILA[f.estado], celda: (f) => <EstadoDeFila estado={f.estado} /> },
    { id: "nota", titulo: "Nota", valor: (f) => f.nota, celda: (f) => <span className="block min-w-40 break-words">{f.nota ?? "—"}</span> },
    { id: "observacion", titulo: "Observación", valor: (f) => f.observacion, celda: (f) => <span className="block min-w-48 break-words">{!f.observacion ? "—" : f.estado === "sistema" ? enlace(f, f.observacion) : f.observacion}</span> },
  ];
  return (
    <TablaRep
      clave="cobros-de-tiendas"
      etiqueta="Cobros de tiendas"
      antesDeDescargar={async (formato, n) => (await anotarDescargaBancos("Cobros de tiendas", formato, n)).ok}
      filas={filas}
      columnas={columnas}
      llave={(f) => f.id}
      vacio={vacio}
      alAbrir={(f) => alAbrir(f.id, false)}
      extra={
        <input
          type="search"
          value={texto}
          onChange={(e) => alBuscar(e.target.value)}
          aria-label="Buscar por referencia, confirmación, monto o pedido"
          placeholder="Referencia, monto o pedido"
          className={`min-h-9 w-72 max-w-full ${fieldClassSm}`}
        />
      }
    />
  );
}
