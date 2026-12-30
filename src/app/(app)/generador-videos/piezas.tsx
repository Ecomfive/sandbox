"use client";
/* eslint-disable @next/next/no-img-element -- enlaces firmados de Storage */

import { useState } from "react";
import type { Tone } from "@/components/ui/badge";
import { dolares, type EstadoVideo } from "@/lib/videos/videos";
import type { GastoVista } from "./datos";

export const TONO_VIDEO: Record<EstadoVideo, Tone> = { idea: "neutral", en_cola: "neutral", haciendose: "neutral", listo: "azul", aprobado: "success", descartado: "neutral", detenido: "warning", error: "destructive" };

/** Lo gastado del mes contra su tope. */
export function GastoMes({ gasto }: { gasto: GastoVista }) {
  const parte = gasto.topeMes > 0 ? Math.min(100, (gasto.gastado / gasto.topeMes) * 100) : 100;
  return (
    <div className="flex items-center gap-2 text-sm text-muted-foreground tabular-nums">
      <span aria-hidden="true" className="h-1.5 w-24 overflow-hidden rounded-full bg-border">
        <span className={`block h-full rounded-full ${parte >= 90 ? "bg-warning" : "bg-primario"}`} style={{ width: `${parte}%` }} />
      </span>
      {dolares(gasto.gastado)} de {dolares(gasto.topeMes)} este mes
    </div>
  );
}

/** Una imagen que no parpadea: los enlaces cambian cada vez que la página se actualiza, y la imagen es la misma. Se usa con `key` = su ruta. */
export function ImagenFija({ src, alt = "", className }: { src: string; alt?: string; className?: string }) {
  const [fija] = useState(src);
  return <img src={fija} alt={alt} loading="lazy" className={className} />;
}

export const Titulo = ({ id, texto, nota }: { id: string; texto: string; nota?: string }) => (
  <div className="flex flex-wrap items-baseline gap-x-3 gap-y-0.5">
    <h2 id={id} className="text-base font-semibold">
      {texto}
    </h2>
    {nota && <span className="text-sm text-muted-foreground">{nota}</span>}
  </div>
);

export function FaltaMigracion() {
  return (
    <p role="alert" className="rounded-lg border border-border bg-card px-4 py-3 text-sm text-destructive">
      Faltan migraciones en Supabase para usar el Generador de videos: corre la 1235 y la 1237.
    </p>
  );
}
