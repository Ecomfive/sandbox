"use client";

import { useRef, useState, useTransition } from "react";
import { anilloFoco } from "@/components/ui/field";
import { leerMeta } from "@/lib/desempeno/proveeduria";
import { guardarMeta } from "./metas-actions";

const escribir = (n: number | null) => (n === null ? "" : n.toLocaleString("es-PA"));

/** La meta de unidades netas de un país. Se guarda con Enter o al salir del campo; vacía, se quita la de ese mes. */
export function CampoMeta({ pais, nombre, mes, netas, editable }: { pais: string; nombre: string; mes: string; netas: number | null; editable: boolean }) {
  const [texto, setTexto] = useState(escribir(netas));
  const [error, setError] = useState<string | null>(null);
  const [guardando, empezar] = useTransition();
  const guardado = useRef(netas);
  if (!editable) return <>{netas === null ? "—" : escribir(netas)}</>;
  const guardar = () => {
    const leida = leerMeta(texto);
    if ("error" in leida) return setError(leida.error);
    setError(null);
    setTexto(escribir(leida.netas));
    if (leida.netas === guardado.current) return;
    empezar(async () => {
      const r = await guardarMeta(pais, mes, texto).catch(() => ({ error: "No se pudo guardar la meta. Revisa la conexión." }));
      if (r.error) setError(r.error);
      else guardado.current = leida.netas;
    });
  };
  return (
    <span className="inline-flex flex-col items-end gap-0.5">
      <input
        value={texto}
        inputMode="numeric"
        placeholder="Sin meta"
        aria-label={`Meta de ${nombre}`}
        aria-invalid={error ? true : undefined}
        aria-describedby={error ? `meta-${pais}` : undefined}
        onChange={(e) => setTexto(e.target.value)}
        onBlur={guardar}
        onKeyDown={(e) => {
          if (e.key === "Enter") e.currentTarget.blur();
          if (e.key === "Escape") setTexto(escribir(guardado.current));
        }}
        className={`h-9 w-24 rounded-[7px] border bg-card px-2 text-right text-sm tabular-nums max-sm:text-base ${error ? "border-destructive" : "border-border-control"} ${guardando ? "opacity-60" : ""} ${anilloFoco}`}
      />
      {error && (
        <span id={`meta-${pais}`} role="alert" className="max-w-44 text-xs whitespace-normal text-destructive">
          {error}
        </span>
      )}
    </span>
  );
}
