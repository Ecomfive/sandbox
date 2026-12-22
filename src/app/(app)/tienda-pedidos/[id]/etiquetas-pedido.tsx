"use client";

import { useState } from "react";
import { anilloFoco, fieldClassSm } from "@/components/ui/field";
import { Tooltip } from "@/components/ui/tooltip";
import { CerrarIcon } from "@/lib/nav-icons";
import { limpiarEtiqueta, planCambio } from "@/lib/tienda/etiquetas-shopify";
import { debeLevantarEsperaAlEtiquetar } from "@/lib/tienda/gestion-atc";

/**
 * Las etiquetas de Shopify del pedido, arriba de la ficha (19 nov 2026, etapa 1 de escribir en Shopify). Con la escritura encendida en la tienda, cada
 * etiqueta tiene su × para quitarla, hay un campo para agregar (con las que más usa la tienda como sugerencia) y botones rápidos con las más usadas.
 * El cambio va primero a Shopify (`cambiarEtiquetasPedido`): mientras tanto todo queda quieto. Si el cambio deja el pedido confirmado (y con eso se levanta
 * la espera), antes pregunta (22 dic 2026).
 */
export function EtiquetasPedido({
  ordenId,
  etiquetas,
  sugeridas,
  fijas = [],
  activa,
  motivo,
  pendiente,
  estadoEntrega,
  onCambiar,
}: {
  ordenId: string;
  etiquetas: string[];
  sugeridas: string[];
  /** Las que esta persona no pone ni quita («acreditado» es de Finanzas): sin × y sin sugerirse. */
  fijas?: string[];
  activa: boolean;
  motivo: string | null;
  pendiente: boolean;
  estadoEntrega: string | null;
  onCambiar: (agregar: string[], quitar: string[], hecho: string) => void;
}) {
  const [nueva, setNueva] = useState("");
  // El cambio que dejaría el pedido confirmado, esperando el sí.
  const [porLevantar, setPorLevantar] = useState<{ agregar: string[]; quitar: string[]; hecho: string } | null>(null);
  const tiene = new Set(etiquetas.map((e) => e.toLowerCase()));
  const fija = (e: string) => fijas.includes(e.trim().toLowerCase());
  const ofrecidas = sugeridas.filter((s) => !fija(s));
  const rapidas = ofrecidas.filter((s) => !tiene.has(s.toLowerCase())).slice(0, 5);
  const listaId = `etiquetas-sugeridas-${ordenId}`;

  /** Ya preparado o devuelto no tiene espera que levantar: ahí no se pregunta. */
  function cambiar(agregar: string[], quitar: string[], hecho: string) {
    const conEspera = estadoEntrega !== "en_transito" && estadoEntrega !== "devuelta";
    if (conEspera && debeLevantarEsperaAlEtiquetar(etiquetas, planCambio(etiquetas, agregar, quitar).final, estadoEntrega)) return setPorLevantar({ agregar, quitar, hecho });
    setPorLevantar(null);
    onCambiar(agregar, quitar, hecho);
  }

  function agregar(e: React.FormEvent) {
    e.preventDefault();
    const t = limpiarEtiqueta(nueva);
    if (!t) return;
    cambiar([t], [], `Etiqueta «${t}» agregada en Shopify.`);
    setNueva("");
  }

  return (
    <div className="flex flex-col gap-2 border-b border-border px-5 py-3" aria-busy={pendiente}>
      <div className="flex flex-wrap items-center gap-1.5">
        <span className="mr-1 text-xs font-medium text-muted-foreground">Etiquetas de Shopify</span>
        {etiquetas.length === 0 && <span className="text-xs text-muted-foreground">Sin etiquetas</span>}
        {etiquetas.map((e) => (
          <span key={e} className="inline-flex items-center gap-1 rounded-full border border-primario/30 bg-primario-suave px-2 py-0.5 text-xs font-medium">
            {e}
            {activa && !fija(e) && (
              <button
                type="button"
                disabled={pendiente}
                onClick={() => cambiar([], [e], `Etiqueta «${e}» quitada en Shopify.`)}
                aria-label={`Quitar la etiqueta ${e}`}
                className={`-mr-0.5 rounded-full p-0.5 text-muted-foreground hover:bg-primario/15 hover:text-foreground disabled:opacity-50 ${anilloFoco}`}
              >
                <CerrarIcon className="h-3 w-3" aria-hidden="true" />
              </button>
            )}
          </span>
        ))}
        {!activa && motivo && (
          <Tooltip texto={motivo}>
            <span className="ml-1 text-xs text-muted-foreground underline decoration-dotted">Solo lectura</span>
          </Tooltip>
        )}
      </div>
      {porLevantar && (
        <div role="alert" className="flex flex-col gap-2 rounded-md border border-warning/50 bg-card px-3 py-2">
          <p className="m-0 text-xs">
            Con este cambio el pedido queda <b>confirmado</b> y, si está «En espera», se levanta: despacho ya puede prepararlo. Si lo vas a cancelar, usa «Cancelar pedido».
          </p>
          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              disabled={pendiente}
              onClick={() => {
                const c = porLevantar;
                setPorLevantar(null);
                onCambiar(c.agregar, c.quitar, c.hecho);
              }}
              className={`inline-flex min-h-8 items-center rounded-md bg-primario px-3 text-xs font-semibold text-white disabled:opacity-50 ${anilloFoco}`}
            >
              Sí, levantar la espera
            </button>
            <button type="button" autoFocus onClick={() => setPorLevantar(null)} className={`inline-flex min-h-8 items-center rounded-md border border-border bg-card px-3 text-xs font-medium hover:bg-muted ${anilloFoco}`}>
              No, dejarlo como está
            </button>
          </div>
        </div>
      )}
      {activa && (
        <div className="flex flex-wrap items-center gap-1.5">
          <form onSubmit={agregar} className="flex items-center gap-1.5">
            <label className="sr-only" htmlFor={`${listaId}-campo`}>
              Agregar etiqueta
            </label>
            <input
              id={`${listaId}-campo`}
              list={listaId}
              value={nueva}
              onChange={(e) => setNueva(e.target.value)}
              maxLength={40}
              placeholder="Agregar etiqueta"
              disabled={pendiente}
              className={`${fieldClassSm} w-44`}
            />
            <datalist id={listaId}>
              {ofrecidas.map((s) => (
                <option key={s} value={s} />
              ))}
            </datalist>
            <button type="submit" disabled={pendiente || !limpiarEtiqueta(nueva)} className="inline-flex min-h-7 items-center rounded-md bg-primario px-2.5 text-xs font-semibold text-white disabled:opacity-50">
              {pendiente ? "Guardando…" : "Agregar"}
            </button>
          </form>
          {rapidas.map((s) => (
            <button
              key={s}
              type="button"
              disabled={pendiente}
              onClick={() => cambiar([s], [], `Etiqueta «${s}» agregada en Shopify.`)}
              className={`rounded-full border border-dashed border-primario/40 px-2 py-0.5 text-xs text-primario hover:bg-primario-suave disabled:opacity-50 ${anilloFoco}`}
            >
              + {s}
            </button>
          ))}
        </div>
      )}
    </div>
  );
}
