"use client";

import { usePathname, useRouter, useSearchParams } from "next/navigation";
import { useTransition } from "react";
import { anilloFoco } from "@/components/ui/field";

interface Opcion {
  valor: string;
  etiqueta: string;
}

/** El país y el mes que se miran en Proveeduría. Quedan en la dirección (`?pais=`, `?mes=`) y siguen al cambiar de pestaña. */
export function Controles({ paises, pais, meses, mes }: { paises: Opcion[]; pais: string; meses?: Opcion[]; mes?: string }) {
  const router = useRouter();
  const ruta = usePathname();
  const actual = useSearchParams();
  const [cargando, empezar] = useTransition();
  const ir = (clave: string, valor: string) => {
    const p = new URLSearchParams(actual.toString());
    if (valor) p.set(clave, valor);
    else p.delete(clave);
    const t = p.toString();
    empezar(() => router.push(t ? `${ruta}?${t}` : ruta, { scroll: false }));
  };
  return (
    <div aria-busy={cargando || undefined} className="flex flex-wrap items-center gap-2">
      {cargando && (
        <div role="progressbar" aria-label="Cargando" className="fixed inset-x-0 top-0 z-50 h-0.5 overflow-hidden bg-primario-suave">
          <div className="barra-carga-tienda h-full w-1/3 bg-primario" />
        </div>
      )}
      {meses && mes && (
        <label className="flex items-center gap-2 text-[13px] text-muted-foreground">
          Mes
          <select value={mes} onChange={(e) => ir("mes", e.target.value)} className={`h-10 rounded-lg border border-border-control bg-card px-2.5 text-sm text-foreground ${anilloFoco}`}>
            {meses.map((m) => (
              <option key={m.valor} value={m.valor}>
                {m.etiqueta}
              </option>
            ))}
          </select>
        </label>
      )}
      {paises.length > 1 && (
        <div role="group" aria-label="País" className="flex flex-wrap gap-0.5 rounded-[9px] border border-border p-0.5">
          {paises.map((p) => (
            <button
              key={p.valor}
              type="button"
              aria-pressed={pais === p.valor}
              onClick={() => pais !== p.valor && ir("pais", p.valor)}
              className={`min-h-9 rounded-[7px] px-3 text-[13px] ${anilloFoco} ${pais === p.valor ? "bg-[var(--marca-violeta)] text-white" : "text-muted-foreground hover:text-foreground"}`}
            >
              {p.etiqueta}
            </button>
          ))}
        </div>
      )}
    </div>
  );
}
