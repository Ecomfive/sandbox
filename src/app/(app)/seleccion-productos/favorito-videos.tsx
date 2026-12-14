"use client";

import { useEffect, useRef } from "react";
import { anilloFoco } from "@/components/ui/field";
import { useToast } from "@/components/ui/toast";
import { Tooltip } from "@/components/ui/tooltip";
import { favoritoVideos } from "@/lib/testing/banco-videos";
import { EnlaceIcon } from "@/lib/nav-icons";

const claseBoton = `inline-flex items-center gap-1.5 rounded-md border border-privado/40 bg-privado/5 px-2.5 py-1 text-sm font-medium text-privado hover:bg-privado/10 ${anilloFoco}`;

/**
 * El favorito «Guardar videos» (banco de videos de Selección): no se pulsa aquí, se arrastra a la barra de favoritos y se pulsa con
 * una búsqueda abierta en la Biblioteca de anuncios de Meta o en TikTok. Su dirección se pone al montarse con el origen de la
 * plataforma (React no deja escribir un `javascript:` en `href`). Arrastrar no puede ser lo único (WCAG 2.5.7): «Copiar» deja la
 * misma dirección en el portapapeles para pegarla como la dirección de un favorito nuevo.
 */
export function FavoritoVideos() {
  const ref = useRef<HTMLAnchorElement>(null);
  const { mostrarToast } = useToast();
  useEffect(() => {
    try {
      ref.current?.setAttribute("href", favoritoVideos(window.location.origin));
    } catch {
      // Sin https no hay favorito: el enlace queda como «#» y su clic lo explica.
    }
  }, []);

  async function copiar() {
    try {
      await navigator.clipboard.writeText(favoritoVideos(window.location.origin));
      mostrarToast("Favorito copiado: pégalo como la dirección de un favorito nuevo.");
    } catch {
      mostrarToast("No se pudo copiar el favorito.", "destructive");
    }
  }

  return (
    <span className="inline-flex items-center gap-2">
      <Tooltip texto="Arrastrar a favoritos">
        <a
          ref={ref}
          href="#"
          draggable
          aria-label="Guardar videos: arrástralo a la barra de favoritos"
          onClick={(e) => {
            e.preventDefault();
            mostrarToast("Arrastra «Guardar videos» a tu barra de favoritos y púlsalo con una búsqueda de Ads Library o TikTok abierta.", "info");
          }}
          className={`${claseBoton} cursor-grab`}
        >
          <EnlaceIcon className="h-4 w-4" aria-hidden="true" />
          Guardar videos
        </a>
      </Tooltip>
      <button type="button" onClick={() => void copiar()} aria-label="Copiar el favorito Guardar videos" className={`rounded-md border border-border bg-card px-2.5 py-1 text-sm font-medium hover:bg-muted ${anilloFoco}`}>
        Copiar
      </button>
    </span>
  );
}
