"use client";

import { useEffect, useState, useTransition } from "react";
import { marcarPagoAnticipado, pagoAnticipadoDe } from "@/app/(app)/tienda-reporteria/actions";
import { Badge } from "@/components/ui/badge";
import { anilloFoco } from "@/components/ui/field";
import { useToast } from "@/components/ui/toast";

/** «Pagado anticipado» (22 dic 2026): lo marca el asesor con el comprobante ya subido. Es distinto de «Pagado»: quien concilia todavía tiene que acreditarlo. */
export function PagoAnticipado({ ordenId }: { ordenId: string }) {
  const [dato, setDato] = useState<{ por: string | null; puede: boolean } | null>(null);
  const [guardando, iniciar] = useTransition();
  const { mostrarToast } = useToast();
  useEffect(() => {
    let vigente = true;
    pagoAnticipadoDe(ordenId)
      .catch(() => null)
      .then((d) => vigente && setDato(d));
    return () => {
      vigente = false;
    };
  }, [ordenId]);
  if (!dato || (!dato.por && !dato.puede)) return null;
  const cambiar = () =>
    iniciar(async () => {
      const poner = !dato.por;
      const r = await marcarPagoAnticipado(ordenId, poner).catch(() => ({ error: "No se pudo guardar. Revisa tu conexión." }));
      if (r.error) return mostrarToast(r.error, "destructive");
      mostrarToast(poner ? "Marcado como pagado anticipado." : "Se quitó el pago anticipado.");
      setDato(await pagoAnticipadoDe(ordenId).catch(() => null));
    });
  return (
    <div className="flex flex-wrap items-center gap-2 text-sm">
      {dato.por && (
        <>
          <Badge tone="azul">Pagado anticipado</Badge>
          <span className="text-xs text-muted-foreground">{dato.por}</span>
        </>
      )}
      {dato.puede && (
        <button type="button" disabled={guardando} onClick={cambiar} className={`min-h-9 rounded-md border border-border-control bg-card px-3 text-[13px] font-medium hover:bg-muted disabled:opacity-40 ${anilloFoco}`}>
          {guardando ? "Guardando…" : dato.por ? "Quitar" : "Marcar pagado anticipado"}
        </button>
      )}
    </div>
  );
}
