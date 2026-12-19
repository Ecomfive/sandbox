"use client";

import { useRouter } from "next/navigation";
import { useState, useTransition } from "react";
import { useToast } from "@/components/ui/toast";
import { cerrarMes } from "../actions";

/**
 * «Cerrar mes»: pide una confirmación aparte (cerrar no se deshace: la marca de cada orden no cambia nunca) y dice cuántas órdenes marcó.
 */
export function BotonCerrarMes({ paisId, mes, etiqueta, entran, avisos }: { paisId: string; mes: string; etiqueta: string; entran: number; avisos: number }) {
  const router = useRouter();
  const { mostrarToast } = useToast();
  const [confirmando, setConfirmando] = useState(false);
  const [pendiente, iniciar] = useTransition();
  const [error, setError] = useState<string | null>(null);

  function cerrar() {
    setError(null);
    iniciar(async () => {
      const r = await cerrarMes({ paisId, mes });
      if (r.error) {
        setError(r.error);
        return;
      }
      mostrarToast(`Cerrado: ${r.resultado ? r.resultado.entregadas + r.resultado.devueltas + r.resultado.siniestros : 0} órdenes marcadas.`);
      setConfirmando(false);
      router.refresh();
    });
  }

  if (!confirmando) {
    return (
      <button type="button" onClick={() => setConfirmando(true)} className="h-10 rounded-md bg-accent px-5 text-sm font-medium text-accent-foreground hover:opacity-90">
        Cerrar mes
      </button>
    );
  }
  return (
    <div role="alertdialog" aria-label={`Confirmar ${etiqueta}`} className="flex max-w-xl flex-col gap-3 rounded-lg border border-border bg-card p-4">
      <p className="m-0 text-sm">
        <strong className="font-semibold">{etiqueta}:</strong> se marcarán {entran.toLocaleString("es")} órdenes con este cierre y se guardarán las cifras del mes tal como están hoy. <strong className="font-semibold">No se puede deshacer.</strong>
        {avisos > 0 && <> Todavía hay {avisos} cosas por revisar arriba; puedes cerrar igual.</>}
      </p>
      {error && (
        <p role="alert" className="m-0 text-sm text-destructive">
          {error}
        </p>
      )}
      <div className="flex flex-wrap gap-2">
        <button type="button" onClick={cerrar} disabled={pendiente} className="h-9 rounded-md bg-accent px-4 text-sm font-medium text-accent-foreground hover:opacity-90 disabled:opacity-60">
          {pendiente ? "Cerrando…" : `Sí, cerrar ${etiqueta.replace("CIERRE ", "")}`}
        </button>
        <button type="button" onClick={() => setConfirmando(false)} disabled={pendiente} className="h-9 rounded-md border border-border px-4 text-sm hover:bg-muted disabled:opacity-60">
          Cancelar
        </button>
      </div>
    </div>
  );
}
