"use client";

import { useRouter, usePathname, useSearchParams } from "next/navigation";
import { useRef, useState, useTransition } from "react";
import { fieldClassSm } from "@/components/ui/field";

export interface OpcionMes {
  valor: string;
  etiqueta: string;
}

const PERSONALIZADO = "personalizado";

/**
 * El período de Pedidos Dropi: un mes de la lista o «Personalizado» (desde / hasta). Va en la dirección (`mes` o `desde`+`hasta`) y
 * conserva el resto de los filtros (estados, alertas, orden).
 */
export function FiltroPeriodo({ meses, mes, desde, hasta }: { meses: OpcionMes[]; mes: string | null; desde: string; hasta: string }) {
  const router = useRouter();
  const pathname = usePathname();
  const searchParams = useSearchParams();
  const [pendiente, iniciar] = useTransition();
  const [personalizado, setPersonalizado] = useState(mes === null);
  const desdeRef = useRef<HTMLInputElement>(null);
  const hastaRef = useRef<HTMLInputElement>(null);

  function ir(cambios: Record<string, string | null>) {
    const params = new URLSearchParams(searchParams.toString());
    for (const clave of ["mes", "desde", "hasta", "preset", "pagina"]) params.delete(clave);
    for (const [clave, valor] of Object.entries(cambios)) if (valor) params.set(clave, valor);
    iniciar(() => router.push(`${pathname}?${params.toString()}`, { scroll: false }));
  }

  function alElegir(valor: string) {
    if (valor === PERSONALIZADO) {
      setPersonalizado(true);
      return;
    }
    setPersonalizado(false);
    ir({ mes: valor });
  }

  function aplicar() {
    const d = desdeRef.current?.value;
    const h = hastaRef.current?.value;
    if (d && h) ir({ desde: d, hasta: h });
  }

  return (
    <div className="flex flex-wrap items-center gap-2" aria-busy={pendiente || undefined}>
      <label className="sr-only" htmlFor="periodo-pedidos">
        Período
      </label>
      <select
        id="periodo-pedidos"
        value={personalizado ? PERSONALIZADO : (mes ?? "")}
        onChange={(e) => alElegir(e.target.value)}
        className={`h-8 rounded-md border border-border-control bg-card px-2 text-sm text-foreground focus:ring-2 focus:ring-foreground focus:outline-none ${pendiente ? "opacity-70" : ""}`}
      >
        {meses.map((m) => (
          <option key={m.valor} value={m.valor}>
            {m.etiqueta}
          </option>
        ))}
        <option value={PERSONALIZADO}>Personalizado…</option>
      </select>
      {personalizado && (
        <>
          <label className="flex items-center gap-1 text-xs text-muted-foreground">
            Desde
            <input ref={desdeRef} type="date" defaultValue={mes === null ? desde : ""} className={fieldClassSm} />
          </label>
          <label className="flex items-center gap-1 text-xs text-muted-foreground">
            Hasta
            <input ref={hastaRef} type="date" defaultValue={mes === null ? hasta : ""} className={fieldClassSm} />
          </label>
          <button type="button" onClick={aplicar} className="h-8 rounded-md bg-accent px-3 text-xs font-medium text-accent-foreground hover:opacity-90">
            Aplicar
          </button>
        </>
      )}
    </div>
  );
}
