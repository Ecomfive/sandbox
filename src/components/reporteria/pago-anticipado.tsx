"use client";

import { useState, useTransition } from "react";
import { pasoPedidoAtc, type ResultadoGestion } from "@/app/(app)/tienda-pedidos/gestion-actions";
import { Badge } from "@/components/ui/badge";
import { anilloFoco } from "@/components/ui/field";

/**
 * «Pagado por adelantado» (22 dic 2026; desde el 27 dic, el pedido espera a Conciliación): lo marca el asesor con el pedido listo y el comprobante ya subido. Queda en espera y
 * «no acreditado»; Despacho lo ve cuando quien concilia encuentra el dinero.
 */
export function PagoAnticipado({
  ordenId,
  marcado,
  enEspera,
  puede,
  alHecho,
}: {
  ordenId: string;
  marcado: { en: string; por: string | null } | null;
  /** Conciliación todavía no ve el dinero. */
  enEspera: boolean;
  /** La persona edita el pedido y el pago sigue sin acreditar. */
  puede: boolean;
  /** Termina cuando la ficha ya muestra el cambio. */
  alHecho: (r: Extract<ResultadoGestion, { ok: true }>) => void | Promise<void>;
}) {
  const [guardando, iniciar] = useTransition();
  const [error, setError] = useState<string | null>(null);
  if (!marcado && !puede) return null;
  const cambiar = () =>
    iniciar(async () => {
      setError(null);
      const r = await pasoPedidoAtc(ordenId, marcado ? "deshacer_pago_adelantado" : "pago_adelantado", {}).catch(() => ({ error: "No se pudo guardar. Revisa tu conexión." }));
      if ("error" in r) return setError(r.error);
      await alHecho(r);
    });
  return (
    <div className="mt-3 flex flex-col gap-1.5 border-t border-border pt-3 text-sm">
      <div className="flex flex-wrap items-center gap-2">
        {marcado && (
          <>
            <Badge tone={enEspera ? "warning" : "success"}>{enEspera ? "Pagado por adelantado · en espera" : "Pagado por adelantado · acreditado"}</Badge>
            {marcado.por && <span className="text-xs text-muted-foreground">{marcado.por}</span>}
          </>
        )}
        {puede && (
          <button type="button" disabled={guardando} onClick={cambiar} className={`min-h-9 rounded-md border border-border-control bg-card px-3 text-[13px] font-medium hover:bg-muted disabled:opacity-40 ${anilloFoco}`}>
            {guardando ? "Guardando…" : marcado ? "Quitar" : "Pagado por adelantado"}
          </button>
        )}
      </div>
      <p className="m-0 text-xs text-muted-foreground">
        {!marcado
          ? "Si el cliente ya pagó por Yappy o transferencia: deja lista la dirección y la zona, sube el comprobante y pulsa el botón. El pedido espera a que Conciliación vea el dinero."
          : enEspera
            ? "Conciliación ya tiene el aviso. Despacho no ve el pedido hasta que el dinero aparezca en el banco."
            : "El dinero ya está en el banco: no se cobra al entregar."}
      </p>
      {error && (
        <p role="alert" className="m-0 text-xs text-destructive">
          {error}
        </p>
      )}
    </div>
  );
}
