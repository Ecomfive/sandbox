"use client";

import { useTransition } from "react";
import { useRouter } from "next/navigation";
import { anilloFoco } from "@/components/ui/field";
import { useToast } from "@/components/ui/toast";
import { useMomento } from "@/components/ui/fecha-hora";
import { CheckIcon } from "@/lib/nav-icons";
import type { PedidoFila } from "@/lib/tienda/datos";
import { etapaConEntrega } from "@/lib/tienda/logistica";
import { huellaGestion } from "@/lib/tienda/logistica-gestion";
import { marcarGestionadoLogistica, reabrirLogistica } from "./gestion-actions";

/**
 * La celda «Gestión» de Logística (12 dic 2026): en las listas de pendientes, el botón «Gestionado» saca el pedido de ellas (queda en «Gestionados»);
 * en «Gestionados», quién y cuándo lo marcó, y «Reabrir» para devolverlo. Un pedido gestionado solo por su etiqueta de motivo («MOT-…») no se reabre
 * desde aquí: se quita la etiqueta en su ficha.
 */
export function GestionLogistica({ pedido, puedeEscribir }: { pedido: PedidoFila; puedeEscribir: boolean }) {
  const momento = useMomento();
  const router = useRouter();
  const { mostrarToast } = useToast();
  const [pendiente, iniciar] = useTransition();
  const g = pedido.gestion;

  function marcar() {
    iniciar(async () => {
      const r = await marcarGestionadoLogistica(pedido.id, null, huellaGestion(etapaConEntrega(pedido.estado, pedido.entrega), pedido.entrega?.estado));
      if ("error" in r) {
        mostrarToast(r.error, "destructive");
        return;
      }
      mostrarToast(`Pedido ${pedido.numero} gestionado: salió de las listas de pendientes`);
      router.refresh();
    });
  }
  function reabrir() {
    iniciar(async () => {
      const r = await reabrirLogistica(pedido.id);
      if ("error" in r) {
        mostrarToast(r.error, "destructive");
        return;
      }
      mostrarToast(`Pedido ${pedido.numero} reabierto: volvió a las listas`);
      router.refresh();
    });
  }

  if (g) {
    return (
      <span className="flex flex-col items-start gap-0.5 text-xs">
        <span className="inline-flex items-center gap-1 font-medium text-success">
          <CheckIcon className="h-3.5 w-3.5" aria-hidden="true" />
          Gestionado
        </span>
        <span className="max-w-[16rem] text-muted-foreground" title={g.nota ?? undefined}>
          {g.automatica ? g.nota : `${g.por ?? "Alguien"}${g.en ? ` · ${momento(g.en)}` : ""}${g.nota ? ` · ${g.nota}` : ""}`}
        </span>
        {puedeEscribir && !g.automatica && (
          <button type="button" onClick={reabrir} disabled={pendiente} className={`rounded px-1 font-medium text-primario underline-offset-2 hover:underline disabled:opacity-40 ${anilloFoco}`}>
            {pendiente ? "Reabriendo…" : "Reabrir"}
          </button>
        )}
      </span>
    );
  }
  if (!puedeEscribir) return <span className="text-muted-foreground">—</span>;
  return (
    <button
      type="button"
      onClick={marcar}
      disabled={pendiente}
      aria-label={`Marcar el pedido ${pedido.numero} como gestionado`}
      className={`inline-flex min-h-8 items-center gap-1 rounded-md border border-border-control bg-card px-2.5 text-xs font-semibold hover:bg-muted disabled:opacity-40 ${anilloFoco}`}
    >
      <CheckIcon className="h-3.5 w-3.5" aria-hidden="true" />
      {pendiente ? "Guardando…" : "Gestionado"}
    </button>
  );
}
