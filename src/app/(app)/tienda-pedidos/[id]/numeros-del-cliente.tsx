"use client";

import { useRouter } from "next/navigation";
import { useTransition } from "react";
import { anilloFoco } from "@/components/ui/field";
import { useToast } from "@/components/ui/toast";
import { formatearTelefono } from "@/lib/tienda/telefono-visible";
import { volverAPonerChatDelPedido, type OtroChatDelPedido } from "../chat-actions";
import { useRecargarFicha } from "./recargar-ficha";

/**
 * Los demás números por los que se escribió este pedido, en «Cliente y dirección» (22 dic 2026, pedido de Jhokser): el que el cliente usó nombrando el pedido y los teléfonos que el pedido tuvo antes.
 * Quedan aquí aunque una asesora los quite de arriba del chat; solo cambia cuál es el principal. Un chat quitado se puede volver a poner arriba desde aquí.
 */
export function NumerosDelCliente({ ordenId, chats, puedeEscribir, recargar }: { ordenId: string; chats: OtroChatDelPedido[]; puedeEscribir: boolean; recargar: () => Promise<unknown> }) {
  const router = useRouter();
  const recargarFicha = useRecargarFicha();
  const { mostrarToast } = useToast();
  const [ocupado, empezar] = useTransition();
  if (chats.length === 0) return null;

  const volver = (conversacion: number) =>
    empezar(async () => {
      const r = await volverAPonerChatDelPedido(ordenId, conversacion).catch(() => ({ error: "No se pudo volver a poner el chat." }) as const);
      if ("error" in r) {
        mostrarToast(r.error, "destructive");
        return;
      }
      mostrarToast("El chat volvió a salir arriba del pedido.");
      await recargar();
      void recargarFicha?.();
      router.refresh();
    });

  return (
    <div className="grid grid-cols-[minmax(0,11rem)_minmax(0,1fr)] border-b border-border last:border-b-0">
      <div className="flex flex-col justify-center bg-muted/40 px-3 py-2">
        <span className="text-[13px] font-medium">Otros números</span>
        <span className="font-mono text-[11px] text-muted-foreground">whatsapp</span>
      </div>
      <ul className="m-0 flex min-w-0 list-none flex-col gap-1.5 px-3 py-2 text-sm">
        {chats.map((c, i) => {
          const numero = c.telefono ? formatearTelefono(c.telefono) : c.cola ? `····${c.cola}` : "Sin número";
          return (
            <li key={`${c.conversacion ?? "sin"}-${c.telefono ?? c.cola ?? i}`} className="flex flex-wrap items-center gap-x-2 gap-y-1">
              <span className="font-semibold tabular-nums">{numero}</span>
              <span className="text-xs text-muted-foreground">{c.motivo === "cita" ? "escribió nombrando este pedido" : "antes era el teléfono del pedido"}</span>
              {c.pendientes > 0 && (
                <span className="text-xs font-medium text-destructive">
                  {c.pendientes} {c.pendientes === 1 ? "mensaje sin responder" : "mensajes sin responder"}
                </span>
              )}
              {c.descartado && <span className="text-xs text-muted-foreground">{c.arriba ? "· quitado de arriba, pero escribió de nuevo" : "· quitado de arriba del chat"}</span>}
              {puedeEscribir && c.descartado && c.conversacion !== null && (
                <button type="button" onClick={() => volver(c.conversacion!)} disabled={ocupado} className={`cursor-pointer rounded px-1.5 py-0.5 text-xs font-medium text-primario hover:bg-muted disabled:opacity-50 ${anilloFoco}`}>
                  Ponerlo arriba
                </button>
              )}
            </li>
          );
        })}
      </ul>
    </div>
  );
}
