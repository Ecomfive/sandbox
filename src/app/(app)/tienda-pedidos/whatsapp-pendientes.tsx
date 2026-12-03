"use client";

import { useCallback, useEffect, useState } from "react";
import { anilloFoco } from "@/components/ui/field";
import { WhatsAppLogo } from "@/lib/nav-icons";
import type { ChatPorAtender } from "@/lib/tienda/por-atender";
import { pendientesWhatsapp } from "./chat-actions";
import { ChatsEnEspera } from "./chats-en-espera";

// El numerito de WhatsApp y el filtro «WhatsApp sin responder» de Pedidos y de Confirmación (3 dic 2026, pedido de Jhokser): las mismas conversaciones en las
// dos pantallas, estén o no en la lista de pedidos que se está mirando.

const CADA_MS = 60_000;

export interface Pendientes {
  chats: ChatPorAtender[];
  avisos: string[];
  puedeEscribir: boolean;
  /** Ya se leyó al menos una vez. */
  leido: boolean;
}

const NADA: Pendientes = { chats: [], avisos: [], puedeEscribir: false, leido: false };

/** Las conversaciones sin responder de esas tiendas, cada minuto con la página a la vista. Vuelve a leer cuando cambia `senal` (al abrir o cerrar una ficha). */
export function usePendientesWhatsapp(tiendaIds: string[], senal: unknown): Pendientes & { recargar: () => void } {
  const clave = tiendaIds.join(",");
  const [datos, setDatos] = useState<Pendientes & { clave: string }>({ ...NADA, clave });
  const [vez, setVez] = useState(0);
  const recargar = useCallback(() => setVez((v) => v + 1), []);
  useEffect(() => {
    if (!clave) return;
    let vivo = true;
    const leer = () =>
      void pendientesWhatsapp(clave.split(","))
        .then((r) => vivo && setDatos({ ...r, leido: true, clave }))
        .catch(() => undefined);
    const primera = setTimeout(leer, 0);
    const t = setInterval(() => document.visibilityState === "visible" && leer(), CADA_MS);
    return () => {
      vivo = false;
      clearTimeout(primera);
      clearInterval(t);
    };
  }, [clave, senal, vez]);
  // Al cambiar de tienda no se muestran las de la anterior.
  return { ...(datos.clave === clave ? datos : NADA), recargar };
}

export function BotonSinResponder({ activo, datos, alPulsar }: { activo: boolean; datos: Pendientes; alPulsar: () => void }) {
  const n = datos.chats.length;
  return (
    <button
      type="button"
      onClick={alPulsar}
      aria-pressed={activo}
      title="Las conversaciones de WhatsApp donde el cliente escribió y nadie le ha respondido"
      className={`inline-flex min-h-8 cursor-pointer items-center gap-1.5 rounded-full border px-2.5 py-1 text-xs font-medium ${anilloFoco} ${activo ? "border-primario bg-primario text-white" : "border-border bg-card text-foreground hover:bg-primario-suave"}`}
    >
      <WhatsAppLogo className="h-3 w-3" />
      WhatsApp sin responder
      <span className={`min-w-5 rounded-full px-1.5 text-center leading-4 font-bold tabular-nums ${n ? "bg-destructive text-white" : "text-muted-foreground"}`}>{datos.leido ? n : "…"}</span>
    </button>
  );
}

export function ListaSinResponder({ datos, variasTiendas, alCerrar }: { datos: Pendientes; variasTiendas: boolean; alCerrar: () => void }) {
  return (
    <section aria-label="Conversaciones sin responder" className="flex flex-col gap-3">
      {datos.avisos.map((a) => (
        <p key={a} role="status" className="m-0 flex items-center gap-2 rounded-lg border border-border bg-card px-4 py-2 text-sm">
          <span aria-hidden="true" className="h-2 w-2 shrink-0 rounded-full bg-warning" />
          {a}
        </p>
      ))}
      {!datos.leido ? (
        <p role="status" className="m-0 rounded-[10px] border border-border bg-card px-4 py-10 text-center text-sm text-muted-foreground">
          Leyendo los chats…
        </p>
      ) : (
        <ChatsEnEspera chats={datos.chats} etiqueta="Chats sin responder" vacio="No hay chats esperando respuesta." variasTiendas={variasTiendas} puedeEscribir={datos.puedeEscribir} alCerrar={alCerrar} />
      )}
    </section>
  );
}
