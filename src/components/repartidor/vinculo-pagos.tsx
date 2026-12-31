"use client";

import Link from "next/link";
import type { ReactNode } from "react";
import { useToast } from "@/components/ui/toast";
import { useVistaPanel } from "./vista";

/**
 * Un enlace de Mis pagos que sirve en el panel y en la vista de demostración (4 dic 2026): arma la ruta desde donde empieza el panel. En la
 * demostración, firmar y el recibo firmado no se abren (son del delivery): avisa y no navega.
 */
export function VinculoPagos({ ruta, firma = false, nueva = false, aria, className, children }: { ruta: string; firma?: boolean; nueva?: boolean; aria?: string; className?: string; children: ReactNode }) {
  const { base, soloVista } = useVistaPanel();
  const { mostrarToast } = useToast();
  if (soloVista && firma) {
    return (
      <button type="button" aria-label={aria} onClick={() => mostrarToast("En la demostración no se firma ni se abren el recibo y los comprobantes: eso lo hace el delivery.")} className={className}>
        {children}
      </button>
    );
  }
  if (nueva) {
    return (
      <a href={`${base}${ruta}`} aria-label={aria} target="_blank" rel="noreferrer" className={className}>
        {children}
      </a>
    );
  }
  return (
    <Link href={`${base}${ruta}`} aria-label={aria} className={className}>
      {children}
    </Link>
  );
}
