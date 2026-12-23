"use client";

import { useRouter } from "next/navigation";
import { useTransition } from "react";
import { fieldClassSm } from "@/components/ui/field";

export function ElegirMes({ ruta, tienda, mes, meses }: { ruta: string; tienda: string; mes: string; meses: { mes: string; nombre: string }[] }) {
  const router = useRouter();
  const [cargando, iniciar] = useTransition();
  return (
    <label className="flex items-center gap-2 text-sm">
      <span className="text-muted-foreground">Mes</span>
      <select value={mes} disabled={cargando} onChange={(e) => iniciar(() => router.push(`${ruta}?tienda=${tienda}&mes=${e.target.value}`))} className={`min-h-10 ${fieldClassSm}`}>
        {meses.map((m) => (
          <option key={m.mes} value={m.mes}>
            {m.nombre}
          </option>
        ))}
      </select>
    </label>
  );
}
