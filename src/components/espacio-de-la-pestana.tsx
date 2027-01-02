"use client";

import { useEffect, useLayoutEffect, useState } from "react";
import { Button } from "@/components/ui/button";
import { conEspacioDePagina } from "@/lib/espacios/pagina";

/** El último espacio que se abrió en este navegador: así las demás pestañas saben que cambió. Solo es un aviso; quien frena es el servidor. */
const CLAVE = "espacio-abierto";
let espacioDeEstaPagina: string | null = null;
let instalado = false;

/** Cada pedido de esta página a nuestro servidor dice de qué espacio es la página (`src/lib/espacios/pagina.ts`). */
function instalar() {
  if (instalado) return;
  instalado = true;
  const original = window.fetch.bind(window);
  window.fetch = (entrada, init) => original(...conEspacioDePagina(entrada, init, espacioDeEstaPagina, window.location.href));
}

/** Antes de cambiar de espacio desde ESTA página: ese pedido no es de ningún espacio. */
export function soltarEspacioDeLaPagina() {
  espacioDeEstaPagina = null;
}

/** La franja «esta pestaña es de otro espacio», cuando en otra pestaña se cambió de espacio (2 ene 2027). No tapa la página: lo escrito se puede copiar. */
export function EspacioDeLaPestana({ id, nombre }: { id: string; nombre: string }) {
  const [vieja, setVieja] = useState(false);

  useLayoutEffect(() => {
    instalar();
    espacioDeEstaPagina = id;
    return () => {
      espacioDeEstaPagina = null;
    };
  }, [id]);

  useEffect(() => {
    try {
      localStorage.setItem(CLAVE, id);
    } catch {
      return; // sin almacenamiento no hay aviso; el servidor igual no guarda
    }
    const revisar = () => setVieja((localStorage.getItem(CLAVE) ?? id) !== id);
    window.addEventListener("storage", revisar);
    window.addEventListener("pageshow", revisar); // al volver atrás, el navegador puede mostrar la página de antes del cambio
    document.addEventListener("visibilitychange", revisar);
    return () => {
      window.removeEventListener("storage", revisar);
      window.removeEventListener("pageshow", revisar);
      document.removeEventListener("visibilitychange", revisar);
    };
  }, [id]);

  if (!vieja) return null;
  return (
    <div role="alert" className="sticky top-0 z-50 flex flex-wrap items-center justify-center gap-x-4 gap-y-2 border-b border-warning/40 bg-card px-4 py-2 text-sm shadow-md">
      <span>
        Esta pestaña es de <strong>{nombre}</strong>, pero cambiaste de espacio en otra. Aquí ya no se guarda nada.
      </span>
      {/* eslint-disable-next-line @next/next/no-location-assign-relative-destination -- recarga entera a propósito: nada del espacio anterior puede quedar en pantalla */}
      <Button type="button" onClick={() => window.location.assign("/")}>
        Abrir el espacio actual
      </Button>
    </div>
  );
}
