"use client";

import { createPortal } from "react-dom";
import { useEffect, useRef, useState } from "react";
import { anilloFoco } from "@/components/ui/field";
import { VisorImagen } from "@/components/ui/visor-imagen";
import { CerrarIcon } from "@/lib/nav-icons";
import type { FotoCuantoHay } from "@/lib/cuanto-hay/reglas";

/**
 * Las fotos y videos reales de una petición de «Cuánto hay» (30 nov 2026, videos además de fotos): miniaturas que se abren en grande. La foto en el
 * visor de siempre; el video con su reproductor y «Descargar». Lo usan quien pidió y despacho; despacho además puede quitar uno subido por error.
 */
export function ArchivosReales({ archivos, producto, onQuitar, quitando }: { archivos: FotoCuantoHay[]; producto: string; onQuitar?: (id: string) => void; quitando?: boolean }) {
  const [foto, setFoto] = useState<{ url: string; alt: string } | null>(null);
  const [video, setVideo] = useState<{ url: string; titulo: string } | null>(null);
  let nFoto = 0;
  let nVideo = 0;
  return (
    <>
      <ul role="list" className="m-0 flex list-none flex-wrap gap-1.5 p-0">
        {archivos.map((f) => {
          const nombre = f.video ? `el video ${++nVideo} de ${producto}` : `la foto ${++nFoto} de ${producto}`;
          return (
            <li key={f.id} className="relative">
              <button
                type="button"
                onClick={() => (f.video ? setVideo({ url: f.url, titulo: `Video de ${producto}` }) : setFoto({ url: f.url, alt: `Foto de ${producto}` }))}
                aria-label={`Ver ${nombre}`}
                className={`relative block h-14 w-14 overflow-hidden rounded-md border border-border bg-muted ${anilloFoco}`}
              >
                {f.video ? (
                  <>
                    {/* Solo el primer cuadro: el video se reproduce al abrirlo. */}
                    <video src={`${f.url}#t=0.1`} preload="metadata" muted playsInline className="h-14 w-14 object-cover" aria-hidden="true" />
                    <span aria-hidden="true" className="absolute inset-0 flex items-center justify-center">
                      <span className="flex h-6 w-6 items-center justify-center rounded-full bg-black/60 text-[10px] text-white">▶</span>
                    </span>
                  </>
                ) : (
                  // eslint-disable-next-line @next/next/no-img-element -- foto real firmada del almacén
                  <img src={f.url} alt="" loading="lazy" className="h-14 w-14 object-cover" />
                )}
              </button>
              {onQuitar && (
                <button
                  type="button"
                  onClick={() => onQuitar(f.id)}
                  disabled={quitando}
                  aria-label={`Quitar ${nombre}`}
                  className={`absolute -right-1.5 -top-1.5 flex h-6 w-6 items-center justify-center rounded-full border border-border bg-card text-xs font-semibold text-foreground shadow-sm hover:bg-muted disabled:opacity-50 ${anilloFoco}`}
                >
                  ×
                </button>
              )}
            </li>
          );
        })}
      </ul>
      <VisorImagen src={foto?.url ?? null} alt={foto?.alt} onClose={() => setFoto(null)} />
      <VisorVideo src={video?.url ?? null} titulo={video?.titulo ?? ""} onClose={() => setVideo(null)} />
    </>
  );
}

/** Un video a pantalla completa con su reproductor; Escape o clic afuera lo cierran. Con `src` nulo no muestra nada. */
function VisorVideo({ src, titulo, onClose }: { src: string | null; titulo: string; onClose: () => void }) {
  const cerrarRef = useRef<HTMLButtonElement>(null);
  useEffect(() => {
    if (!src) return;
    cerrarRef.current?.focus();
    const tecla = (e: KeyboardEvent) => {
      if (e.key === "Escape") onClose();
    };
    document.addEventListener("keydown", tecla);
    return () => document.removeEventListener("keydown", tecla);
  }, [src, onClose]);
  if (!src || typeof document === "undefined") return null;
  return createPortal(
    <div role="dialog" aria-modal="true" aria-label={titulo} className="fixed inset-0 z-[100] flex flex-col items-center justify-center gap-3 bg-black/85 p-4" onClick={onClose}>
      <button
        ref={cerrarRef}
        type="button"
        aria-label="Cerrar"
        onClick={onClose}
        className={`absolute top-3 right-3 flex h-10 w-10 items-center justify-center rounded-full bg-white/15 text-white hover:bg-white/25 ${anilloFoco}`}
      >
        <CerrarIcon className="h-5 w-5" aria-hidden="true" />
      </button>
      <video src={src} controls autoPlay playsInline className="max-h-[80vh] max-w-full rounded-md bg-black" onClick={(e) => e.stopPropagation()} />
      <a href={src} target="_blank" rel="noopener noreferrer" onClick={(e) => e.stopPropagation()} className={`rounded-md bg-white/15 px-3 py-1.5 text-sm font-medium text-white hover:bg-white/25 ${anilloFoco}`}>
        Abrir en otra pestaña o descargar
      </a>
    </div>,
    document.body,
  );
}
