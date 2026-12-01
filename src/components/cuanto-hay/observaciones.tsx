"use client";

import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { escribirObservacionCuantoHay } from "@/app/(app)/inventario-pedidos-despacho/cuanto-hay/actions";
import { anilloFoco, fieldClassSm } from "@/components/ui/field";
import { useToast } from "@/components/ui/toast";
import { MAX_MENSAJE, cuandoCorto, type MensajeCuantoHay } from "@/lib/cuanto-hay/reglas";

/**
 * Las observaciones de una solicitud de Mercancía existente (1 dic 2026, pedido de Yiletsi): lo que se escribieron despacho y quien la pidió, de la más
 * vieja a la más nueva, y «Observación para …» para escribir una. A la otra parte le llega el aviso en «Para ti».
 */
export function Observaciones({ preguntaId, mensajes, para, puedeEscribir, ahora }: { preguntaId: string; mensajes: MensajeCuantoHay[]; para: string; puedeEscribir: boolean; ahora: Date }) {
  const router = useRouter();
  const { mostrarToast } = useToast();
  const [abierto, setAbierto] = useState(false);
  const [texto, setTexto] = useState("");
  const [enviando, iniciar] = useTransition();
  if (!mensajes.length && !puedeEscribir) return null;

  const enviar = (e: React.FormEvent) => {
    e.preventDefault();
    if (!texto.trim()) return;
    iniciar(async () => {
      const r = await escribirObservacionCuantoHay(preguntaId, texto).catch(() => ({ error: "No se pudo guardar la observación." }));
      if ("error" in r) return mostrarToast(r.error, "destructive");
      mostrarToast(`Listo: le llegó a ${para}.`);
      setTexto("");
      setAbierto(false);
      router.refresh();
    });
  };

  return (
    <div className="flex flex-col gap-1.5">
      {mensajes.length > 0 && (
        <ul role="list" aria-label="Observaciones" className="m-0 flex list-none flex-col gap-1 p-0">
          {mensajes.map((m) => (
            <li key={m.id} className={`max-w-[48rem] rounded-md px-2.5 py-1.5 text-xs ${m.deDespacho ? "bg-primario-suave" : "border border-border bg-card"}`}>
              <span className="font-semibold">{m.autor ?? (m.deDespacho ? "Despacho" : "Quien pidió")}</span>
              <span className="text-muted-foreground"> · {cuandoCorto(m.creadoEn, ahora)}</span>
              <span className="mt-0.5 block whitespace-pre-line text-foreground">{m.texto}</span>
            </li>
          ))}
        </ul>
      )}
      {puedeEscribir &&
        (abierto ? (
          <form onSubmit={enviar} className="flex max-w-[48rem] flex-col gap-1.5">
            <label className="flex flex-col gap-1 text-xs font-medium text-muted-foreground">
              Observación para {para}
              <textarea
                value={texto}
                onChange={(e) => setTexto(e.target.value)}
                rows={2}
                maxLength={MAX_MENSAJE}
                required
                autoFocus
                placeholder="Ej.: solo hay talla M; el empaque viene golpeado; ¿te sirve el de otro color?"
                className={`${fieldClassSm} h-auto py-1.5 font-normal text-foreground`}
              />
            </label>
            <div className="flex items-center gap-2">
              <button type="submit" disabled={enviando || !texto.trim()} className={`inline-flex min-h-8 items-center rounded-md bg-primario px-3 text-xs font-semibold text-white disabled:opacity-50 ${anilloFoco}`}>
                {enviando ? "Enviando…" : "Enviar"}
              </button>
              <button type="button" onClick={() => setAbierto(false)} disabled={enviando} className={`text-xs text-muted-foreground hover:text-foreground ${anilloFoco}`}>
                Cancelar
              </button>
            </div>
          </form>
        ) : (
          <button type="button" onClick={() => setAbierto(true)} className={`self-start text-xs font-medium text-primario hover:underline ${anilloFoco}`}>
            + Observación para {para}
          </button>
        ))}
    </div>
  );
}
