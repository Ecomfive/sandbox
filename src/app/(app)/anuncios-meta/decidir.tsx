"use client";

import { useRouter } from "next/navigation";
import { createContext, useContext, useId, useMemo, useState, useTransition, type ReactNode } from "react";
import { fieldClassSm, labelClassSm } from "@/components/ui/field";
import { useToast } from "@/components/ui/toast";
import type { GuiaDeTope } from "@/lib/meta-ads/limite";
import { abrirNotas } from "@/lib/meta-ads/notas-eventos";
import { DIAS_ALTA, diasValidos, IMPORTANCIAS, MAX_DIAS, NOMBRE_IMPORTANCIA, OPCIONES_ALTA, OPCIONES_DESPUES, propuestaParaMotivo, tipoDeClave, type Importancia, type LoAprendido } from "@/lib/meta-ads/aprendizaje";
import { diaCorto } from "@/lib/meta-ads/decision-anuncio";
import { DIAS_DE_DECISION, NUNCA } from "@/lib/meta-ads/sugerencias";
import { decidirSugerenciaMeta, quitarDecisionMeta } from "./actions";

type Decision = "aceptada" | "rechazada" | "pospuesta";

interface Decisiones {
  /** Las llaves con una decisión vigente. */
  ocultas: ReadonlySet<string>;
  /** Hasta qué día queda escondida cada una. */
  vuelve: Readonly<Record<string, string>>;
  /** Lo que el equipo ha enseñado al decidirlas, por tipo de sugerencia. */
  aprendido: Readonly<Record<string, LoAprendido>>;
  escribe: boolean;
  /** Los productos con el tope más bajo (por la llave de su nombre). */
  guias: Readonly<Record<string, GuiaDeTope>>;
}

const Contexto = createContext<Decisiones>({ ocultas: new Set(), vuelve: {}, aprendido: {}, escribe: false, guias: {} });

const SIN_GUIAS: Record<string, GuiaDeTope> = {};
const NADA: Record<string, never> = {};

/** Lo decidido sobre las sugerencias, lo aprendido, quién puede decidir y los productos con el tope más bajo, para todas las tarjetas de una pantalla de Anuncios Meta. */
export function ProveedorDecisiones({ ocultas, vuelve = NADA, aprendido = NADA, escribe, guias = SIN_GUIAS, children }: { ocultas: string[]; vuelve?: Record<string, string>; aprendido?: Record<string, LoAprendido>; escribe: boolean; guias?: Record<string, GuiaDeTope>; children: ReactNode }) {
  const valor = useMemo(() => ({ ocultas: new Set(ocultas), vuelve, aprendido, escribe, guias }), [ocultas, vuelve, aprendido, escribe, guias]);
  return <Contexto.Provider value={valor}>{children}</Contexto.Provider>;
}

export const useDecisiones = () => useContext(Contexto);

/** Motivos de un toque para «No aplica» (a estos se suman los que el equipo ya haya escrito). */
const MOTIVOS = ["Va dentro del límite", "Tocarla reiniciaría el aprendizaje", "Ya se está probando otra cosa"];

const boton = "min-h-8 cursor-pointer rounded-md border border-border-control bg-card px-2.5 py-1 text-xs font-medium hover:bg-muted focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-foreground disabled:cursor-default disabled:opacity-50";
const elegido = "min-h-8 cursor-pointer rounded-md border border-foreground bg-foreground px-2.5 py-1 text-xs font-medium text-background focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-foreground focus-visible:ring-offset-2 disabled:cursor-default disabled:opacity-50";
const opcion = "flex min-h-8 cursor-pointer items-center gap-2 text-xs";

const enDias = (d: number) => (d === 7 ? "1 semana" : d === 14 ? "2 semanas" : `${d} ${d === 1 ? "día" : "días"}`);

type Opciones = { motivo?: string; importancia?: Importancia; dias?: number };

