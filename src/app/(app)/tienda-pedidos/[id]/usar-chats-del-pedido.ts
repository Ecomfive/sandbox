"use client";

import { useCallback, useEffect, useState } from "react";
import { conPausaAlVolver } from "@/lib/consulta-con-pausa";
import { leerDelServidor } from "@/lib/lecturas/leer";
import type { OtroChatDelPedido } from "../chat-actions";

/** Cada cuánto se vuelve a mirar si el cliente escribió desde otro número (solo con la pestaña a la vista): iComfly no avisa. */
const CADA_MS = 60_000;

/**
 * Todos los números por los que se escribió el pedido (22 dic 2026, pedido de Jhokser): los chats de otro número que nombran el pedido, también los que una asesora quitó de arriba, y los
 * teléfonos que el pedido tuvo antes. Los usan el chat (botones de arriba) y «Cliente y dirección» (la lista de números). `chatInicial`: el chat desde el que se abrió el pedido.
 */
export function useChatsDelPedido(ordenId: string, chatInicial: number | null) {
  const [chats, setChats] = useState<OtroChatDelPedido[]>([]);
  const recargar = useCallback(() => leerDelServidor("chatsDelPedido", ordenId, chatInicial).then(setChats).catch(() => undefined), [ordenId, chatInicial]);
  useEffect(() => {
    let vivo = true;
    let temporizador: ReturnType<typeof setTimeout> | undefined;
    const pausa = conPausaAlVolver(() => {
      leerDelServidor("chatsDelPedido", ordenId, chatInicial)
        .then((r) => vivo && setChats(r))
        .catch(() => undefined);
    });
    const ciclo = () => {
      temporizador = setTimeout(() => {
        pausa.ahora();
        if (vivo) ciclo();
      }, CADA_MS);
    };
    pausa.ahora();
    ciclo();
    document.addEventListener("visibilitychange", pausa.alVolver);
    return () => {
      vivo = false;
      if (temporizador) clearTimeout(temporizador);
      document.removeEventListener("visibilitychange", pausa.alVolver);
    };
  }, [ordenId, chatInicial]);
  return { chats, recargar };
}
