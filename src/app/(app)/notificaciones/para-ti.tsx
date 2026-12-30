"use client";

import Link from "next/link";
import { useTransition } from "react";
import { useRouter } from "next/navigation";
import { BotonBarra } from "@/components/panel/piezas-panel";
import { anilloFoco } from "@/components/ui/field";
import { rutaInterna } from "@/lib/avisos-pantalla";
import { RUTA_LISTA_PUERTO } from "@/lib/compras/llegadas-avisos";
import { LlegadasPuertoAviso, type LlegadasEnAvisos } from "./llegadas-puerto-aviso";
import { marcarAvisoLeido, marcarTodosLeidos } from "@/lib/menciones-actions";

export interface AvisoParaTi {
  id: string;
  titulo: string;
  texto: string | null;
  href: string;
  leida: boolean;
  creadoEn: string;
}

const fechaHora = (iso: string) =>
  new Date(iso).toLocaleString("es-PA", { day: "numeric", month: "short", hour: "numeric", minute: "2-digit", timeZone: "America/Panama" });

/**
 * «Para ti»: los avisos personales (alguien te etiquetó con «@» en un comentario o una nota). Pulsar uno lo marca como
 * leído y lleva al lugar donde te mencionaron; los sin leer van marcados.
 */
export function ParaTi({ avisos, llegadas }: { avisos: AvisoParaTi[]; llegadas?: LlegadasEnAvisos | null }) {
  const router = useRouter();
  const [pendiente, start] = useTransition();
  const sinLeer = avisos.filter((a) => !a.leida).length + (llegadas?.sinLeer ?? 0);

  function abrirLlegadas(l: LlegadasEnAvisos) {
    start(async () => {
      if (l.sinLeer > 0) await Promise.all(l.avisoIds.map((id) => marcarAvisoLeido(id)));
      router.push(l.href);
    });
  }

  return (
    <section aria-labelledby="titulo-para-ti" className="flex flex-col gap-3 rounded-xl border border-border bg-card p-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h2 id="titulo-para-ti" className="m-0 text-sm font-semibold">
          Para ti{" "}
          {sinLeer > 0 && <span className="ml-1 rounded-full bg-aviso px-1.5 py-0.5 text-xs font-semibold text-white tabular-nums">{sinLeer}</span>}
        </h2>
        {sinLeer > 0 && (
          <BotonBarra disabled={pendiente} onClick={() => start(async () => void (await marcarTodosLeidos()))}>
            Marcar todas como leídas
          </BotonBarra>
        )}
      </div>
      {llegadas && <LlegadasPuertoAviso datos={llegadas} pendiente={pendiente} alAbrir={() => abrirLlegadas(llegadas)} />}
      {avisos.length === 0 && !llegadas ? (
        <p className="m-0 text-sm text-muted-foreground">Cuando alguien te etiquete con @ en un comentario o una nota, te avisamos aquí.</p>
      ) : avisos.length > 0 ? (
        <ul className="m-0 flex list-none flex-col gap-1 p-0">
          {avisos.map((a) => (
            <li key={a.id}>
              {/* Un enlace de verdad (30 dic 2026): antes esperaba a marcarlo leído y, si eso fallaba, no llevaba a ningún lado. */}
              <Link
                href={rutaInterna(a.href)}
                onClick={() => {
                  if (!a.leida) void marcarAvisoLeido(a.id).catch(() => undefined);
                }}
                className={`flex w-full text-foreground no-underline flex-col gap-0.5 rounded-lg px-3 py-2 text-left hover:bg-muted ${a.leida ? "" : "bg-primario-suave"} ${anilloFoco}`}
              >
                <span className="flex items-start gap-2 text-sm">
                  {!a.leida && <span aria-hidden="true" className="mt-1.5 h-2 w-2 shrink-0 rounded-full bg-primario" />}
                  <span className={a.leida ? "" : "font-medium"}>{a.titulo}</span>
                  {!a.leida && <span className="sr-only">(sin leer)</span>}
                </span>
                {a.texto && <span className="line-clamp-2 text-xs text-muted-foreground">«{a.texto}»</span>}
                <span className="flex flex-wrap items-center gap-2 text-xs text-muted-foreground">
                  {fechaHora(a.creadoEn)}
                  {a.href === RUTA_LISTA_PUERTO && <span className="rounded-md border border-border-control bg-card px-2 py-0.5 font-medium text-foreground">Ver lista</span>}
                </span>
              </Link>
            </li>
          ))}
        </ul>
      ) : null}
    </section>
  );
}
