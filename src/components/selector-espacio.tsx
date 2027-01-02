"use client";

import Link from "next/link";
import { useState, useTransition } from "react";
import { MenuDesplegable, TituloGrupoMenu, claseOpcionMenu } from "@/components/ui/menu-desplegable";
import { soltarEspacioDeLaPagina } from "@/components/espacio-de-la-pestana";
import { CheckIcon, ChevronRightIcon } from "@/lib/nav-icons";
import { cambiarEspacio } from "@/lib/espacios/acciones";

/**
 * «Cambiar de espacio» (arriba a la izquierda, como en la app de Jorge): el nombre del espacio actual y, al abrirlo, solo los espacios a los que pertenece la persona. Quien administra un espacio nuevo entra desde aquí a sus conexiones.
 * Cambiar recarga la app entera en el inicio: nada de lo que se veía en un espacio queda en pantalla en el otro.
 */
export function SelectorEspacio({ actual, todos, adminPlataforma = false, conexiones = false }: { actual: { id: string; nombre: string }; todos: { id: string; nombre: string }[]; adminPlataforma?: boolean; conexiones?: boolean }) {
  const [pending, startTransition] = useTransition();
  const [destino, setDestino] = useState<string | null>(null);
  const inicial = actual.nombre.trim().charAt(0).toUpperCase() || "E";

  if (todos.length <= 1 && !adminPlataforma && !conexiones) {
    return (
      <span className="inline-flex min-h-8 max-w-[16rem] items-center gap-2 text-sm font-medium" title={actual.nombre}>
        <span className="flex h-6 w-6 shrink-0 items-center justify-center rounded-md bg-primario text-xs font-semibold text-white" aria-hidden="true">{inicial}</span>
        <span className="truncate max-sm:sr-only">{actual.nombre}</span>
      </span>
    );
  }

  return (
    <>
      {pending && (
        <div className="fixed inset-0 z-50 flex items-start justify-center bg-background/50 pt-24 backdrop-blur-[1px]" role="status" aria-live="polite">
          <span className="flex items-center gap-2 rounded-full border border-border bg-card px-4 py-2 text-sm shadow-md">
            <span className="h-4 w-4 animate-spin rounded-full border-2 border-primario/30 border-t-primario" aria-hidden="true" />
            Cambiando a {destino ?? "otro espacio"}…
          </span>
        </div>
      )}
      <MenuDesplegable
        etiqueta={`Espacio de trabajo: ${actual.nombre}`}
        alineacion="izquierda"
        claseBoton={`inline-flex min-h-8 max-w-[16rem] items-center gap-2 rounded-md px-2 py-1 text-sm font-medium hover:bg-muted ${pending ? "opacity-60" : ""}`}
        contenidoBoton={
          <>
            <span className="flex h-6 w-6 shrink-0 items-center justify-center rounded-md bg-primario text-xs font-semibold text-white" aria-hidden="true">{inicial}</span>
            <span className="truncate max-sm:sr-only">{actual.nombre}</span>
            <ChevronRightIcon className="h-3.5 w-3.5 shrink-0 rotate-90 text-muted-foreground" />
          </>
        }
        claseMenu="w-72"
      >
        {(cerrar) => (
          <>
            <TituloGrupoMenu>Cambiar de espacio</TituloGrupoMenu>
            {todos.map((e) => (
              <button
                key={e.id}
                type="button"
                role="menuitemradio"
                aria-checked={e.id === actual.id}
                onClick={() => {
                  cerrar(true);
                  if (e.id === actual.id) return;
                  setDestino(e.nombre);
                  startTransition(async () => {
                    soltarEspacioDeLaPagina();
                    const r = await cambiarEspacio(e.id);
                    // Recarga completa en el inicio: ninguna pantalla ni dato del espacio anterior queda en el navegador.
                    window.location.assign(r.ok ? "/" : window.location.href);
                  });
                }}
                className={claseOpcionMenu}
              >
                <span className={e.id === actual.id ? "font-semibold" : ""}>{e.nombre}</span>
                {e.id === actual.id && <CheckIcon className="ml-auto h-4 w-4 text-success" />}
              </button>
            ))}
            {conexiones && (
              <Link href="/conexiones" onClick={() => cerrar(false)} className={`${claseOpcionMenu} mt-1 border-t border-border text-muted-foreground`}>
                Conexiones de este espacio
              </Link>
            )}
            {adminPlataforma && (
              <Link href="/espacios" onClick={() => cerrar(false)} className={`${claseOpcionMenu} mt-1 border-t border-border text-muted-foreground`}>
                Administrar espacios
              </Link>
            )}
          </>
        )}
      </MenuDesplegable>
    </>
  );
}
