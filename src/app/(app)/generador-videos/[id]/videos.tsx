"use client";

import { useRouter } from "next/navigation";
import { useRef, useState, useTransition } from "react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { fieldClass, labelClass } from "@/components/ui/field";
import { useToast } from "@/components/ui/toast";
import { ETIQUETA_VIDEO, minuto, resumenVideos, type Orden } from "@/lib/videos/videos";
import { crearLanding } from "../../generador-landings/actions";
import { corregirVideo, llevarALanding, ordenarVideo } from "../actions";
import type { EstiloVista } from "../datos";
import { ImagenFija, TONO_VIDEO } from "../piezas";
import type { PedidoVista, VideoVista } from "./vista-pedido";

const FOCO = "focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-foreground focus-visible:ring-offset-2 focus-visible:ring-offset-background";
const corrigiendo = (v: VideoVista) => !!v.correccion && (v.estado === "en_cola" || v.estado === "haciendose");
const etiqueta = (v: VideoVista) => (corrigiendo(v) ? "Corrigiendo" : v.estado === "haciendose" && v.paso ? v.paso : ETIQUETA_VIDEO[v.estado]);
const tono = (v: VideoVista) => (corrigiendo(v) ? ("warning" as const) : TONO_VIDEO[v.estado]);

/** El reproductor guarda su enlace: al actualizarse la página los enlaces cambian y el video volvería a empezar. */
function Reproductor({ src, portada, titulo }: { src: string; portada: string | null; titulo: string }) {
  const [fijo] = useState({ src, portada });
  return <video src={fijo.src} poster={fijo.portada ?? undefined} controls playsInline preload="metadata" aria-label={titulo} className="block aspect-[9/16] w-full rounded-xl bg-black object-cover" />;
}

export function Videos({ pedido, videos, estilos, aviso, puedeEscribir, ideasSinHacer, verIdeas }: { pedido: PedidoVista; videos: VideoVista[]; estilos: EstiloVista[]; aviso: string | null; puedeEscribir: boolean; ideasSinHacer: number; verIdeas: () => void }) {
  const router = useRouter();
  const { mostrarToast } = useToast();
  const [ocupado, iniciar] = useTransition();
  const [elegido, setElegido] = useState<string | null>(null);
  const arriba = useRef<HTMLDivElement>(null);
  const v = videos.find((x) => x.id === elegido) ?? videos.find((x) => x.estado === "listo") ?? videos.find((x) => x.video) ?? videos[0];
  const enMarcha = videos.some((x) => x.estado === "en_cola" || x.estado === "haciendose");
  const aprobados = videos.filter((x) => x.estado === "aprobado").length;
  const nombreEstilo = (clave: string) => estilos.find((e) => e.clave === clave)?.nombre ?? "Animación";
  const imagen = (x: VideoVista) => x.portada ?? estilos.find((e) => e.clave === x.estilo)?.muestra ?? null;

  const aLanding = () =>
    iniciar(async () => {
      const r = await llevarALanding(pedido.id);
      if (r.error !== undefined) return mostrarToast(r.error, "destructive");
      const l = await crearLanding({ seleccionId: r.seleccionId, modo: "cero" }).catch(() => ({ id: undefined }));
      if (l.id) return router.push(`/generador-landings/${l.id}?desde=videos`);
      mostrarToast("Los videos quedaron en Selección, elegidos para el producto. La landing la crea alguien con acceso a ese módulo.", "info");
    });

  return (
    <div className="flex flex-col gap-9">
      <div className="flex flex-col gap-4">
        <div className="flex flex-wrap items-baseline gap-x-3 gap-y-1">
          <h2 className="text-base font-semibold">{pedido.nombre}</h2>
          <p aria-live="polite" className="text-sm text-muted-foreground tabular-nums">
            {resumenVideos(videos.map((x) => x.estado))}.{enMarcha && " Puedes cerrar esta página: te llega un aviso cuando terminen."}
          </p>
        </div>
        {aviso && (
          <p role="status" className="rounded-lg bg-warning-soft px-4 py-3 text-sm text-warning">
            Lo que está en cola no ha empezado. {aviso}
          </p>
        )}

        <div ref={arriba} className="grid scroll-mt-20 items-start gap-7 md:grid-cols-[270px_minmax(0,1fr)]">
          <div className="mx-auto w-full max-w-[270px]">
            {v.video ? (
              <Reproductor key={v.ruta} src={v.video} portada={v.portada} titulo={v.gancho} />
            ) : (
              <div className="relative aspect-[9/16] w-full overflow-hidden rounded-xl bg-black">
                {imagen(v) && <ImagenFija key={v.id} src={imagen(v)!} className="size-full scale-115 object-cover opacity-45 blur-md" />}
                <div className="absolute inset-x-4 bottom-5 text-white">{etiqueta(v)}</div>
              </div>
            )}
          </div>
          <Detalle key={v.id} v={v} estilo={nombreEstilo(v.estilo)} puedeEscribir={puedeEscribir} puedePedir={puedeEscribir && pedido.mio} />
        </div>
      </div>

      <section aria-labelledby="titulo-todos" className="flex flex-col gap-3">
        <div className="flex flex-wrap items-center gap-3">
          <h2 id="titulo-todos" className="text-base font-semibold">
            {videos.length === 1 ? "El video" : `Los ${videos.length} videos`}
          </h2>
          <div className="ml-auto flex flex-wrap items-center gap-2">
            {ideasSinHacer > 0 && (
              <Button type="button" variant="ghost" className="min-h-11 sm:min-h-9" onClick={verIdeas}>
                {ideasSinHacer === 1 ? "1 idea sin hacer" : `${ideasSinHacer} ideas sin hacer`}
              </Button>
            )}
            {puedeEscribir && pedido.deSeleccion && (
              <Button type="button" variant="secondary" className="min-h-11 sm:min-h-9" disabled={!aprobados || ocupado} onClick={aLanding}>
                {ocupado ? "Llevando…" : "Llevar aprobados a la landing"}
              </Button>
            )}
          </div>
        </div>
        <ul className="grid grid-cols-2 gap-x-3 gap-y-4 sm:grid-cols-3 lg:grid-cols-5">
          {videos.map((x) => (
            <li key={x.id}>
              <button
                type="button"
                aria-pressed={x.id === v.id}
                onClick={() => {
                  setElegido(x.id);
                  const quieto = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
                  arriba.current?.scrollIntoView({ block: "start", behavior: quieto ? "auto" : "smooth" });
                }}
                className={`group flex w-full flex-col gap-1.5 rounded-lg text-left text-sm leading-snug ${FOCO}`}
              >
                <span className={`relative block aspect-[9/14] w-full overflow-hidden rounded-lg bg-black ${x.id === v.id ? "outline-primario outline-2 outline-offset-2" : ""}`}>
                  {imagen(x) && <ImagenFija key={x.portada ? x.ruta : x.estilo} src={imagen(x)!} className={`size-full object-cover ${x.portada ? (x.estado === "descartado" ? "opacity-40" : "") : "scale-115 opacity-45 blur-[9px]"}`} />}
                  <span className="absolute bottom-1.5 left-1.5">
                    <Badge tone={tono(x)}>{etiqueta(x)}</Badge>
                  </span>
                </span>
                <span className="line-clamp-2 font-medium group-hover:underline">{x.gancho}</span>
                <span className="text-muted-foreground">{nombreEstilo(x.estilo)}</span>
              </button>
            </li>
          ))}
        </ul>
      </section>
    </div>
  );
}

