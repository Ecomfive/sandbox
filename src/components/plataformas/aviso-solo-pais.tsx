"use client";

import { useTransition } from "react";
import { Bandera } from "@/components/paises/bandera";
import { anilloFoco } from "@/components/ui/field";
import { PAISES_NAV } from "@/lib/nav-data";
import { PAIS_DE_DROP, plataformaDe, type PlataformaId } from "@/lib/plataformas";
import { setPaisActual } from "@/lib/pais-actions";

/**
 * El aviso de una plataforma que no existe en el país de la barra (hoy, Drop, que es solo de Costa Rica; 3 nov 2026): dice en qué país está y ofrece pasar a él con un botón
 * (no cambia el país por su cuenta). `paisPermitido` es `false` si la persona no puede ver ese país: entonces solo se avisa.
 */
export function AvisoSoloPais({ plataforma, nombre: nombreDado, paisPermitido = true }: { plataforma?: PlataformaId; nombre?: string; paisPermitido?: boolean }) {
  const [pendiente, empezar] = useTransition();
  // Effi no es una plataforma del selector de arriba: llega con su nombre.
  const nombre = nombreDado ?? (plataforma ? plataformaDe(plataforma).nombre : "");
  // El país de la plataforma (Droplatam, 4 dic 2026, es solo de México); sin uno propio, Costa Rica.
  const codigo = (plataforma && plataformaDe(plataforma).paises?.[0]) || PAIS_DE_DROP;
  const pais = PAISES_NAV.find((p) => p.codigo === codigo)?.nombre ?? codigo;
  return (
    <div role="status" className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-border bg-card px-4 py-6">
      <p className="m-0 flex items-center gap-2 text-sm">
        <Bandera codigo={codigo} />
        <span>
          {nombre} solo existe en <b className="font-semibold">{pais}</b>.
        </span>
      </p>
      {paisPermitido && (
        <button
          type="button"
          disabled={pendiente}
          onClick={() => empezar(() => setPaisActual(codigo))}
          className={`inline-flex min-h-10 items-center rounded-lg bg-foreground px-4 text-sm font-semibold text-background hover:opacity-90 disabled:opacity-50 ${anilloFoco}`}
        >
          {pendiente ? "Cambiando…" : `Ir a ${pais}`}
        </button>
      )}
    </div>
  );
}
