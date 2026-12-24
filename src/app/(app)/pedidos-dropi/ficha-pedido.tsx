"use client";

import { useState, useTransition } from "react";
import { Badge } from "@/components/ui/badge";
import { Seccion } from "@/components/ui/seccion-ficha";
import { useToast } from "@/components/ui/toast";
import { Ventana } from "@/components/ui/ventana";
import { fieldClassSm } from "@/components/ui/field";
import { ETIQUETA_LLEGADA, llegadaDeDevolucion, type LlegadaDevolucion } from "@/lib/dropi/estados-grupos";
import { categoriaDeMovimiento, ETIQUETA_CATEGORIA, ETIQUETA_ESTADO_PAGO } from "@/lib/dropi/pedidos-dinero";
import { toneEstadoPedido } from "@/lib/estados-pedido";
import { formatearFecha, formatearFechaHora, formatearMoneda } from "@/lib/formato";
import { CalendarioIcon, EstadoIcon, GastoIcon, PedidoIcon, ProductoIcon } from "@/lib/nav-icons";
import { guardarSeguimientoOrden } from "./actions";
import type { FilaPedido } from "./tabla-pedidos";

function Dato({ etiqueta, children }: { etiqueta: string; children: React.ReactNode }) {
  return (
    <div className="flex flex-col gap-0.5">
      <dt className="text-xs text-muted-foreground">{etiqueta}</dt>
      <dd className="m-0 text-sm break-words">{children}</dd>
    </div>
  );
}

/**
 * La ficha de una orden de Dropi (el panel a la derecha que se abre al pulsar su número): la orden, sus productos, el dinero, todos los
 * movimientos de su billetera —aunque sean de otro mes— y lo que se anota a mano de la devolución. Lo que Dropi muestra en su ficha y
 * todavía no se lee (historial de estados, novedades, WhatsApp, garantías) no se inventa: se dice.
 */
export function FichaPedido({
  pedido,
  codigoPais,
  paisId,
  puedeEscribir,
  verCostos,
  alCerrar,
}: {
  pedido: FilaPedido | undefined;
  codigoPais: string;
  paisId: string;
  puedeEscribir: boolean;
  verCostos: boolean;
  alCerrar: () => void;
}) {
  const dinero = (v: number | null) => (v === null ? "—" : formatearMoneda(v, codigoPais));
  return (
    <Ventana
      abierto={!!pedido}
      alCerrar={alCerrar}
      lado="derecha"
      ancho="lg"
      titulo={
        pedido ? (
          <span className="flex flex-wrap items-center gap-2">
            Orden {pedido.referencia}
            <Badge tone={toneEstadoPedido(pedido.estado)}>{pedido.estado}</Badge>
          </span>
        ) : (
          "Orden"
        )
      }
    >
      {pedido && (
        <div className="flex flex-col divide-y divide-border">
          <Seccion icono={PedidoIcon} titulo="La orden">
            <dl className="m-0 grid grid-cols-2 gap-3">
              <Dato etiqueta="Fecha y hora">{pedido.fechaHora ? formatearFechaHora(pedido.fechaHora) : formatearFecha(pedido.fecha)}</Dato>
              <Dato etiqueta="Guía">{pedido.guia ?? "—"}</Dato>
              <Dato etiqueta="Transportadora">{pedido.transportadora ?? "—"}</Dato>
              <Dato etiqueta="Bodega">{pedido.bodegaTexto}</Dato>
              <Dato etiqueta="Total del pedido">{dinero(pedido.monto)}</Dato>
              <Dato etiqueta="Pago">{ETIQUETA_ESTADO_PAGO[pedido.estadoPago]}</Dato>
            </dl>
          </Seccion>

          <Seccion icono={ProductoIcon} titulo="Productos">
            {pedido.lineas.length === 0 ? (
              <p className="m-0 text-sm text-muted-foreground">Todavía no está el detalle de productos de esta orden (se completa al leerla de Dropi).</p>
            ) : (
              <ul className="m-0 flex list-none flex-col gap-2 p-0">
                {pedido.lineas.map((l, i) => (
                  <li key={i} className="flex items-start justify-between gap-3 text-sm">
                    <span className="min-w-0">
                      <span className="block break-words">{l.nombre ?? "Sin nombre"}</span>
                      <span className="text-xs text-muted-foreground">ID Dropi {l.dropiId ?? "—"} · {l.cantidad} {l.cantidad === 1 ? "unidad" : "unidades"}</span>
                    </span>
                    {verCostos && (
                      <span className={`shrink-0 tabular-nums ${l.costo === null && l.estadoCosto ? "text-warning" : ""}`}>
                        {l.costo !== null ? dinero(l.costo) : l.estadoCosto === "sin_costo" ? "Sin costo" : l.estadoCosto === "por_revisar" ? "Por revisar" : "—"}
                      </span>
                    )}
                  </li>
                ))}
              </ul>
            )}
          </Seccion>

          <Seccion icono={GastoIcon} titulo="Dinero">
            <dl className="m-0 grid grid-cols-2 gap-3">
              <Dato etiqueta="Ganancia pagada">{dinero(pedido.pagado)}{pedido.nPagos > 1 ? ` (${pedido.nPagos} pagos)` : ""}</Dato>
              <Dato etiqueta="Fecha de pago">{pedido.fechaPago ? formatearFecha(pedido.fechaPago) : "—"}</Dato>
              <Dato etiqueta="Flete cobrado">{dinero(pedido.flete)}</Dato>
              <Dato etiqueta="Flete de recolección">{dinero(pedido.recoleccion)}</Dato>
              <Dato etiqueta="Devolución de dinero">{dinero(pedido.devolucion)}</Dato>
              <Dato etiqueta="Comisión B280">{dinero(pedido.comision)}</Dato>
              {verCostos && <Dato etiqueta="Costo de producto">{pedido.costo !== null ? dinero(pedido.costo) : pedido.costoEstado ? (pedido.costoEstado === "sin_costo" ? "Sin costo" : "Por revisar") : "—"}</Dato>}
              {verCostos && <Dato etiqueta="Coste real">{dinero(pedido.costeReal)}</Dato>}
              <Dato etiqueta="Neto en la billetera">{dinero(pedido.neto)}</Dato>
            </dl>
          </Seccion>

          <Seccion icono={CalendarioIcon} titulo={`Billetera (${pedido.movimientos.length})`}>
            {pedido.movimientos.length === 0 ? (
              <p className="m-0 text-sm text-muted-foreground">Esta orden no tiene movimientos en la billetera de Dropi.</p>
            ) : (
              <ul className="m-0 flex list-none flex-col gap-2 p-0">
                {pedido.movimientos.map((m) => {
                  const salida = m.tipo.toUpperCase() === "SALIDA";
                  return (
                    <li key={m.id} className="flex items-start justify-between gap-3 text-sm">
                      <span className="min-w-0">
                        <span className="block">{ETIQUETA_CATEGORIA[categoriaDeMovimiento(m)]}</span>
                        <span className="text-xs text-muted-foreground">{formatearFecha(m.fecha)}</span>
                      </span>
                      <span className={`shrink-0 tabular-nums ${salida ? "text-destructive" : ""}`}>
                        {salida ? "−" : "+"}
                        {formatearMoneda(Math.abs(m.monto), codigoPais)}
                      </span>
                    </li>
                  );
                })}
              </ul>
            )}
          </Seccion>

          <Seccion icono={EstadoIcon} titulo="Devolución y observaciones">
            <FormularioSeguimiento key={pedido.referencia} pedido={pedido} paisId={paisId} puedeEscribir={puedeEscribir} />
            <p className="m-0 text-xs text-muted-foreground">
              El historial de estados, las novedades, los mensajes de WhatsApp y las garantías de Dropi todavía no se leen en el sistema.
            </p>
          </Seccion>
        </div>
      )}
    </Ventana>
  );
}

