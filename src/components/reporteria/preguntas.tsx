"use client";

// Lo que la Reportería le pregunta a ATC o a Despacho, en su propia sección: qué se necesita, el pedido y dónde contestar. La respuesta vuelve a la
// observación del pedido en la Reportería.

import Link from "next/link";
import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { responderObservacionRep } from "@/app/(app)/tienda-reporteria/actions";
import { Button } from "@/components/ui/button";
import { useMomento } from "@/components/ui/fecha-hora";
import { anilloFoco, fieldClass } from "@/components/ui/field";
import { useToast } from "@/components/ui/toast";
import type { ObservacionRep } from "@/lib/reporteria/tipos";

export function PreguntasReporteria({ preguntas, puedeResponder, conEnlace, siempre = false }: { preguntas: ObservacionRep[]; puedeResponder: boolean; conEnlace: boolean; /** Se ve también sin nada abierto (Despacho). */ siempre?: boolean }) {
  const momento = useMomento();
  if (!preguntas.length && !siempre) return null;
  return (
    <section aria-labelledby="preguntas-reporteria" className="flex flex-col gap-3 rounded-xl border border-border bg-card p-4">
      <h2 id="preguntas-reporteria" className="m-0 flex items-center gap-2 text-sm font-semibold">
        <span aria-hidden="true" className={`h-2 w-2 rounded-full ${preguntas.length ? "bg-destructive" : "bg-success"}`} />
        Lo que te pide la reportería · {preguntas.length === 1 ? "1 abierta" : `${preguntas.length} abiertas`}
      </h2>
      {preguntas.length > 0 && <p className="m-0 text-sm text-muted-foreground">Responde cada una; la reportería ve la respuesta.</p>}
      <ul hidden={!preguntas.length} className="m-0 list-none flex-col gap-3 p-0 [&:not([hidden])]:flex">
        {preguntas.map((o) => (
          <li key={o.id} className="flex flex-col gap-2 border-t border-border pt-3 text-sm first:border-0 first:pt-0">
            <span className="flex flex-wrap items-baseline gap-x-2">
              {conEnlace ? (
                <Link href={`/tienda-pedidos?pedido=${o.ordenId}`} className={`rounded font-semibold text-primario hover:underline ${anilloFoco}`}>
                  Pedido {o.numero}
                </Link>
              ) : (
                <b className="font-semibold">Pedido {o.numero}</b>
              )}
              <span className="text-xs text-muted-foreground">
                {[o.tienda, o.creadoPor, momento(o.creadoEn)].filter(Boolean).join(" · ")}
              </span>
            </span>
            <p className="m-0 whitespace-pre-wrap">{o.texto}</p>
            {puedeResponder && <Responder id={o.id} numero={o.numero} />}
          </li>
        ))}
      </ul>
    </section>
  );
}

function Responder({ id, numero }: { id: string; numero: string }) {
  const router = useRouter();
  const { mostrarToast } = useToast();
  const [texto, setTexto] = useState("");
  const [enviando, iniciar] = useTransition();
  return (
    <form
      className="flex flex-wrap items-center gap-2"
      onSubmit={(e) => {
        e.preventDefault();
        iniciar(async () => {
          const r = await responderObservacionRep(id, texto).catch(() => ({ error: "No se pudo enviar. Revisa tu conexión." }));
          if (r.error) return mostrarToast(r.error, "destructive");
          mostrarToast("Respuesta enviada a la Reportería.");
          router.refresh();
        });
      }}
    >
      <input aria-label={`Respuesta del pedido ${numero}`} className={`min-w-56 flex-1 ${fieldClass}`} value={texto} maxLength={1000} placeholder="Respuesta" onChange={(e) => setTexto(e.target.value)} />
      <Button type="submit" variant="secondary" className="min-h-10" disabled={enviando || texto.trim().length < 2}>
        {enviando ? "Enviando…" : "Responder"}
      </Button>
    </form>
  );
}