function Detalle({ v, estilo, puedeEscribir, puedePedir }: { v: VideoVista; estilo: string; puedeEscribir: boolean; puedePedir: boolean }) {
  const router = useRouter();
  const { mostrarToast } = useToast();
  const [ocupado, iniciar] = useTransition();
  // null = cerrado; -1 = todo el video; 0 en adelante = esa frase.
  const [frase, setFrase] = useState<number | null>(null);
  const [texto, setTexto] = useState("");
  const [recordar, setRecordar] = useState(false);
  const caja = useRef<HTMLTextAreaElement>(null);
  const terminado = v.estado === "listo" || v.estado === "aprobado";
  const puedeCorregir = puedePedir && terminado && v.corregible;

  const ordenar = (orden: Orden, dice?: string) =>
    iniciar(async () => {
      const r = await ordenarVideo(v.id, orden);
      if (r.error !== undefined) return mostrarToast(r.error, "destructive");
      if (dice) mostrarToast(dice);
      router.refresh();
    });
  const abrir = (f: number) => {
    setFrase(f);
    requestAnimationFrame(() => caja.current?.focus());
  };
  const enviar = () =>
    iniciar(async () => {
      const r = await corregirVideo(v.id, { texto, frase: frase === null || frase < 0 ? null : frase, recordar });
      if (r.error !== undefined) return mostrarToast(r.error, "destructive");
      mostrarToast(r.regla ? "Se corrige este video y quedó en Lo que sabe" : "Se corrige este video");
      setFrase(null);
      setTexto("");
      router.refresh();
    });

  return (
    <div className="flex min-w-0 flex-col gap-4">
      <div className="flex flex-col gap-1.5">
        <h3 className="text-xl leading-snug font-semibold tracking-tight text-balance">{v.gancho}</h3>
        <p className="flex flex-wrap items-center gap-x-2 gap-y-1 text-sm text-muted-foreground tabular-nums">
          <span>
            {v.angulo} · {estilo}
            {v.segundos !== null && ` · ${v.segundos} s`}
          </span>
          <Badge tone={tono(v)}>{etiqueta(v)}</Badge>
        </p>
      </div>

      {v.error && (
        <p role="alert" className="max-w-prose rounded-lg bg-destructive-soft px-3 py-2 text-sm text-destructive">
          {v.estado === "listo" ? `La corrección no salió: ${v.error} Este es el video de antes.` : v.error}
        </p>
      )}

      {puedeEscribir && (
        <div className="flex flex-wrap gap-2">
          {v.estado === "listo" && (
            <Button type="button" className="min-h-11 sm:min-h-10" disabled={ocupado} onClick={() => ordenar("aprobar", "Video aprobado")}>
              Aprobar
            </Button>
          )}
          {v.estado === "aprobado" && (
            <Button type="button" variant="secondary" className="min-h-11 sm:min-h-10" disabled={ocupado} onClick={() => ordenar("quitar_aprobacion")}>
              Quitar aprobación
            </Button>
          )}
          {puedeCorregir && (
            <Button type="button" variant="secondary" className="min-h-11 sm:min-h-10" onClick={() => abrir(-1)}>
              Corregir
            </Button>
          )}
          {puedePedir && (v.estado === "detenido" || v.estado === "error") && (
            <Button type="button" className="min-h-11 sm:min-h-10" disabled={ocupado} onClick={() => ordenar("reintentar", "Volvió a la cola")}>
              Volver a intentar
            </Button>
          )}
          {v.estado === "en_cola" && (
            <Button type="button" variant="secondary" className="min-h-11 sm:min-h-10" disabled={ocupado} onClick={() => ordenar("sacar_de_cola", "Salió de la cola")}>
              Sacar de la cola
            </Button>
          )}
          {v.descarga && (
            <a href={v.descarga} className={`inline-flex min-h-11 items-center rounded-md px-2 text-sm font-medium text-muted-foreground hover:text-foreground sm:min-h-10 ${FOCO}`}>
              Descargar
            </a>
          )}
          {["listo", "aprobado", "detenido", "error"].includes(v.estado) && (
            <Button type="button" variant="ghost" className="min-h-11 sm:min-h-10" disabled={ocupado} onClick={() => ordenar("descartar")}>
              Descartar
            </Button>
          )}
          {v.estado === "descartado" && (
            <Button type="button" variant="secondary" className="min-h-11 sm:min-h-10" disabled={ocupado} onClick={() => ordenar("recuperar")}>
              Recuperar
            </Button>
          )}
        </div>
      )}

      {puedeCorregir && frase !== null && (
        <form
          onSubmit={(e) => {
            e.preventDefault();
            if (texto.trim()) enviar();
          }}
          className="flex flex-col gap-3 rounded-[10px] bg-muted p-3.5"
        >
          <div className="flex flex-col gap-1.5">
            <label htmlFor={`corregir-${v.id}`} className={labelClass}>
              {frase < 0 ? "¿Qué cambiarías del video?" : `¿Qué cambiarías de esta frase? «${v.dice[frase]?.[2] ?? ""}»`}
            </label>
            <textarea ref={caja} id={`corregir-${v.id}`} rows={3} maxLength={600} value={texto} onChange={(e) => setTexto(e.target.value)} placeholder="Ej: que el producto aparezca antes" className={`${fieldClass} w-full resize-y max-md:text-base`} />
          </div>
          <label className="flex min-h-6 items-center gap-2.5 text-sm">
            <input type="checkbox" checked={recordar} onChange={(e) => setRecordar(e.target.checked)} className="size-[18px] shrink-0 accent-[var(--primario)]" />
            Recordarlo para los próximos videos
          </label>
          <div className="flex flex-wrap gap-2">
            <Button type="submit" className="min-h-11 sm:min-h-10" disabled={ocupado || !texto.trim()}>
              {ocupado ? "Enviando…" : "Enviar corrección"}
            </Button>
            <Button type="button" variant="ghost" className="min-h-11 sm:min-h-10" onClick={() => setFrase(null)}>
              Cancelar
            </Button>
          </div>
        </form>
      )}

      {corrigiendo(v) && <p className="max-w-prose text-sm">Se pidió: {v.correccion}</p>}
      {!v.video && (v.estado === "en_cola" || v.estado === "haciendose") && <p className="max-w-[56ch] text-sm">Cuando termine podrás verlo, aprobarlo o corregir una sola frase sin rehacer todo el video.</p>}

      {v.dice.length > 0 && (
        <div className="flex flex-col gap-1.5">
          <h4 className={labelClass}>Lo que dice</h4>
          <ul className="border-t border-border">
            {v.dice.map(([desde, , dice], i) => {
              const linea = (
                <>
                  <span className="text-muted-foreground tabular-nums">{minuto(desde)}</span>
                  <span>{dice}</span>
                </>
              );
              return (
                <li key={i} className="border-b border-border">
                  {puedeCorregir ? (
                    <button type="button" aria-pressed={frase === i} onClick={() => abrir(i)} className={`group grid w-full grid-cols-[44px_minmax(0,1fr)_auto] gap-2 px-1 py-2 text-left text-sm hover:bg-muted aria-pressed:bg-accent aria-pressed:text-accent-foreground ${FOCO}`}>
                      {linea}
                      <span className={`text-primario max-sm:sr-only ${frase === i ? "" : "opacity-0 group-hover:opacity-100 group-focus-visible:opacity-100"}`}>Corregir</span>
                    </button>
                  ) : (
                    <div className="grid grid-cols-[44px_minmax(0,1fr)] gap-2 px-1 py-2 text-sm">{linea}</div>
                  )}
                </li>
              );
            })}
          </ul>
        </div>
      )}
    </div>
  );
}
