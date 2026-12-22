"use client";

import { useState, useTransition } from "react";
import { anilloFoco, fieldClassSm } from "@/components/ui/field";
import { useToast } from "@/components/ui/toast";
import { useMomento } from "@/components/ui/fecha-hora";
import { formatearFecha } from "@/lib/formato";
import type { NovedadDeOrden } from "@/lib/tienda/novedades-servientrega-datos";
import { marcarNovedadGestionada } from "../novedad-actions";
import { BotonAbrirSiscore } from "./abrir-siscore";
import { useReleerPedido } from "./recargar-ficha";

/**
 * La novedad de Servientrega del pedido, arriba de la ficha (1 dic 2026, pedido de Beatriz: que las asesoras la vean en rojo). Mientras nadie la gestiona
 * sale en rojo con «Ya la gestioné» (pide qué se hizo, que queda en la cronología); gestionada, en gris con quién y cuándo.
 */
export function NovedadServientrega({ ordenId, novedad, puedeEscribir }: { ordenId: string; novedad: NovedadDeOrden; puedeEscribir: boolean }) {
  const momento = useMomento();
  const releer = useReleerPedido();
  const { mostrarToast } = useToast();
  const [abierto, setAbierto] = useState(false);
  const [nota, setNota] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [pendiente, iniciar] = useTransition();
  const cuando = novedad.fecha ? ` · ${formatearFecha(novedad.fecha)}` : "";

  if (!novedad.pendiente) {
    const g = novedad.gestionada;
    return (
      <div role="status" className="flex flex-wrap items-center justify-between gap-2 border-b border-border bg-card px-4 py-2 text-xs text-muted-foreground">
        <p className="m-0 min-w-0 flex-1">
          <b>Novedad de Servientrega gestionada</b>
          {g?.por ? ` por ${g.por}` : ""}
          {g?.en ? ` (${momento(g.en)})` : ""}: {novedad.texto}
          {cuando}
        </p>
        <BotonAbrirSiscore guia={novedad.guia} variante="entrega" />
      </div>
    );
  }

  function guardar(e: React.FormEvent) {
    e.preventDefault();
    setError(null);
    iniciar(async () => {
      const r = await marcarNovedadGestionada(ordenId, nota);
      if ("error" in r) {
        setError(r.error);
        return;
      }
      setAbierto(false);
      setNota("");
      mostrarToast("Novedad gestionada: quedó en la cronología");
      await releer();
    });
  }

  return (
    <div role="alert" className="flex flex-col gap-2 border-b border-destructive/30 bg-destructive-soft px-4 py-2.5 text-xs text-destructive">
      <div className="flex flex-wrap items-center gap-2">
        <span className="min-w-0 flex-1">
          <b>Novedad de Servientrega:</b> {novedad.texto}
          {cuando} · guía {novedad.guia}
        </span>
        <BotonAbrirSiscore guia={novedad.guia} variante="novedad" />
        {puedeEscribir && !abierto && (
          <button
            type="button"
            onClick={() => setAbierto(true)}
            className={`inline-flex min-h-7 items-center rounded-md border border-destructive/40 bg-card px-2.5 font-semibold text-destructive hover:bg-destructive-soft ${anilloFoco}`}
          >
            Ya la gestioné
          </button>
        )}
      </div>
      {abierto && (
        <form onSubmit={guardar} className="flex flex-wrap items-center gap-2 text-foreground">
          <label className="sr-only" htmlFor={`novedad-${ordenId}`}>
            Qué hiciste con la novedad
          </label>
          <input
            id={`novedad-${ordenId}`}
            type="text"
            required
            minLength={5}
            maxLength={500}
            autoFocus
            value={nota}
            onChange={(e) => setNota(e.target.value)}
            placeholder="Ej.: hablé con el cliente, recibe mañana en la tarde"
            className={`${fieldClassSm} min-w-0 flex-1 basis-60`}
          />
          <button type="submit" disabled={pendiente} className={`inline-flex min-h-7 items-center rounded-md bg-primario px-2.5 font-semibold text-white disabled:opacity-40 ${anilloFoco}`}>
            {pendiente ? "Guardando…" : "Guardar"}
          </button>
          <button type="button" disabled={pendiente} onClick={() => { setAbierto(false); setError(null); }} className={`inline-flex min-h-7 items-center rounded-md px-2 text-muted-foreground hover:text-foreground ${anilloFoco}`}>
            Cancelar
          </button>
        </form>
      )}
      {error && <p className="m-0 font-medium">{error}</p>}
    </div>
  );
}
