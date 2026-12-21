"use client";

import { useState, useTransition } from "react";
import { Bandera } from "@/components/paises/bandera";
import { LOGO_PLATAFORMA } from "@/components/plataformas/selector-plataforma";
import { MenuDesplegable, TituloGrupoMenu, claseOpcionMenu } from "@/components/ui/menu-desplegable";
import { CheckIcon, ChevronRightIcon } from "@/lib/nav-icons";
import { PAISES_NAV } from "@/lib/nav-data";
import { setPaisActual } from "@/lib/pais-actions";
import { setPlataformaActual } from "@/lib/plataforma-actions";
import { plataformaDe, type Plataforma, type PlataformaId } from "@/lib/plataformas";

/**
 * Después de cambiar el país o la plataforma se carga la página de nuevo (21 dic 2026, velocidad): antes se esperaba en la pantalla vieja a que la nueva estuviera
 * completa, con sus partes lentas (7 a 9 s); así sale enseguida la pantalla de carga y lo demás llega por partes. Al cambiar de país se quitan de la dirección la
 * tienda y el pedido abiertos, que eran del país anterior.
 */
function cargarDeNuevo(otroPais: boolean) {
  const url = new URL(window.location.href);
  if (otroPais) for (const k of ["tienda", "pedido"]) url.searchParams.delete(k);
  window.location.assign(url.toString());
}

function GloboIcon(props: React.SVGProps<SVGSVGElement>) {
  return (
    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={1.75} strokeLinecap="round" strokeLinejoin="round" {...props}>
      <circle cx="12" cy="12" r="9" />
      <path d="M3 12h18M12 3c3 3 3 15 0 18M12 3c-3 3-3 15 0 18" />
    </svg>
  );
}

/**
 * Contexto de trabajo en la barra de arriba: el país y la plataforma («Costa Rica · Drop»), los dos se cambian aquí (3 nov 2026, pedido de Hernán: antes la plataforma solo se
 * mostraba). La plataforma es la misma que elige el selector de Análisis de competencia (comparten la cookie). `plataformas` son las que existen en el país: Drop es solo de Costa
 * Rica, así que con otro país no hay nada que elegir y la sección «Plataforma» ni se dibuja.
 */
export function SelectorContexto({ pais, plataforma, plataformas, permitidos = null }: { pais: string; plataforma: PlataformaId; plataformas: readonly Plataforma[]; permitidos?: string[] | null }) {
  // Solo los países que la persona puede ver (`null` = todos).
  const paises = permitidos === null ? PAISES_NAV : PAISES_NAV.filter((p) => permitidos.includes(p.codigo));
  const [pending, startTransition] = useTransition();
  // A dónde se está cambiando, para el aviso de pantalla completa mientras carga (21 dic 2026, Hernán: «dura mucho cuando se cambia de un país a otro»).
  const [destino, setDestino] = useState<string | null>(null);
  const nombrePais = PAISES_NAV.find((p) => p.codigo === pais)?.nombre ?? pais;
  const nombrePlataforma = plataformaDe(plataforma).nombre;
  // Sin un país conocido (p. ej. «Sin país») queda el globo.
  const conBandera = PAISES_NAV.some((p) => p.codigo === pais);

  return (
    <>
    {pending && (
      // Mientras llega el otro país, la pantalla vieja queda tapada: nadie trabaja sin querer sobre los pedidos del país anterior.
      <div className="fixed inset-0 z-50 flex items-start justify-center bg-background/50 pt-24 backdrop-blur-[1px]" role="status" aria-live="polite">
        <span className="fixed inset-x-0 top-0 h-0.5 animate-pulse bg-primary" aria-hidden="true" />
        <span className="flex items-center gap-2 rounded-full border border-border bg-card px-4 py-2 text-sm shadow-md">
          <span className="h-4 w-4 animate-spin rounded-full border-2 border-primary/30 border-t-primary" aria-hidden="true" />
          Cambiando a {destino ?? "otro país"}…
        </span>
      </div>
    )}
    <MenuDesplegable
      etiqueta={`País y plataforma: ${nombrePais}, ${nombrePlataforma}`}
      claseBoton={`inline-flex min-h-8 items-center gap-1.5 rounded-full border border-border-control bg-card px-3 py-1 text-sm hover:bg-muted ${pending ? "opacity-60" : ""}`}
      contenidoBoton={
        <>
          {conBandera ? <Bandera codigo={pais} /> : <GloboIcon className="h-4 w-4 text-muted-foreground" />}
          <span className="hidden sm:inline">
            {nombrePais}
            <span className="text-muted-foreground"> · {nombrePlataforma}</span>
          </span>
          <ChevronRightIcon className="h-3.5 w-3.5 rotate-90 text-muted-foreground" />
        </>
      }
      claseMenu="w-64"
    >
      {(cerrar) => (
        <>
          <TituloGrupoMenu>País</TituloGrupoMenu>
          {paises.map((p) => (
            <button
              key={p.codigo}
              type="button"
              role="menuitemradio"
              aria-checked={p.codigo === pais}
              disabled={p.pronto}
              onClick={() => {
                cerrar(true);
                if (p.codigo !== pais) {
                  setDestino(p.nombre);
                  startTransition(async () => {
                    await setPaisActual(p.codigo, false);
                    cargarDeNuevo(true);
                  });
                }
              }}
              className={claseOpcionMenu}
            >
              <Bandera codigo={p.codigo} />
              <span className={p.codigo === pais ? "font-semibold" : ""}>{p.nombre}</span>
              {p.codigo === pais && <CheckIcon className="ml-auto h-4 w-4 text-success" />}
              {p.pronto && <span className="ml-auto rounded-full border border-border px-2 text-[0.65rem] text-muted-foreground">Pronto</span>}
            </button>
          ))}
          {plataformas.length > 1 && (
            <>
            <div role="separator" className="my-1 border-t border-border" />
            <TituloGrupoMenu>Plataforma</TituloGrupoMenu>
            {plataformas.map((p) => {
              const Logo = LOGO_PLATAFORMA[p.id];
              return (
                <button
                  key={p.id}
                  type="button"
                  role="menuitemradio"
                  aria-checked={p.id === plataforma}
                  onClick={() => {
                    cerrar(true);
                    if (p.id !== plataforma) {
                      setDestino(p.nombre);
                      startTransition(async () => {
                        await setPlataformaActual(p.id, false);
                        cargarDeNuevo(false);
                      });
                    }
                  }}
                  className={claseOpcionMenu}
                >
                  <Logo marca className="h-4 w-4" />
                  <span className={p.id === plataforma ? "font-semibold" : ""}>{p.nombre}</span>
                  {p.id === plataforma && <CheckIcon className="ml-auto h-4 w-4 text-success" />}
                </button>
              );
            })}
            </>
          )}
        </>
      )}
    </MenuDesplegable>
    </>
  );
}
