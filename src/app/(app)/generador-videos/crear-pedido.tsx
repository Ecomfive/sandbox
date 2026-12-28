"use client";
/* eslint-disable @next/next/no-img-element -- enlaces firmados de Storage */

import { useRouter } from "next/navigation";
import { useState, useTransition } from "react";
import { Button } from "@/components/ui/button";
import { fieldClass, labelClass } from "@/components/ui/field";
import { useToast } from "@/components/ui/toast";
import { CheckIcon } from "@/lib/nav-icons";
import type { Hace } from "@/lib/videos/puente";
import { dolares, MAX_IDEAS } from "@/lib/videos/videos";
import { crearPedido } from "./actions";
import type { ComputadoraVista, EstiloVista } from "./datos";

const FOCO = "focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-foreground focus-visible:ring-offset-2 focus-visible:ring-offset-background";

export function CrearPedido({ estilos, computadora, topeVideo }: { estilos: EstiloVista[]; computadora: ComputadoraVista | null; topeVideo: number }) {
  const router = useRouter();
  const { mostrarToast } = useToast();
  const [pendiente, iniciar] = useTransition();
  const [link, setLink] = useState("");
  const [cantidad, setCantidad] = useState(MAX_IDEAS);
  const [fuera, setFuera] = useState<string[]>([]);
  const [hace, setHace] = useState<Hace>("computadora");

  const marcados = estilos.filter((e) => !fuera.includes(e.clave));
  const ideas = cantidad === 1 ? "1 idea" : `${cantidad} ideas`;

  const crear = () =>
    iniciar(async () => {
      const r = await crearPedido({ link, cantidad, estilos: marcados.map((e) => e.clave), hace: computadora ? hace : "nube" });
      if (r.error !== undefined) return mostrarToast(r.error, "destructive");
      router.push(`/generador-videos/${r.id}`);
    });

  return (
    <form
      noValidate
      onSubmit={(e) => {
        e.preventDefault();
        if (link.trim() && marcados.length && !pendiente) crear();
      }}
      className="grid gap-x-9 gap-y-8 md:grid-cols-2"
    >
      <div className="flex min-w-0 flex-col gap-6">
        <div className="flex flex-col gap-1.5">
          <label htmlFor="link-video" className={labelClass}>
            Link del producto
          </label>
          <input id="link-video" type="url" inputMode="url" value={link} onChange={(e) => setLink(e.target.value)} placeholder="https://…" autoComplete="off" maxLength={600} aria-describedby="nota-link-video" className={`${fieldClass} min-h-11 w-full max-md:text-base`} />
          <p id="nota-link-video" className="text-sm text-muted-foreground">Su landing, la tienda o Alibaba. De esa página salen el nombre, la foto y lo que hace.</p>
        </div>

        <div className="flex flex-col gap-1.5">
          <span id="cuantos-videos" className={labelClass}>
            Cuántos videos
          </span>
          <div className="flex items-center gap-3">
            <div role="group" aria-labelledby="cuantos-videos" className="inline-flex overflow-hidden rounded-md border border-border-control bg-card">
              <button type="button" aria-label="Quitar uno" disabled={cantidad <= 1} onClick={() => setCantidad(cantidad - 1)} className="size-11 text-lg hover:bg-muted focus-visible:bg-muted focus-visible:outline-none disabled:opacity-40">
                −
              </button>
              <output aria-live="polite" className="grid w-11 place-items-center border-x border-border font-semibold tabular-nums">
                {cantidad}
              </output>
              <button type="button" aria-label="Agregar uno" disabled={cantidad >= MAX_IDEAS} onClick={() => setCantidad(cantidad + 1)} className="size-11 text-lg hover:bg-muted focus-visible:bg-muted focus-visible:outline-none disabled:opacity-40">
                +
              </button>
            </div>
            <span className="text-sm text-muted-foreground">Cada uno con su ángulo de venta y su gancho.</span>
          </div>
        </div>

        {computadora && (
          <fieldset className="m-0 flex min-w-0 flex-col gap-2 border-0 p-0">
            <legend className={`${labelClass} mb-2 p-0`}>Quién los hace</legend>
            {(
              [
                ["computadora", "Tu computadora", "Con tu plan de Claude, uno por uno."],
                ["nube", "La nube", `Gasta créditos: hasta ${dolares(topeVideo)} por video.`],
              ] as const
            ).map(([clave, nombre, nota]) => (
              <label key={clave} className="flex min-h-11 cursor-pointer items-center gap-3 rounded-lg border border-border bg-card px-3 py-2 text-sm has-checked:border-primario has-checked:bg-accent">
                <input type="radio" name="quien-hace" checked={hace === clave} onChange={() => setHace(clave)} className="size-[18px] shrink-0 accent-[var(--primario)]" />
                <span className="flex flex-col">
                  <span className="font-medium">{nombre}</span>
                  <span className="text-muted-foreground">{nota}</span>
                </span>
              </label>
            ))}
            {hace === "computadora" && computadora.apagada && <p className="text-sm text-warning">{computadora.vistoEn ? "Hace horas que tu computadora no pregunta por videos. Enciéndela y deja Claude abierto." : "Falta confirmar tu computadora. Se ve en Lo que sabe."}</p>}
          </fieldset>
        )}

        <div className="flex flex-col items-start gap-2">
          <Button type="submit" disabled={pendiente || !link.trim() || !marcados.length} className="min-h-11 sm:min-h-10">
            {pendiente ? "Leyendo la página…" : `Proponer ${ideas}`}
          </Button>
          <p className="text-sm text-muted-foreground">Primero ves las ideas. No se hace ningún video hasta que las apruebes.</p>
        </div>
      </div>

      <fieldset className="m-0 min-w-0 border-0 p-0">
        <legend className={`${labelClass} mb-2 p-0`}>Animaciones que se pueden usar</legend>
        <div className="grid grid-cols-3 gap-2.5 sm:grid-cols-4">
          {estilos.map((e) => {
            const on = !fuera.includes(e.clave);
            return (
              <button key={e.id} type="button" aria-pressed={on} onClick={() => setFuera(on ? [...fuera, e.clave] : fuera.filter((x) => x !== e.clave))} className={`group relative flex flex-col gap-1.5 rounded-lg text-left text-sm ${FOCO}`}>
                <span className={`relative block aspect-[9/14] w-full overflow-hidden rounded-lg bg-muted transition-opacity motion-reduce:transition-none ${on ? "outline-primario outline-2 outline-offset-2" : "opacity-45"}`}>
                  {e.muestra && <img src={e.muestra} alt="" className="size-full object-cover" />}
                  {on && (
                    <span aria-hidden="true" className="absolute top-1.5 right-1.5 grid size-[22px] place-items-center rounded-full bg-primario text-white">
                      <CheckIcon className="size-3.5" />
                    </span>
                  )}
                </span>
                <span className="leading-tight">{e.nombre}</span>
              </button>
            );
          })}
        </div>
        <p className="mt-2.5 text-sm text-muted-foreground">{marcados.length ? (cantidad === 1 ? "El video usa una de las que dejes marcadas." : `Los ${cantidad} videos se reparten entre las que dejes marcadas.`) : "Deja marcada al menos una."}</p>
      </fieldset>
    </form>
  );
}
