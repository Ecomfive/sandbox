"use client";

import { useRouter } from "next/navigation";
import { useTransition } from "react";
import { fieldClassSm } from "@/components/ui/field";

export function ElegirMesResumen({ mes, meses }: { mes: string; meses: { mes: string; nombre: string }[] }) {
  const router = useRouter();
  const [cargando, iniciar] = useTransition();
  return (
    <label className="flex flex-col gap-1 self-start text-xs text-muted-foreground">
      Mes
      <select value={mes} disabled={cargando} onChange={(e) => iniciar(() => router.push(`/conciliacion-bancaria/resumen-ingresos?mes=${e.target.value}`))} className={`min-h-10 ${fieldClassSm}`}>
        {meses.map((m) => (
          <option key={m.mes} value={m.mes}>
            {m.nombre}
          </option>
        ))}
      </select>
    </label>
  );
}
