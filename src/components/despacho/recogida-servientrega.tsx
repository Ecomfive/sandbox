"use client";

// Despacho › «Servientrega recogió» (29 dic 2026, pedido de María José). Al entregarle los paquetes al transportista se marcan juntas las guías pendientes;
// antes de confirmar sale la lista, para desmarcar el paquete que se quedó (ese sigue apartado para el día siguiente). Ahí baja el inventario físico.

import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { useToast } from "@/components/ui/toast";
import { anilloFoco } from "@/components/ui/field";
import type { GuiaPorRecoger } from "@/lib/despacho/pistoleo-datos";
import { servientregaRecogio } from "@/app/(app)/despacho/actions";

const corto = (dia: string) => `${dia.slice(8, 10)}/${dia.slice(5, 7)}`;

export function RecogidaServientrega({ pendientes, hoy }: { pendientes: GuiaPorRecoger[]; hoy: string }) {
  const router = useRouter();
  const { mostrarToast } = useToast();
  const [abierta, setAbierta] = useState(false);
  const [quedan, setQuedan] = useState<Set<string>>(new Set());
  const [guardando, iniciar] = useTransition();
  const marcadas = pendientes.filter((p) => !quedan.has(p.id));

  if (!pendientes.length) return <p className="m-0 text-sm text-muted-foreground">No hay guías esperando a Servientrega.</p>;

  function alternar(id: string) {
    setQuedan((antes) => {
      const s = new Set(antes);
      if (!s.delete(id)) s.add(id);
      return s;
    });
  }

  function confirmar() {
    iniciar(async () => {
      const r = await servientregaRecogio(marcadas.map((p) => p.id));
      if ("error" in r) mostrarToast(r.error, "destructive");
      else {
        mostrarToast(`Servientrega recogió ${r.marcadas} ${r.marcadas === 1 ? "guía" : "guías"}.`);
        setAbierta(false);
        setQuedan(new Set());
      }
      router.refresh();
    });
  }

  if (!abierta)
    return (
      <div>
        <button type="button" onClick={() => setAbierta(true)} className={`min-h-10 rounded-md bg-foreground px-4 text-sm font-medium text-background ${anilloFoco}`}>
          Servientrega recogió ({pendientes.length})
        </button>
      </div>
    );

  return (
    <div className="flex flex-col gap-3 rounded-md border border-border p-3">
      <p className="m-0 text-sm">Desmarca el paquete que se quedó: sigue apartado para mañana.</p>
      <ul className="m-0 grid max-h-72 list-none gap-1 overflow-y-auto p-0 sm:grid-cols-2 lg:grid-cols-3">
        {pendientes.map((p) => (
          <li key={p.id}>
            <label className="flex min-h-9 cursor-pointer items-center gap-2 rounded-md px-2 text-sm hover:bg-muted">
              <input type="checkbox" checked={!quedan.has(p.id)} onChange={() => alternar(p.id)} className={anilloFoco} />
              <span className="font-mono font-medium">{p.numero}</span>
              <span>{p.tienda}</span>
              {p.cambio && <span className="text-muted-foreground">cambio</span>}
              {p.dia !== hoy && <span className="text-warning">del {corto(p.dia)}</span>}
            </label>
          </li>
        ))}
      </ul>
      <div className="flex flex-wrap gap-2">
        <button type="button" onClick={confirmar} disabled={guardando || !marcadas.length} className={`min-h-10 rounded-md bg-foreground px-4 text-sm font-medium text-background disabled:opacity-50 ${anilloFoco}`}>
          {guardando ? "Guardando…" : `Se llevó ${marcadas.length} de ${pendientes.length}`}
        </button>
        <button type="button" onClick={() => { setAbierta(false); setQuedan(new Set()); }} disabled={guardando} className={`min-h-10 rounded-md border border-border-control bg-card px-4 text-sm font-medium hover:bg-muted ${anilloFoco}`}>
          Cancelar
        </button>
      </div>
    </div>
  );
}