/** «¿Cuándo quieres volver a verla?»: un toque en un plazo, otro número de días, o que lo decida el sistema con lo habitual en ese tipo. */
function PanelDespues({ sabido, ocupada, decidir, cancelar, className }: { sabido: LoAprendido | undefined; ocupada: boolean; decidir: (o: Opciones) => void; cancelar: () => void; className: string }) {
  const sugerido = sabido?.diasDespues ?? DIAS_DE_DECISION.pospuesta;
  const [otros, setOtros] = useState("");
  const n = Number(otros);
  const pregunta = useId();
  return (
    <div role="group" aria-labelledby={pregunta} className={`flex w-full flex-col gap-2 ${className}`}>
      <p id={pregunta} className={`m-0 ${labelClassSm}`}>
        ¿Cuándo quieres volver a verla?
      </p>
      <div className="flex flex-wrap gap-1.5">
        {OPCIONES_DESPUES.map((d) => (
          <button key={d} type="button" disabled={ocupada} autoFocus={d === sugerido} onClick={() => decidir({ dias: d })} className={d === sugerido ? elegido : boton}>
            {enDias(d)}
            {d === sugerido && <span className="sr-only"> (sugerido)</span>}
          </button>
        ))}
      </div>
      <form
        className="flex flex-wrap items-end gap-2"
        onSubmit={(e) => {
          e.preventDefault();
          if (diasValidos(n)) decidir({ dias: n });
        }}
      >
        <label className="flex w-28 flex-col gap-1">
          <span className={labelClassSm}>Otros días</span>
          <input type="number" min={1} max={MAX_DIAS} inputMode="numeric" className={fieldClassSm} value={otros} onChange={(e) => setOtros(e.target.value)} placeholder="Ej: 5" />
        </label>
        <button type="submit" disabled={ocupada || !diasValidos(n)} className={boton}>
          Guardar
        </button>
        <button type="button" disabled={ocupada} onClick={() => decidir({})} className={boton}>
          Sin elegir ({enDias(sugerido)})
        </button>
        <button type="button" onClick={cancelar} className={`${boton} text-muted-foreground`}>
          Cancelar
        </button>
      </form>
    </div>
  );
}

