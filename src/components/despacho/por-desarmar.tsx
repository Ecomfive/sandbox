"use client";

// Despacho › «Paquetes por desarmar» (29 dic 2026, pedido de María José): el cliente ya no quiere el pedido y el paquete sigue armado y apartado en bodega.
// Despacho lo desarma, guarda el producto y confirma aquí, sin pistola. Solo aparece cuando hay alguno.

import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { useToast } from "@/components/ui/toast";
import { anilloFoco } from "@/components/ui/field";
import type { PorDesarmar } from "@/lib/despacho/pistoleo-datos";
import { confirmarDesarmado } from "@/app/(app)/despacho/actions";

export function PaquetesPorDesarmar({ paquetes, puedeEscribir }: { paquetes: PorDesarmar[]; puedeEscribir: boolean }) {
  const router = useRouter();
  const { mostrarToast } = useToast();
  const [enCurso, setEnCurso] = useState<string | null>(null);
  const [guardando, iniciar] = useTransition();

  if (!paquetes.length) return null;

  function confirmar(p: PorDesarmar) {
    setEnCurso(p.ordenId);
    iniciar(async () => {
      const r = await confirmarDesarmado(p.ordenId);
      if ("error" in r) mostrarToast(r.error, "destructive");
      else mostrarToast(`Pedido ${p.numero} desarmado: el producto queda libre.`);
      router.refresh();
    });
  }

  return (
    <section className="flex flex-col gap-2 rounded-lg border border-border bg-card px-4 py-3">
      <h2 className="m-0 text-sm font-semibold">Paquetes por desarmar ({paquetes.length})</h2>
      <p className="m-0 text-sm text-muted-foreground">El cliente ya no los quiere y siguen apartados. Desarma, guarda el producto y confirma.</p>
      <ul className="m-0 grid list-none gap-1 p-0 sm:grid-cols-2 lg:grid-cols-3">
        {paquetes.map((p) => (
          <li key={p.ordenId} className="flex min-h-10 items-center gap-2 rounded-md px-2 text-sm hover:bg-muted">
            <span className="font-mono font-medium">{p.numero}</span>
            <span className="flex-1">{p.tienda}</span>
            {puedeEscribir && (
              <button type="button" onClick={() => confirmar(p)} disabled={guardando} className={`min-h-9 rounded-md border border-border-control bg-card px-3 text-sm font-medium hover:bg-muted disabled:opacity-50 ${anilloFoco}`}>
                {guardando && enCurso === p.ordenId ? "Guardando…" : "Desarmado"}
              </button>
            )}
          </li>
        ))}
      </ul>
    </section>
  );
}