/** De dónde sale el «Llegó a bodega» de la ficha. */
function notaLlegada(llegada: LlegadaDevolucion, confirmada: boolean | null | undefined, dia: string | null): string {
  if (confirmada === undefined) return "Según el estado de Dropi.";
  if (llegada === "llego") return dia ? "Dropi tiene la etiqueta «Dev Confirmada por Bodega». Es el día en que el sistema la vio: Dropi no da la fecha del escaneo." : "Dropi tiene la etiqueta «Dev Confirmada por Bodega», sin decir la fecha. Ya la tenía cuando el sistema la leyó por primera vez.";
  if (llegada === "por_confirmar") return "Dropi la da por devuelta, pero no tiene la etiqueta «Dev Confirmada por Bodega». Falta escanearla o validarla con Dropi.";
  if (llegada === "sin_leer") return "Está en «Devolución», pero el sistema todavía no ha leído si la bodega la confirmó.";
  if (llegada === "a_dropi") return "Salió de la bodega de Dropi y vuelve allá.";
  return "Todavía viene de vuelta. Cambia solo cuando despacho la escanea en Dropi.";
}

function FormularioSeguimiento({ pedido, paisId, puedeEscribir }: { pedido: FilaPedido; paisId: string; puedeEscribir: boolean }) {
  const { mostrarToast } = useToast();
  const [pendiente, iniciar] = useTransition();
  const llegada = llegadaDeDevolucion(pedido.estado, pedido.bodega, pedido.devolucionConfirmada);
  const [observacion, setObservacion] = useState(pedido.observacion ?? "");
  const [error, setError] = useState<string | null>(null);

  function guardar() {
    setError(null);
    iniciar(async () => {
      const r = await guardarSeguimientoOrden({ paisId, referencia: pedido.referencia, observacion });
      if (r.error) setError(r.error);
      else mostrarToast("Anotado.");
    });
  }

  return (
    <div className="flex flex-col gap-3">
      {llegada && (
        <Dato etiqueta="Llegó a bodega">
          {ETIQUETA_LLEGADA[llegada]}
          {llegada === "llego" && pedido.devolucionConfirmadaDia ? `, confirmada el ${formatearFecha(pedido.devolucionConfirmadaDia)}` : ""}
          <span className="block text-xs text-muted-foreground">{notaLlegada(llegada, pedido.devolucionConfirmada, pedido.devolucionConfirmadaDia)}</span>
        </Dato>
      )}
      <label className="flex flex-col gap-1 text-xs text-muted-foreground">
        Observación
        <textarea value={observacion} onChange={(e) => setObservacion(e.target.value)} disabled={!puedeEscribir || pendiente} rows={3} maxLength={1000} className={`${fieldClassSm} h-auto py-1.5`} />
      </label>
      {error && (
        <p role="alert" className="m-0 text-sm text-destructive">
          {error}
        </p>
      )}
      {puedeEscribir ? (
        <button type="button" onClick={guardar} disabled={pendiente} className="h-9 self-start rounded-md bg-accent px-4 text-sm font-medium text-accent-foreground hover:opacity-90 disabled:opacity-60">
          {pendiente ? "Guardando…" : "Guardar"}
        </button>
      ) : (
        <p className="m-0 text-xs text-muted-foreground">Solo puedes verlo: tu acceso a Pedidos Dropi es de lectura.</p>
      )}
    </div>
  );
}
