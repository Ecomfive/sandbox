"use client";

import { useRouter } from "next/navigation";
import { useId, useState, useTransition } from "react";
import { fieldClass, labelClassSm } from "@/components/ui/field";
import { useToast } from "@/components/ui/toast";
import { Ventana } from "@/components/ui/ventana";
import { PausaIcon } from "@/lib/nav-icons";
import { plataformaDe, type PlataformaId } from "@/lib/plataformas";
import type { FilaPorPublicar } from "@/lib/publicaciones/por-publicar";
import { ponerEnEspera, quitarEspera } from "@/lib/publicaciones/por-publicar-actions";

const boton =
  "inline-flex min-h-9 shrink-0 items-center gap-1.5 rounded-md border border-border-control bg-card px-3 py-1.5 text-xs font-medium hover:bg-muted disabled:opacity-50";

/** «En espera»: pide el motivo, hasta cuándo (opcional) y si vale para todas las plataformas del país. */
export function BotonEspera({ fila, plataforma, nombrePais }: { fila: FilaPorPublicar; plataforma: PlataformaId; nombrePais: string }) {
  const [abierto, setAbierto] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [pendiente, empezar] = useTransition();
  const router = useRouter();
  const { mostrarToast } = useToast();
  const id = useId();
  const nombrePlataforma = plataformaDe(plataforma).nombre;

  function guardar(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const fd = new FormData(e.currentTarget);
    const entrada = { motivo: String(fd.get("motivo") ?? ""), hasta: String(fd.get("hasta") ?? ""), todas: fd.get("donde") === "todas" };
    setError(null);
    empezar(async () => {
      const r = await ponerEnEspera(fila.id, plataforma, entrada);
      if (r.error) return setError(r.error);
      setAbierto(false);
      mostrarToast(`${fila.codigo} quedó en espera`);
      router.refresh();
    });
  }

  return (
    <>
      <button type="button" onClick={() => setAbierto(true)} aria-label={`Poner en espera ${fila.nombre}`} className={boton}>
        <PausaIcon aria-hidden="true" className="h-3.5 w-3.5" />
        En espera
      </button>
      <Ventana abierto={abierto} alCerrar={() => setAbierto(false)} titulo="Poner en espera" ancho="sm">
        <form onSubmit={guardar} className="flex flex-col gap-4 p-5">
          <p className="m-0 text-sm">
            <span className="font-medium">{fila.nombre}</span> <span className="font-mono text-xs text-muted-foreground">{fila.codigo}</span>
          </p>
          <label className="flex flex-col gap-1">
            <span className={labelClassSm}>
              Motivo<span aria-hidden="true" className="text-destructive"> *</span>
            </span>
            <textarea name="motivo" required maxLength={300} rows={2} data-enfocar placeholder="Ej: Se trajo para una tienda" className={`${fieldClass} w-full`} />
          </label>
          <label className="flex flex-col gap-1">
            <span className={labelClassSm}>Hasta (opcional: ese día vuelve solo a la lista)</span>
            <input type="date" name="hasta" className={`${fieldClass} w-48`} />
          </label>
          <fieldset className="m-0 flex flex-col gap-2 border-0 p-0">
            <legend className={`${labelClassSm} mb-1`}>Dónde</legend>
            <label className="flex items-center gap-2 text-sm">
              <input type="radio" name="donde" value="esta" defaultChecked id={`${id}-esta`} />
              Solo en {nombrePlataforma} de {nombrePais}
            </label>
            <label className="flex items-center gap-2 text-sm">
              <input type="radio" name="donde" value="todas" id={`${id}-todas`} />
              En todas las plataformas de {nombrePais}
            </label>
          </fieldset>
          {error && (
            <p role="alert" className="m-0 text-sm text-destructive">
              {error}
            </p>
          )}
          <div className="flex justify-end gap-2">
            <button type="button" onClick={() => setAbierto(false)} className="rounded-md border border-border bg-card px-3 py-2 text-sm font-medium hover:bg-muted">
              Cancelar
            </button>
            <button type="submit" disabled={pendiente} className="rounded-md bg-foreground px-3 py-2 text-sm font-medium text-background hover:bg-foreground/85 disabled:opacity-50">
              {pendiente ? "Guardando..." : "Poner en espera"}
            </button>
          </div>
        </form>
      </Ventana>
    </>
  );
}

/** Saca el producto de la espera: vuelve a la lista principal. */
export function BotonQuitarEspera({ fila, plataforma }: { fila: FilaPorPublicar; plataforma: PlataformaId }) {
  const [pendiente, empezar] = useTransition();
  const router = useRouter();
  const { mostrarToast } = useToast();
  if (!fila.espera) return null;
  const esperaId = fila.espera.id;
  return (
    <button
      type="button"
      disabled={pendiente}
      aria-label={`Sacar de la espera ${fila.nombre}`}
      className={boton}
      onClick={() =>
        empezar(async () => {
          const r = await quitarEspera(esperaId, plataforma);
          if (r.error) return mostrarToast(r.error, "destructive");
          mostrarToast(`${fila.codigo} vuelve a «Por publicar»`);
          router.refresh();
        })
      }
    >
      {pendiente ? "Sacando..." : "Sacar de la espera"}
    </button>
  );
}
