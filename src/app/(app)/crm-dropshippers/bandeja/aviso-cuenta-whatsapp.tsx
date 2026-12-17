"use client";

import { useRouter } from "next/navigation";
import { useState, useTransition } from "react";
import { useToast } from "@/components/ui/toast";
import { PASOS_DESBLOQUEO, URL_BUSINESS_SUPPORT_HOME } from "@/lib/whatsapp/cuenta-bloqueada";
import { marcarAlertasVistas } from "../plantillas/actions";

export interface AlertaCuenta {
  id: string;
  titulo: string;
  detalle: string | null;
}

/**
 * Arriba de la bandeja mientras Meta tenga bloqueada la cuenta de WhatsApp de un número (17 dic 2026, pedido de Jhokser): dice qué número, por qué no sale
 * ningún mensaje y cómo pedir la revisión. Se quita sola cuando 360dialog informa que el envío volvió, o a mano con «Ya está resuelto».
 */
export function AvisoCuentaWhatsapp({ alertas, puedeMarcar }: { alertas: AlertaCuenta[]; puedeMarcar: boolean }) {
  const router = useRouter();
  const { mostrarToast } = useToast();
  const [pendiente, empezar] = useTransition();
  const [abierto, setAbierto] = useState(false);
  if (!alertas.length) return null;

  const resolver = () =>
    empezar(async () => {
      // Solo las de cuenta que se ven aquí: las demás alertas (plantillas) se quedan sin ver en su pantalla.
      for (const a of alertas) {
        const r = await marcarAlertasVistas(a.id);
        if ("error" in r) {
          mostrarToast(r.error, "destructive");
          return;
        }
      }
      router.refresh();
    });

  return (
    <section role="alert" aria-label="Cuenta de WhatsApp bloqueada" className="flex flex-col gap-3 rounded-xl border border-border bg-card p-4">
      <ul className="m-0 flex list-none flex-col gap-2 p-0">
        {alertas.map((a) => (
          <li key={a.id} className="flex items-start gap-2.5 text-sm">
            <span aria-hidden="true" className="mt-1.5 h-2 w-2 flex-none rounded-full bg-destructive" />
            <span className="flex min-w-0 flex-col">
              <span className="font-medium">{a.titulo}</span>
              {a.detalle && <span className="text-muted-foreground [overflow-wrap:anywhere]">{a.detalle}</span>}
            </span>
          </li>
        ))}
      </ul>
      {abierto && (
        <ol className="m-0 flex flex-col gap-1 pl-5 text-sm text-muted-foreground">
          {PASOS_DESBLOQUEO.map((p) => (
            <li key={p}>{p}</li>
          ))}
        </ol>
      )}
      <div className="flex flex-wrap items-center gap-2">
        <a
          href={URL_BUSINESS_SUPPORT_HOME}
          target="_blank"
          rel="noopener noreferrer"
          className="inline-flex min-h-9 items-center rounded-md bg-foreground px-3 text-sm font-medium text-background hover:opacity-90 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-foreground"
        >
          Abrir Business Support Home<span className="sr-only"> (se abre en una pestaña nueva)</span>
        </a>
        <button
          type="button"
          aria-expanded={abierto}
          onClick={() => setAbierto((v) => !v)}
          className="inline-flex min-h-9 items-center rounded-md border border-border-control px-3 text-sm font-medium hover:bg-muted"
        >
          {abierto ? "Ocultar los pasos" : "Cómo pedir la revisión"}
        </button>
        {puedeMarcar && (
          <button type="button" disabled={pendiente} onClick={resolver} className="inline-flex min-h-9 items-center rounded-md border border-border-control px-3 text-sm font-medium hover:bg-muted disabled:opacity-60 sm:ml-auto">
            Ya está resuelto
          </button>
        )}
      </div>
    </section>
  );
}