/** «No aplica»: por qué, qué tan importante es la sugerencia y, si es importante, cada cuánto volver a verla. Lo ya respondido antes viene marcado. */
function PanelNoAplica({ sabido, ocupada, decidir, cancelar, className }: { sabido: LoAprendido | undefined; ocupada: boolean; decidir: (o: Opciones) => void; cancelar: () => void; className: string }) {
  const [porque, setPorque] = useState("");
  const [importanciaElegida, setImportancia] = useState<Importancia | null>(null);
  const [diasElegidos, setDias] = useState<number | null>(null);
  const propuesta = propuestaParaMotivo(sabido, porque);
  const importancia = importanciaElegida ?? propuesta.importancia;
  const dias = diasElegidos ?? (propuesta.importancia === "alta" ? propuesta.dias : null) ?? sabido?.diasAlta ?? DIAS_ALTA;
  const plazos = [...new Set<number>([...OPCIONES_ALTA, dias])].sort((a, b) => a - b);
  const motivos = [...new Set([...MOTIVOS, ...(sabido?.motivos.map((m) => m.motivo) ?? [])])];
  const grupo = useId();
  const queHace: Record<Importancia, string> = { alta: "vuelve pronto", media: `vuelve en ${DIAS_DE_DECISION.rechazada} días`, baja: "no vuelve a salir" };
  const listo = porque.trim().length >= 3;
  return (
    <form
      className={`flex w-full flex-col gap-2 ${className}`}
      onSubmit={(e) => {
        e.preventDefault();
        if (listo) decidir({ motivo: porque, importancia, dias: importancia === "alta" ? dias : undefined });
      }}
    >
      <div role="group" aria-label="Motivos frecuentes" className="flex flex-wrap gap-1.5">
        {motivos.map((m) => (
          <button key={m} type="button" aria-pressed={porque === m} disabled={ocupada} onClick={() => setPorque(m)} className={`${porque === m ? elegido : boton} max-w-full break-words rounded-full text-left`}>
            {m}
          </button>
        ))}
      </div>
      <label className="flex min-w-0 flex-col gap-1">
        <span className={labelClassSm}>¿Por qué no aplica?</span>
        <input className={fieldClassSm} value={porque} onChange={(e) => setPorque(e.target.value)} maxLength={300} placeholder="Ej: es una prueba corta" autoFocus />
      </label>
      <fieldset className="m-0 flex flex-col border-0 p-0">
        <legend className={`p-0 ${labelClassSm}`}>¿Qué tan importante es esta sugerencia?</legend>
        <div className="flex flex-wrap gap-x-4">
          {IMPORTANCIAS.map((i) => (
            <label key={i} className={opcion}>
              <input type="radio" name={`${grupo}-importancia`} checked={importancia === i} onChange={() => setImportancia(i)} />
              <span>
                <span className="font-medium">{NOMBRE_IMPORTANCIA[i]}</span> <span className="text-muted-foreground">({queHace[i]})</span>
              </span>
            </label>
          ))}
        </div>
        {importanciaElegida === null && propuesta.aprendida && <p className="m-0 text-xs text-muted-foreground">Viene marcada según lo que se respondió antes; cámbiala si no es así.</p>}
      </fieldset>
      {importancia === "alta" && (
        <fieldset className="m-0 flex flex-col border-0 p-0">
          <legend className={`p-0 ${labelClassSm}`}>¿Cada cuánto quieres volver a verla?</legend>
          <div className="flex flex-wrap gap-x-4">
            {plazos.map((d) => (
              <label key={d} className={opcion}>
                <input type="radio" name={`${grupo}-dias`} checked={dias === d} onChange={() => setDias(d)} />
                <span>{enDias(d)}</span>
              </label>
            ))}
          </div>
        </fieldset>
      )}
      <div className="flex flex-wrap gap-1.5">
        <button type="submit" disabled={ocupada || !listo} className="min-h-8 cursor-pointer rounded-md bg-foreground px-3 py-1 text-xs font-medium text-background disabled:cursor-default disabled:opacity-50">
          Guardar
        </button>
        <button type="button" onClick={cancelar} className={boton}>
          Cancelar
        </button>
      </div>
    </form>
  );
}

/**
 * «Ya lo hice», «Dejar para después» y «No aplica» (25 nov 2026, pedido de Alcides: poder omitir cualquier sugerencia, en todas las pantallas donde sale). Lo decidido se recuerda hasta que vence y se oculta en todas partes; no
 * cambia nada en Meta. Quien solo mira no ve los botones. `titulo` distingue unos botones de otros para lectores de pantalla. Desde el 30 nov 2026 «Dejar para después» pregunta cuándo volver y «No aplica» pide motivo e importancia.
 * «Anotar» (26 nov 2026, pedido de Hernán) abre las notas flotantes para rescatar algo de esta sugerencia para futuras campañas; `accion` (el «Qué hacer») queda en la nota como referencia.
 */
