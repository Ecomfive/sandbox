"use client";

import { useCallback, useEffect, useState } from "react";
import { anilloFoco } from "@/components/ui/field";
import { useToast } from "@/components/ui/toast";
import { diasDesde, ETIQUETA_ORIGEN, TEXTO_VIDEOS_TEST, VIDEOS_MAX_TEST, VIDEOS_MIN_TEST, type OrigenVideo } from "@/lib/testing/banco-videos";
import { FavoritoVideos } from "./favorito-videos";
import type { FilaSeleccion } from "./def-seleccion";
import { elegirVideoBanco, quitarVideoBanco, videosDeSeleccion, type VideoBanco } from "./videos-actions";

const hoyLocal = () => new Date().toLocaleDateString("en-CA", { timeZone: "America/Panama" });
const duracion = (s: number | null) => (s === null ? null : `${Math.floor(s / 60)}:${String(s % 60).padStart(2, "0")}`);
const compacto = (n: number) => n.toLocaleString("es-PA", { notation: "compact", maximumFractionDigits: 1 });

type Filtro = "todos" | OrigenVideo;

/**
 * El banco de videos de un producto de Selección (prototipo aprobado, 14 dic 2026): los videos guardados con «Guardar videos»
 * desde Ads Library o TikTok, filtrables por origen, y «Usar en el test» para elegir los que van al test (hacen falta de 7 a 10).
 */
