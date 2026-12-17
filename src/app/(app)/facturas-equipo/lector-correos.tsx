"use client";

import { useRouter } from "next/navigation";
import { useRef, useState, useTransition } from "react";
import { anilloFoco } from "@/components/ui/field";
import { useToast } from "@/components/ui/toast";
import { desconectarMiCorreo, leerMisCorreos, verPdfFactura } from "./actions";

/** Un correo conectado: sus datos, «Leer mis correos» (por tandas hasta terminar, con el avance) y «Desconectar». */
export function CorreoConectado({
  conexionId,
  correo,
  leerDesde,
  ultimaLectura,
  ultimoError,
  puedeEscribir,
}: {
  conexionId: string;
  correo: string;
  leerDesde: string;
  ultimaLectura: string | null;
  ultimoError: string | null;
  puedeEscribir: boolean;
}) {
  const router = useRouter();
  const { mostrarToast } = useToast();
  const [leyendo, setLeyendo] = useState(false);
  const [avance, setAvance] = useState<{ revisados: number; encontradas: number; solas: number; quedan: number } | null>(null);
  const [desconectando, empezar] = useTransition();
  const [detener, setDetener] = useState(false);
  const parar = useRef(false);

  const leer = async () => {
    setLeyendo(true);
    setDetener(false);
    parar.current = false;
    const total = { revisados: 0, encontradas: 0, solas: 0, quedan: 0 };
    const avisos: string[] = [];
    let seguir = true;
    let vueltasSinAvance = 0;
    while (seguir) {
      const r = await leerMisCorreos(conexionId);
      if ("error" in r) {
        mostrarToast(r.error, "destructive");
        break;
      }
      total.revisados += r.revisados;
      total.encontradas += r.encontradas;
      total.solas += r.registradasSolas;
      total.quedan = r.quedan;
      avisos.push(...r.avisos);
      setAvance({ ...total });
      vueltasSinAvance = r.revisados === 0 ? vueltasSinAvance + 1 : 0;
      // Termina al no quedar nada, si dos tandas seguidas no avanzan (correos que la IA no pudo leer) o si se pidió parar.
      seguir = r.quedan > 0 && vueltasSinAvance < 2 && !parar.current;
      router.refresh();
    }
    setLeyendo(false);
    if (avisos.length) mostrarToast(`${avisos.length} correos no se pudieron leer; se reintentan la próxima vez.`, "info");
    mostrarToast(`Listo (${correo}): ${total.revisados} correos revisados, ${total.encontradas} facturas nuevas.`, "success");
    router.refresh();
  };

  return (
    <div className="flex flex-col gap-2 rounded-md border border-border/60 p-3 text-sm">
      <dl className="grid grid-cols-[auto_1fr] gap-x-4 gap-y-1">
        <dt className="text-muted-foreground">Cuenta</dt>
        <dd className="font-medium">{correo}</dd>
        <dt className="text-muted-foreground">Busca desde</dt>
        <dd>{leerDesde}</dd>
        <dt className="text-muted-foreground">Última lectura</dt>
        <dd>{ultimaLectura ?? "Todavía no"}</dd>
        {ultimoError && (
          <>
            <dt className="text-muted-foreground">Último error</dt>
            <dd className="text-destructive">{ultimoError}</dd>
          </>
        )}
      </dl>
      <div className="flex flex-wrap items-center gap-2">
        <button type="button" disabled={!puedeEscribir || leyendo} onClick={leer} className={`boton-neon rounded-md px-3 py-1.5 text-sm font-medium text-white disabled:opacity-50 ${anilloFoco}`}>
          {leyendo ? "Leyendo…" : "Leer mis correos"}
        </button>
        {leyendo && (
          <button
            type="button"
            onClick={() => {
              parar.current = true;
              setDetener(true);
            }}
            className={`rounded-md border border-border-control bg-card px-3 py-1.5 text-sm ${anilloFoco}`}
          >
            {detener ? "Parando…" : "Parar"}
          </button>
        )}
        {avance && (
          <span className="text-sm text-muted-foreground" aria-live="polite">
            {avance.revisados} correos revisados · {avance.encontradas} facturas{avance.solas ? ` (${avance.solas} entraron solas al libro)` : ""}
            {avance.quedan > 0 ? ` · faltan ${avance.quedan}` : ""}
          </span>
        )}
        {!leyendo && puedeEscribir && (
          <button
            type="button"
            disabled={desconectando}
            onClick={() =>
              empezar(async () => {
                if (!window.confirm(`¿Desconectar ${correo}? Lo ya leído se queda; el sistema deja de buscar facturas nuevas en ese correo.`)) return;
                const r = await desconectarMiCorreo(conexionId);
                if (r.error) mostrarToast(r.error, "destructive");
                else router.refresh();
              })
            }
            className={`ml-auto text-xs text-muted-foreground underline ${anilloFoco}`}
          >
            Desconectar este correo
          </button>
        )}
      </div>
    </div>
  );
}

/** Abre el PDF de la factura en otra pestaña. */
export function BotonPdf({ id }: { id: string }) {
  const { mostrarToast } = useToast();
  const [abriendo, empezar] = useTransition();
  return (
    <button
      type="button"
      disabled={abriendo}
      onClick={() =>
        empezar(async () => {
          const r = await verPdfFactura(id);
          if ("error" in r) mostrarToast(r.error, "destructive");
          else window.open(r.url, "_blank", "noopener,noreferrer");
        })
      }
      className={`rounded border border-border px-1.5 py-0.5 text-xs hover:bg-accent ${anilloFoco}`}
    >
      PDF
    </button>
  );
}
