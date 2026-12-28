"use client";
/* eslint-disable @next/next/no-img-element -- fotos de Selección */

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

export interface ProductoSugerido {
  id: string;
  nombre: string;
  foto: string | null;
  videos: number;
}
const FOCO = "focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-foreground focus-visible:ring-offset-2 focus-visible:ring-offset-background";
const simple = (t: string) => t.normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase();

export function CrearPedido({ productos, estilos, computadora, topeVideo }: { productos: ProductoSugerido[]; estilos: EstiloVista[]; computadora: ComputadoraVista | null; topeVideo: number }) {
  const router = useRouter();
  const { mostrarToast } = useToast();
  const [pendiente, iniciar] = useTransition();
  const [texto, setTexto] = useState("");
  const [link, setLink] = useState("");
  const [elegido, setElegido] = useState<ProductoSugerido | null>(null);
  const [cantidad, setCantidad] = useState(MAX_IDEAS);
  const [fuera, setFuera] = useState<string[]>([]);
  const [usarVideos, setUsarVideos] = useState(true);
  const [hace, setHace] = useState<Hace>("computadora");

  const esLink = /^https?:\/\//i.test(texto.trim());
  const busca = simple(texto.trim());
  const lista = elegido ? [elegido] : esLink ? [] : productos.filter((p) => !busca || simple(p.nombre).includes(busca)).slice(0, busca ? 6 : 4);
  const marcados = estilos.filter((e) => !fuera.includes(e.clave));
  const hayProducto = !!(texto.trim() || link.trim());
  const ideas = cantidad === 1 ? "1 idea" : `${cantidad} ideas`;

  const crear = () =>
    iniciar(async () => {
      const r = await crearPedido({ entrada: texto, link, seleccionId: elegido?.id ?? null, cantidad, estilos: marcados.map((e) => e.clave), usarVideos, hace: computadora ? hace : "nube" });
      if (r.error !== undefined) return mostrarToast(r.error, "destructive");
      router.push(`/generador-videos/${r.id}`);
    });

  return (
    <form
      onSubmit={(e) => {
        e.preventDefault();
        if (hayProducto && marcados.length && !pendiente) crear();
      }}
      className="grid gap-x-9 gap-y-8 md:grid-cols-2"
    >
      <div className="flex min-w-0 flex-col gap-6">
        <div className="flex flex-col gap-1.5">
          <label htmlFor="producto-video" className={labelClass}>
            Producto
          </label>
          <input
            id="producto-video"
            value={texto}
            onChange={(e) => {
              setTexto(e.target.value);
              setElegido(null);
            }}
            placeholder="Escribe el nombre o elígelo de la lista"
            autoComplete="off"
            maxLength={600}
            className={`${fieldClass} min-h-11 w-full max-md:text-base`}
          />
          {lista.length > 0 && (
            <div role="group" aria-label="Productos de Selección" className="mt-1 flex flex-wrap gap-1.5">
              {lista.map((p) => (
                <button
                  key={p.id}
                  type="button"
                  aria-pressed={elegido?.id === p.id}
                  onClick={() => {
                    setElegido(elegido?.id === p.id ? null : p);
                    setTexto(elegido?.id === p.id ? "" : p.nombre);
                  }}
                  className={`flex min-h-11 max-w-full items-center gap-2 rounded-lg border bg-card py-1 pr-3 pl-1.5 text-left text-sm hover:bg-muted aria-pressed:border-primario aria-pressed:bg-accent aria-pressed:text-accent-foreground ${elegido?.id === p.id ? "" : "border-border"} ${FOCO}`}
                >
                  {p.foto ? <img src={p.foto} alt="" loading="lazy" className="size-8 shrink-0 rounded-[5px] object-cover" /> : <span aria-hidden="true" className="size-8 shrink-0 rounded-[5px] bg-muted" />}
                  <span className="truncate">{p.nombre}</span>
                </button>
              ))}
            </div>
          )}
          {!esLink && busca && !lista.length && !link.trim() && <p className="text-sm text-muted-foreground">Ese producto no está en Selección. Pega abajo el link con su información.</p>}
        </div>

        <div className="flex flex-col gap-1.5">
          <label htmlFor="link-video" className={labelClass}>
            Link con su información <span className="font-normal text-muted-foreground">(opcional)</span>
          </label>
          <input id="link-video" type="url" inputMode="url" value={link} onChange={(e) => setLink(e.target.value)} placeholder="https://…" autoComplete="off" maxLength={600} aria-describedby="nota-link-video" className={`${fieldClass} min-h-11 w-full max-md:text-base`} />
          <p id="nota-link-video" className="text-sm text-muted-foreground">Su landing, Dropi, Alibaba o la página donde se explique qué es y cómo se usa.</p>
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

        {!!elegido?.videos && (
          <label className="flex min-h-6 items-center gap-2.5 text-sm">
            <input type="checkbox" checked={usarVideos} onChange={(e) => setUsarVideos(e.target.checked)} className="size-[18px] shrink-0 accent-[var(--primario)]" />
            {elegido.videos === 1 ? "Tomar en cuenta el video elegido en Selección" : `Tomar en cuenta los ${elegido.videos} videos elegidos en Selección`}
          </label>
        )}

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
          <Button type="submit" disabled={pendiente || !hayProducto || !marcados.length} className="min-h-11 sm:min-h-10">
            {pendiente ? (esLink || link.trim() ? "Leyendo la página…" : "Preparando…") : `Proponer ${ideas}`}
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
