"use client";

import { useState, useTransition } from "react";
import { pasoPedidoAtc, type ResultadoGestion } from "@/app/(app)/tienda-pedidos/gestion-actions";
import { Badge } from "@/components/ui/badge";
import { anilloFoco } from "@/components/ui/field";

/**
 * «Pagado anticipado» (22 dic 2026; desde el 26 dic, el único botón del pago por adelantado): lo marca la asesora con el comprobante ya subido. El pedido deja de cobrarse al
 * entregar y en Shopify queda «no acreditado»: quien concilia todavía tiene que ver el dinero.
 */
export function PagoAnticipado({
  ordenId,
  marcado,
  puede,
  alHecho,
}: {
  ordenId: string;
  marcado: { en: string; por: string | null } | null;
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
            <Badge tone="azul">Pagado anticipado</Badge>
            {marcado.por && <span className="text-xs text-muted-foreground">{marcado.por}</span>}
          </>
        )}
        {puede && (
          <button type="button" disabled={guardando} onClick={cambiar} className={`min-h-9 rounded-md border border-border-control bg-card px-3 text-[13px] font-medium hover:bg-muted disabled:opacity-40 ${anilloFoco}`}>
            {guardando ? "Guardando…" : marcado ? "Quitar" : "Marcar pagado anticipado"}
          </button>
        )}
      </div>
      <p className="m-0 text-xs text-muted-foreground">
        {marcado ? "No se cobra al entregar. Falta que Finanzas vea el dinero en el banco." : "Si el cliente ya pagó por Yappy o transferencia: sube el comprobante y márcalo. Despacho y el repartidor verán que no se cobra."}
      </p>
      {error && (
        <p role="alert" className="m-0 text-xs text-destructive">
          {error}
        </p>
      )}
    </div>
  );
}
