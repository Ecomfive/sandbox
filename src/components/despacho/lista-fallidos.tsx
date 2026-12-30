"use client";

import { useState } from "react";
import { detalleFila } from "@/app/(app)/despacho-ciudad/actions";
import { Badge } from "@/components/ui/badge";
import { EstadoVacio } from "@/components/ui/estado-vacio";
import { anilloFoco } from "@/components/ui/field";
import type { ArchivoVisible } from "@/lib/monday/comprobantes";
import { diaConNombre, nombreTienda } from "@/lib/despacho/control-envios";
import type { DiaFallidos, FallidoVista } from "@/lib/despacho/fallidos";
import { VisorArchivos } from "./visor-archivos";

const ESTADO = { aprobado: ["success", "Aprobado"], rechazado: ["destructive", "No aprobado"] } as const;

/** Envíos Delivery › Fallidos: solo se mira. Lo primero de cada día es a cuántos les faltan las fotos. */
export function ListaFallidos({ dias, hoy }: { dias: DiaFallidos[]; hoy: string }) {
  if (!dias.length) return <EstadoVacio mensaje="No hay fallidos en estas dos semanas." />;
  return (
    <div className="flex flex-col gap-4">
      {dias.map((d) => (
        <section key={d.dia} aria-labelledby={`dia-${d.dia}`} className="rounded-lg border border-border bg-card">
          <header className="flex flex-wrap items-center justify-between gap-2 border-b border-border px-4 py-3">
            <h2 id={`dia-${d.dia}`} className="m-0 text-sm font-semibold">{d.dia === hoy ? "Hoy" : diaConNombre(d.dia)}</h2>
            <span className={`text-sm ${d.sinFotos ? "font-medium text-destructive" : "text-muted-foreground"}`}>{d.sinFotos ? `${d.sinFotos} sin fotos` : "Todos con fotos"}</span>
          </header>
          {d.deliverys.map((x) => (
            <div key={x.nombre} className="border-b border-border/60 px-4 py-3 last:border-0">
              <h3 className="m-0 text-xs font-medium text-muted-foreground">{x.nombre}</h3>
              <ul className="m-0 flex list-none flex-col p-0">
                {x.fallidos.map((f) => (
                  <Fallido key={f.itemId} f={f} />
                ))}
              </ul>
            </div>
          ))}
        </section>
      ))}
    </div>
  );
}

function Fallido({ f }: { f: FallidoVista }) {
  const [fotos, setFotos] = useState<ArchivoVisible[] | null>(null);
  const [estado, setEstado] = useState<"cerrado" | "abriendo" | "abierto">("cerrado");
  async function alternar() {
    if (estado === "abierto") return setEstado("cerrado");
    if (!fotos?.length) {
      setEstado("abriendo");
      const r = await detalleFila(f.itemId).catch(() => ({ error: "" }));
      setFotos("error" in r ? [] : r.comprobantes);
    }
    setEstado("abierto");
  }
  return (
    <li className="flex flex-col gap-1.5 py-2 text-sm">
      <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
        <b className="font-medium">#{f.numero}</b>
        <span className="text-muted-foreground">{f.tienda ? nombreTienda(f.tienda.toUpperCase()) : "Sin tienda"}</span>
        {f.fotos ? (
          <button type="button" onClick={alternar} disabled={estado === "abriendo"} aria-expanded={estado === "abierto"} className={`min-h-9 font-medium text-primario underline-offset-2 hover:underline ${anilloFoco}`}>
            {estado === "abriendo" ? "Abriendo…" : estado === "abierto" ? "Ocultar fotos" : `Ver ${f.fotos} ${f.fotos === 1 ? "foto" : "fotos"}`}
          </button>
        ) : (
          <span className="flex min-h-9 items-center font-medium text-destructive">Sin fotos</span>
        )}
        <span className="ml-auto">{f.revision ? <Badge tone={ESTADO[f.revision][0]}>{ESTADO[f.revision][1]}{f.por ? ` · ${f.por}` : ""}</Badge> : f.fotos ? <Badge tone="warning">Por aprobar</Badge> : null}</span>
      </div>
      {f.comentario && <span className="break-words text-muted-foreground">{f.comentario}</span>}
      {f.revision === "rechazado" && f.motivo && <span className="break-words text-destructive">Motivo: {f.motivo}</span>}
      {estado === "abierto" && (fotos?.length ? <VisorArchivos archivos={fotos} titulo={`Foto del pedido ${f.numero}`} /> : <span className="text-muted-foreground">No se pudieron abrir las fotos.</span>)}
    </li>
  );
}