export function BotonesDecidir({ clave, titulo, accion, className = "" }: { clave: string; titulo: string; accion?: string | null; className?: string }) {
  const { escribe, aprendido } = useDecisiones();
  const router = useRouter();
  const { mostrarToast } = useToast();
  const [ocupada, empezar] = useTransition();
  const [preguntando, setPreguntando] = useState<"despues" | "noaplica" | null>(null);
  if (!escribe) return null;
  const decidir = (estado: Decision, opciones?: Opciones) =>
    empezar(async () => {
      const r = await decidirSugerenciaMeta(clave, estado, opciones);
      if (r.error) mostrarToast(r.error, "destructive");
      else {
        mostrarToast(r.aviso ?? "Anotado.");
        setPreguntando(null);
        router.refresh();
      }
    });
  const sabido = aprendido[tipoDeClave(clave)];
  const cancelar = () => setPreguntando(null);
  if (preguntando === "despues") return <PanelDespues sabido={sabido} ocupada={ocupada} decidir={(o) => decidir("pospuesta", o)} cancelar={cancelar} className={className} />;
  if (preguntando === "noaplica") return <PanelNoAplica sabido={sabido} ocupada={ocupada} decidir={(o) => decidir("rechazada", o)} cancelar={cancelar} className={className} />;
  return (
    <div role="group" aria-label={`Qué hacer con «${titulo}»`} className={`flex flex-wrap gap-1.5 ${className}`}>
      <button type="button" disabled={ocupada} onClick={() => decidir("aceptada")} className={boton}>
        Ya lo hice
      </button>
      <button type="button" disabled={ocupada} onClick={() => setPreguntando("despues")} className={boton}>
        Dejar para después
      </button>
      <button type="button" disabled={ocupada} onClick={() => setPreguntando("noaplica")} className={`${boton} text-muted-foreground`}>
        No aplica
      </button>
      <button
        type="button"
        onClick={() => abrirNotas({ clave, texto: [titulo, accion].filter(Boolean).join(" — ").slice(0, 600) })}
        aria-label={`Anotar algo de «${titulo}» para futuras campañas`}
        className={`${boton} inline-flex items-center gap-1 border-primario/30 bg-primario-suave text-primario hover:bg-primario-suave hover:brightness-95`}
      >
        <svg aria-hidden="true" viewBox="0 0 24 24" width="14" height="14" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
          <path d="M14.5 21H6a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h12a2 2 0 0 1 2 2v10.5" />
          <path d="M20 15.5 14.5 21v-4a1.5 1.5 0 0 1 1.5-1.5h4" />
          <path d="M8 8h8M8 12h5" />
        </svg>
        Anotar
      </button>
    </div>
  );
}

const diaSiguiente = (fecha: string) => new Date(new Date(`${fecha}T00:00:00Z`).getTime() + 86_400_000).toISOString().slice(0, 10);

/** Lo que alguien ya decidió en una lista: plegado, con la opción de volver a mostrarlo. */
export function Omitidas({ items }: { items: { clave: string; titulo: string }[] }) {
  const { escribe, vuelve } = useDecisiones();
  const router = useRouter();
  const { mostrarToast } = useToast();
  const [ocupada, empezar] = useTransition();
  if (items.length === 0) return null;
  const volver = (clave: string) =>
    empezar(async () => {
      const r = await quitarDecisionMeta(clave);
      if (r.error) mostrarToast(r.error, "destructive");
      else {
        mostrarToast("Vuelve a mostrarse.");
        router.refresh();
      }
    });
  return (
    <details className="text-xs text-muted-foreground">
      <summary className="min-h-8 cursor-pointer content-center font-medium focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-foreground">
        {items.length === 1 ? "1 omitida" : `${items.length} omitidas`} (ya hechas, para después o que no aplican)
      </summary>
      <ul className="m-0 mt-1 flex list-none flex-col divide-y divide-border rounded-md border border-border p-0">
        {items.map((x) => (
          <li key={x.clave} className="flex flex-wrap items-center justify-between gap-2 px-2.5 py-1.5">
            <span className="min-w-0 flex-1 basis-48 break-words">
              {x.titulo}
              {vuelve[x.clave] && <span className="block">{vuelve[x.clave] === NUNCA ? "No vuelve a salir" : `Vuelve el ${diaCorto(diaSiguiente(vuelve[x.clave]))}`}</span>}
            </span>
            {escribe && (
              <button type="button" disabled={ocupada} onClick={() => volver(x.clave)} className={`${boton} text-foreground`}>
                Volver a mostrar
              </button>
            )}
          </li>
        ))}
      </ul>
    </details>
  );
}
