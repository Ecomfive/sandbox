"use client";

import { useEffect, useState, type ReactNode } from "react";
import { ChatTienda } from "@/components/tienda/chat-tienda";
import { anilloFoco } from "@/components/ui/field";
import { leerDelServidor } from "@/lib/lecturas/leer";
import type { OtroChatDelPedido } from "../chat-actions";

/**
 * El chat del pedido y, cuando el cliente escribió desde otro número nombrando este pedido, ese otro: se cambia entre los dos arriba (3 dic 2026, pedido de
 * Jhokser). `chatInicial`: la conversación desde la que se llegó, si no es la del teléfono del pedido.
 */
export function ChatsDeLaOrden({
  ordenId,
  nombre,
  puedeEscribir,
  respaldo,
  chatInicial = null,
}: {
  ordenId: string;
  nombre: string | null;
  puedeEscribir: boolean;
  respaldo: ReactNode;
  chatInicial?: number | null;
}) {
  const [otros, setOtros] = useState<OtroChatDelPedido[]>([]);
  // null = el chat del teléfono del pedido.
  const [elegido, setElegido] = useState<number | null>(null);
  useEffect(() => {
    let vivo = true;
    leerDelServidor("chatsDelPedido", ordenId)
      .then((r) => {
        if (!vivo) return;
        setOtros(r);
        if (chatInicial !== null && r.some((x) => x.conversacion === chatInicial)) setElegido(chatInicial);
      })
      .catch(() => undefined);
    return () => {
      vivo = false;
    };
  }, [ordenId, chatInicial]);
  const otro = otros.find((x) => x.conversacion === elegido) ?? null;
  const boton = (activo: boolean) =>
    `min-h-8 cursor-pointer rounded-md border px-2.5 text-xs font-medium ${anilloFoco} ${activo ? "border-foreground bg-foreground text-background" : "border-border-control bg-card hover:bg-muted"}`;
  return (
    <>
      {otros.length > 0 && (
        <div role="group" aria-label="Chats de este pedido" className="flex flex-wrap items-center gap-1.5 border-b border-border px-3 py-2">
          <button type="button" aria-pressed={!otro} onClick={() => setElegido(null)} className={boton(!otro)}>
            Número del pedido
          </button>
          {otros.map((x) => (
            <button key={x.conversacion} type="button" aria-pressed={otro?.conversacion === x.conversacion} onClick={() => setElegido(x.conversacion)} className={boton(otro?.conversacion === x.conversacion)}>
              Otro número{x.cola ? ` ····${x.cola}` : ""}
            </button>
          ))}
        </div>
      )}
      <div className="min-h-0 flex-1">
        {otro ? (
          <ChatTienda key={otro.conversacion} destino={{ tienda: otro.tiendaId, conversacion: otro.conversacion }} nombreCliente={nombre} puedeEscribir={puedeEscribir} />
        ) : (
          <ChatTienda key="pedido" destino={{ pedido: ordenId }} nombreCliente={nombre} puedeEscribir={puedeEscribir} respaldo={respaldo} />
        )}
      </div>
    </>
  );
}
