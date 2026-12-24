"use client";

import { useTransition } from "react";
import { Bandera } from "@/components/paises/bandera";
import { anilloFoco } from "@/components/ui/field";
import { setPaisActual } from "@/lib/pais-actions";

/** Los productos de Selección que están en otros países (la tabla muestra solo el de la barra de arriba): cuántos hay y un clic para pasar a verlos. */
export function OtrosPaises({ actual, paises }: { actual: string; paises: { codigo: string; nombre: string; total: number }[] }) {
  const [pendiente, empezar] = useTransition();
  if (!paises.length) return null;
  return (
    <div role="status" className="flex flex-wrap items-center gap-2 rounded-lg border border-border bg-card px-3 py-2 text-sm">
      <span className="text-muted-foreground">Estás viendo {actual}. También hay productos en:</span>
      {paises.map((p) => (
        <button
          key={p.codigo}
          type="button"
          disabled={pendiente}
          onClick={() =>
            empezar(async () => {
              await setPaisActual(p.codigo, false);
              window.location.assign("/seleccion-productos");
            })
          }
          className={`inline-flex min-h-8 items-center gap-2 rounded-lg border border-border px-2.5 font-medium hover:bg-muted disabled:opacity-50 ${anilloFoco}`}
        >
          <Bandera codigo={p.codigo} />
          {p.nombre} · {p.total}
        </button>
      ))}
    </div>
  );
}