export function BancoVideosFicha({ fila, puedeEscribir, alCambiar }: { fila: FilaSeleccion; puedeEscribir: boolean; alCambiar: () => void }) {
  const { mostrarToast } = useToast();
  const [videos, setVideos] = useState<VideoBanco[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [filtro, setFiltro] = useState<Filtro>("todos");
  const [ocupado, setOcupado] = useState<string | null>(null);

  const cargar = useCallback(async () => {
    const r = await videosDeSeleccion(fila.id).catch(() => ({ error: "No se pudieron leer los videos." }));
    if ("error" in r) {
      setError(r.error);
      setVideos([]);
    } else {
      setError(null);
      setVideos(r.videos);
    }
  }, [fila.id]);

  useEffect(() => {
    let vivo = true;
    void videosDeSeleccion(fila.id)
      .catch(() => ({ error: "No se pudieron leer los videos." }))
      .then((r) => {
        if (!vivo) return;
        setFiltro("todos");
        if ("error" in r) {
          setError(r.error);
          setVideos([]);
        } else {
          setError(null);
          setVideos(r.videos);
        }
      });
    return () => {
      vivo = false;
    };
  }, [fila.id]);

  async function elegir(v: VideoBanco) {
    if (!v.elegido && elegidos >= VIDEOS_MAX_TEST) return mostrarToast(`Ya hay ${VIDEOS_MAX_TEST} elegidos: quita uno para elegir otro.`, "destructive");
    if (!v.elegido && !v.url) return mostrarToast("Este video no tiene archivo: no puede ir al test.", "destructive");
    setOcupado(v.id);
    setVideos((vs) => vs?.map((x) => (x.id === v.id ? { ...x, elegido: !v.elegido } : x)) ?? vs);
    const r = await elegirVideoBanco(v.id, !v.elegido).catch(() => ({ error: "No se pudo cambiar." }));
    if (r.error) {
      mostrarToast(r.error, "destructive");
      await cargar();
    } else alCambiar();
    setOcupado(null);
  }

  async function quitar(v: VideoBanco) {
    if (!confirm(`¿Quitar este video del banco${v.anunciante ? ` (${v.anunciante})` : ""}? Se borra su archivo.`)) return;
    setOcupado(v.id);
    const r = await quitarVideoBanco(v.id).catch(() => ({ error: "No se pudo quitar." }));
    if (r.error) mostrarToast(r.error, "destructive");
    else {
      setVideos((vs) => vs?.filter((x) => x.id !== v.id) ?? vs);
      alCambiar();
    }
    setOcupado(null);
  }

  const todos = videos ?? [];
  const vistos = todos.filter((v) => filtro === "todos" || v.origen === filtro);
  const elegidos = todos.filter((v) => v.elegido).length;
  const hoy = hoyLocal();
  const chips: [Filtro, string][] = [
    ["todos", "Todos"],
    ["ads_library", "Ads Library"],
    ["tiktok", "TikTok"],
  ];

  return (
    <section aria-labelledby="banco-videos-titulo" className="flex flex-col gap-3 border-b border-border px-5 py-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h3 id="banco-videos-titulo" className="m-0 text-sm font-semibold">
          Banco de videos <span className="font-normal text-muted-foreground">({todos.length})</span>
        </h3>
        {todos.length > 0 && (
          <div role="group" aria-label="Filtrar por origen" className="flex gap-1">
            {chips.map(([valor, etiqueta]) => (
              <button
                key={valor}
                type="button"
                aria-pressed={filtro === valor}
                onClick={() => setFiltro(valor)}
                className={`min-h-7 rounded-full border px-2.5 text-xs ${filtro === valor ? "border-privado bg-privado/10 text-privado" : "border-border bg-card text-muted-foreground hover:bg-muted"} ${anilloFoco}`}
              >
                {etiqueta}
              </button>
            ))}
          </div>
        )}
      </div>

      {(fila.adsAnunciantes !== null || fila.probWinner !== null) && (
        <p className="m-0 flex flex-wrap gap-x-4 gap-y-1 text-xs text-muted-foreground">
          {fila.probWinner !== null && (
            <span>
              <b className="text-privado">{fila.probWinner} %</b> prob. winner
            </span>
          )}
          {fila.adsAnunciantes !== null && <span>{fila.adsAnunciantes} anunciantes en Ads Library</span>}
          {fila.adsDiasMax !== null && <span>{fila.adsDiasMax} días el anuncio más viejo</span>}
        </p>
      )}

      {videos === null ? (
        <p className="m-0 text-sm text-muted-foreground">Cargando videos…</p>
      ) : error ? (
        <p role="alert" className="m-0 text-sm text-destructive">
          {error}
        </p>
      ) : todos.length === 0 ? (
        <div className="flex flex-col gap-2 rounded-lg border border-dashed border-privado/40 bg-privado/5 px-3 py-3 text-sm">
          <p className="m-0 font-semibold text-privado">Sin videos: búscalos</p>
          <p className="m-0 text-muted-foreground">
            Abre la búsqueda del producto en la Biblioteca de anuncios o en TikTok y pulsa el favorito «Guardar videos». Si aún no lo tienes, arrástralo a la barra de favoritos:
          </p>
          <FavoritoVideos />
        </div>
      ) : (
        <ul className="m-0 grid list-none grid-cols-2 gap-2.5 p-0 sm:grid-cols-3">
          {vistos.map((v) => {
            const dias = diasDesde(v.activoDesde, hoy);
            const detalle = [
              dias !== null ? `Activo ${dias} ${dias === 1 ? "día" : "días"}` : null,
              v.vistas !== null ? `${compacto(v.vistas)} vistas` : null,
              v.anunciosMismoContenido && v.anunciosMismoContenido > 1 ? `${v.anunciosMismoContenido} anuncios` : null,
            ]
              .filter(Boolean)
              .join(" · ");
            return (
              <li key={v.id} className={`flex flex-col overflow-hidden rounded-lg border bg-card text-xs ${v.elegido ? "border-privado ring-1 ring-privado" : "border-border"}`}>
                <div className="relative bg-black">
                  {v.url ? (
                    <video src={v.url} preload="metadata" controls playsInline className="h-44 w-full object-contain" />
                  ) : (
                    <div className="flex h-44 flex-col items-center justify-center gap-1 px-2 text-center text-white/80">
                      <span>Sin archivo</span>
                      {v.error && <span className="text-[11px] text-white/60">{v.error}</span>}
                    </div>
                  )}
                  <span className="pointer-events-none absolute left-1.5 top-1.5 rounded bg-white px-1.5 py-0.5 text-[10px] font-semibold text-foreground">{ETIQUETA_ORIGEN[v.origen]}</span>
                  {v.duracionSeg !== null && <span className="pointer-events-none absolute bottom-10 right-1.5 rounded bg-black/70 px-1 py-0.5 text-[10px] text-white">{duracion(v.duracionSeg)}</span>}
                </div>
                <div className="flex flex-col gap-0.5 px-2 py-1.5">
                  <span className="flex items-center justify-between gap-1">
                    <span className="truncate font-semibold" title={v.anunciante ?? undefined}>
                      {v.anunciante ?? "Sin anunciante"}
                    </span>
                    {v.urlOrigen && (
                      <a href={v.urlOrigen} target="_blank" rel="noopener noreferrer" className={`shrink-0 text-privado underline ${anilloFoco}`} aria-label={`Ver el original en ${ETIQUETA_ORIGEN[v.origen]}`}>
                        Ver
                      </a>
                    )}
                  </span>
                  <span className="text-muted-foreground">{detalle || " "}</span>
                </div>
                {puedeEscribir && (
                  <div className="mt-auto flex border-t border-border">
                    <button
                      type="button"
                      disabled={ocupado === v.id}
                      onClick={() => void elegir(v)}
                      aria-pressed={v.elegido}
                      className={`min-h-9 flex-1 px-2 font-semibold ${v.elegido ? "bg-privado text-white" : "text-privado hover:bg-privado/5"} ${anilloFoco}`}
                    >
                      {v.elegido ? "Elegido para el test" : "Usar en el test"}
                    </button>
                    <button
                      type="button"
                      disabled={ocupado === v.id}
                      onClick={() => void quitar(v)}
                      aria-label={`Quitar del banco el video${v.anunciante ? ` de ${v.anunciante}` : ""}`}
                      className={`min-h-9 border-l border-border px-2 text-muted-foreground hover:bg-muted hover:text-destructive ${anilloFoco}`}
                    >
                      ×
                    </button>
                  </div>
                )}
              </li>
            );
          })}
        </ul>
      )}

      {todos.length > 0 && (
        <div className="flex flex-wrap items-center justify-between gap-2 text-sm">
          <span>
            <b className={elegidos >= VIDEOS_MIN_TEST ? "text-privado" : undefined}>{elegidos}</b> elegidos para el test ({TEXTO_VIDEOS_TEST})
            {elegidos < VIDEOS_MIN_TEST && todos.length >= VIDEOS_MIN_TEST && <span className="ml-2 text-xs font-semibold text-privado">Elige {VIDEOS_MIN_TEST - elegidos} más</span>}
            {todos.length < VIDEOS_MIN_TEST && <span className="ml-2 text-xs font-semibold text-privado">Faltan {VIDEOS_MIN_TEST - todos.length} videos en el banco</span>}
          </span>
          <a href="/creacion-ofertas" className={`rounded-md bg-privado px-3 py-1.5 text-sm font-semibold text-white hover:opacity-90 ${anilloFoco}`}>
            Ir a Creación de ofertas
          </a>
        </div>
      )}
    </section>
  );
}
